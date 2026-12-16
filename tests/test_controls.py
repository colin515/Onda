"""Boundary tests using simulated BlueZ replies and headset frames."""

import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "daemon"))
from dbus_next import Variant
from bluez_manager import Bluez
from audio_guard import Audio
from headset_protocols import Headset, APPLE, NOTHING, nt, decode_aap, decode_nt
from mouse_daemon import Mouse, COMMANDS
from onda_daemon import DEFAULTS


class Controls(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.b = Bluez()
        self.a = "/org/bluez/hci0"
        self.d = self.a + "/dev_AA_BB_CC_DD_EE_FF"
        self.raw = {
            self.a: {
                "org.bluez.Adapter1": {
                    "Address": Variant("s", "11:22:33:44:55:66"),
                    "Powered": Variant("b", True),
                }
            },
            self.d: {
                "org.bluez.Device1": {
                    "Address": Variant("s", "AA:BB:CC:DD:EE:FF"),
                    "Adapter": Variant("o", self.a),
                    "Alias": Variant("s", "Jabra Evolve 65"),
                    "Connected": Variant("b", True),
                    "Trusted": Variant("b", True),
                    "Paired": Variant("b", True),
                },
                "org.bluez.Battery1": {"Percentage": Variant("y", 78)},
            },
        }
        self.b.call = AsyncMock(return_value=self.raw)
        await self.b.refresh([])
        self.b.call.reset_mock()

    async def test_portal_device_metadata(self):
        self.raw[self.d]["org.bluez.Device1"]["Icon"] = Variant("s", "audio-headset")
        await self.b.refresh([])
        device = self.b.devices[self.d]
        self.assertEqual(device["adapter"], self.a)
        self.assertEqual(device["icon"], "audio-headset")
        self.assertTrue(device["audio"])

    async def test_pair_and_forget(self):
        await self.b.action(self.a, "scan", "auto")
        await self.b.action(self.d, "pair", None)
        await self.b.action(self.d, "disconnect", None)
        await self.b.action(self.d, "forget", None)
        self.assertEqual(
            [c.args[2] for c in self.b.call.await_args_list],
            [
                "SetDiscoveryFilter",
                "StartDiscovery",
                "StopDiscovery",
                "Pair",
                "Connect",
                "Disconnect",
                "RemoveDevice",
            ],
        )
        self.assertEqual(self.b.call.await_args.args[-1], [self.d])

    async def test_properties(self):
        self.assertEqual(self.b.devices[self.d]["cells"]["Device"], [78, False])
        for op, device, prop in [
            ("trust", self.d, "Trusted"),
            ("power", self.a, "Powered"),
        ]:
            await self.b.action(device, op, False)
            self.assertEqual(self.b.call.await_args.args[-1][1], prop)
            self.assertFalse(self.b.call.await_args.args[-1][2].value)
            with self.assertRaises(ValueError):
                await self.b.action(device, op, 1)

    async def test_reconnect_throttle(self):
        self.raw[self.d]["org.bluez.Device1"]["Connected"] = Variant("b", False)
        self.b.reconnect = AsyncMock()
        await self.b.refresh([])
        self.b.reconnect.assert_not_called()
        for _ in range(2):
            await self.b.refresh([self.d])
        await asyncio.sleep(0.01)
        self.b.reconnect.assert_awaited_once_with(self.d)

    async def test_card(self):
        name = "bluez_card.AA_BB_CC_DD_EE_FF"
        self.b.cards = [
            dict(
                name=name,
                profiles={"a2dp-sink": {}, "headset-head-unit": {}, "off": {}},
                active_profile="a2dp-sink",
            )
        ]
        with patch("bluez_manager.run", new_callable=AsyncMock) as run:
            run.side_effect = ['[{"name":"1","description":"SBC"}]', '"1"', None, None]
            await self.b.refresh([])
            d = self.b.devices[self.d]
            self.assertEqual(d["codecs"], {"1": "SBC"})
            self.assertTrue(d["profiles"]["headset-head-unit"].startswith("Calls"))
            await self.b.action(self.d, "profile", "headset-head-unit")
            run.assert_awaited_with(
                "pactl", "set-card-profile", name, "headset-head-unit"
            )
            await self.b.action(self.d, "codec", "1")
            run.assert_awaited_with(
                "pactl",
                "send-message",
                "/card/" + name + "/bluez",
                "switch-codec",
                '"1"',
            )
            with self.assertRaises(ValueError):
                await self.b.action(self.d, "codec", "unknown")

    async def test_headset_commands(self):
        for apple, modes in [(True, APPLE), (False, NOTHING)]:
            h = Headset.__new__(Headset)
            h.apple = apple
            h.modes = modes
            h.state = {"cells": {}}
            for code, mode in modes.items():

                async def echo(packet):
                    if apple:
                        self.assertEqual(
                            packet,
                            bytes.fromhex("0400040009000d") + bytes([code, 0, 0, 0]),
                        )
                        decode_aap(packet, h.state)
                    else:
                        self.assertEqual(packet, nt(0xF00F, bytes([1, code, 0])))
                        decode_nt(bytearray(nt(0x401E, packet[8:-2])), h.state)

                h.send = echo
                await h.change("mode", mode)
                self.assertEqual(h.state["mode"], mode)
            with self.assertRaises(ValueError):
                await h.change("mode", "Other")

        async def latency(packet):
            if packet == nt(0xC041):
                decode_nt(bytearray(nt(0x4041, bytes([1]))), h.state)
            else:
                self.assertEqual(packet, nt(0xF040, bytes([1])))

        h.send = latency
        await h.change("latency", True)
        self.assertTrue(h.state["latency"])

    async def test_case_disappears_after_full_reply(self):
        state = {"cells": {"Case": [12, True]}}
        decode_nt(bytearray(nt(0x4007, bytes([1, 2, 42]))), state)
        self.assertEqual(state["cells"], {"Left": [42, False]})

    async def test_guard(self):
        for fail, manual in [(True, False), (False, True), (False, False)]:
            with tempfile.TemporaryDirectory() as tmp:
                audio = Audio(self.b, Path(tmp))
                h = Mock()
                h.state = {"mode": "ANC"}

                async def change(_, mode):
                    if fail:
                        raise ValueError("timeout")
                    h.state["mode"] = mode

                h.change = change
                self.b.links[self.d] = h
                settings = {"headset": self.d}
                volumes = [60000, 40000]

                async def pactl(*args):
                    if args[1] == "get-default-sink":
                        return "speakers"
                    if args[1] == "set-sink-volume":
                        volumes[:] = map(int, args[3:])
                        return ""
                    return json.dumps(
                        [
                            dict(
                                name="speakers",
                                volume={
                                    str(i): {"value": v} for i, v in enumerate(volumes)
                                },
                            )
                        ]
                    )

                with patch("audio_guard.run", pactl):
                    await audio.conversation(True, settings)
                    self.assertEqual(volumes, [16800, 11200])
                    self.assertEqual(audio.status["paused"], not fail)
                    if manual:
                        volumes[:] = [15000, 13000]
                    await audio.conversation(False, settings)
                    self.assertEqual(h.state["mode"], "ANC")
                    self.assertEqual(
                        volumes, [15000, 13000] if manual else [60000, 40000]
                    )

    async def test_actions(self):
        mouse = Mouse(DEFAULTS, Mock())
        with patch("mouse_daemon.run", new_callable=AsyncMock) as run:
            for name, argv in COMMANDS.items():
                await mouse.action(name)
                run.assert_awaited_with(*argv)
            with self.assertRaises(ValueError):
                await mouse.action("unassigned")
            await mouse.action("None")
            self.assertEqual(run.await_count, len(COMMANDS))
