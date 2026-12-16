import logging
import asyncio
import hmac
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock, AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "daemon"))
import evdev
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidStatus
from headset_protocols import nt, decode_aap, decode_nt, kind, profile_choices
from audio_guard import Gate, Voice, graph
from mouse_daemon import Mouse
from onda_daemon import DEFAULTS, Service, validate


class Core(unittest.TestCase):
    def test_frames(self):
        self.assertEqual(nt(0xC01E), bytes.fromhex("5560011ec0000001b11d"))
        state = {"cells": {}}
        buf = bytearray(nt(0x4007, bytes.fromhex("0302d5030f0455")))
        part = buf[:9]
        decode_nt(part, state)
        self.assertFalse(state["cells"])
        part.extend(buf[9:] + nt(0x401E, bytes([1, 7, 0])))
        decode_nt(part, state)
        self.assertEqual(
            state,
            {
                "mode": "Transparency",
                "cells": {
                    "Left": [85, True],
                    "Right": [15, False],
                    "Case": [85, False],
                },
            },
        )
        damaged = bytearray(nt(0x401E, bytes([1, 5, 0])))
        damaged[-1] ^= 1
        decode_nt(damaged, state)
        self.assertEqual(state["mode"], "Transparency")

    def test_apple(self):
        state = {"cells": {}}
        decode_aap(bytes.fromhex("0400040004000204015A01000201500200"), state)
        decode_aap(bytes.fromhex("0400040009000d02000000"), state)
        self.assertEqual(
            state, {"mode": "ANC", "cells": {"Left": [90, True], "Right": [80, False]}}
        )

    def test_profiles(self):
        self.assertEqual(kind("Nothing Ear (a)"), "nothing")
        self.assertEqual(kind("Jabra Evolve 65"), "jabra")
        self.assertEqual(kind("AirPods Pro 3"), "airpods")
        self.assertEqual(
            profile_choices(
                {"a2dp-sink": {}, "off": {}, "headset": {"available": "no"}}, "jabra"
            ),
            {"a2dp-sink": "Music · a2dp-sink"},
        )

    def test_levels(self):
        g = Gate()
        for i in range(10):
            self.assertFalse(g.feed(-70, 0.99, [-45, -20], i * 0.032))
        for i in range(4):
            active = g.feed(-35, 0.9, [-45, -20], 1 + i * 0.032)
        self.assertTrue(active)
        self.assertTrue(g.feed(-80, 0, [-45, -20], 2))
        self.assertFalse(g.feed(-80, 0, [-45, -20], 4))

    def test_model(self):
        voice = Voice()
        for _ in range(5):
            db, p = voice.measure(bytes(1024))
            self.assertEqual(db, -90)
            self.assertLess(p, 0.2)

    def test_graph(self):
        config = json.loads(
            graph({**DEFAULTS, "eq": True, "bass": True, "guard": True}, "test-sink")
        )
        eq = config["context.modules"][3]["args"]["filter.graph"]
        self.assertEqual(len(eq["nodes"]), 10)
        self.assertEqual(len(eq["links"]), 9)
        self.assertEqual(eq["nodes"][0]["control"]["Gain"], 5)
        self.assertTrue(config["context.modules"][4]["args"]["monitor.mode"])

    def test_limits(self):
        for k, v in DEFAULTS.items():
            validate(k, v)
        for key, value in [
            ("zone", [-20, -50]),
            ("gains", [20] * 10),
            ("guard", 1),
            ("wheel", ["bash"] * 8),
            ("bindings", {**DEFAULTS["bindings"], "Left": "None"}),
            ("unknown", False),
        ]:
            with self.assertRaises(ValueError):
                validate(key, value)


class Local(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(
            patch.dict(
                os.environ, {"XDG_CONFIG_HOME": folder, "XDG_RUNTIME_DIR": folder}
            )
        )
        self.app = Service()

    async def test_socket(self):
        logger = logging.Logger("test.invalid-origin")
        logger.addHandler(logging.NullHandler())
        async with serve(
            self.app.handle, "127.0.0.1", 0, origins=["null"], logger=logger
        ) as server:
            uri = "ws://127.0.0.1:" + str(server.sockets[0].getsockname()[1])
            with self.assertRaises(InvalidStatus):
                async with connect(uri, origin="https://example.org", proxy=None):
                    self.fail()
            async with connect(uri, origin="null", proxy=None) as ws:
                await ws.recv()
                await ws.send("invalid")
                with self.assertRaises(ConnectionClosed):
                    await ws.recv()
            async with connect(uri, origin="null", proxy=None) as ws:
                nonce = json.loads(await ws.recv())["challenge"]
                await ws.send(
                    hmac.digest(
                        self.app.secret.encode(), nonce.encode(), "sha256"
                    ).hex()
                )
                self.assertIn("state", json.loads(await ws.recv()))
                await ws.send(json.dumps(dict(op="set", id="zone", value=[-48, -15])))
                self.assertEqual(
                    json.loads(await ws.recv())["state"]["settings"]["zone"], [-48, -15]
                )
                self.assertEqual(Service().settings["zone"], [-48, -15])
                await ws.send(json.dumps(dict(op="action", value="bash")))
                self.assertIn("error", json.loads(await ws.recv()))

    async def test_gesture(self):
        events = []
        mouse = Mouse(DEFAULTS, events.append)
        ui = Mock()

        def tap(value):
            mouse.event(
                evdev.InputEvent(
                    0, 0, evdev.ecodes.EV_KEY, evdev.ecodes.BTN_MIDDLE, value
                ),
                ui,
            )

        tap(1)
        tap(0)
        self.assertEqual(ui.write.call_count, 1)
        self.assertFalse(events)
        tap(1)
        await asyncio.sleep(0.4)
        tap(0)
        self.assertEqual([e["wheel"] for e in events], ["show", "release"])
        self.assertEqual(ui.write.call_count, 1)

    async def test_classic_discovery(self):
        b = self.app.blue
        b.call = AsyncMock()
        b.adapters = {"/adapter": {}}
        await b.scan("/adapter", "bredr")
        self.assertEqual(
            b.call.await_args_list[0].args[-1][0]["Transport"].value, "bredr"
        )
        await b.scan("/adapter", "stop")
        self.assertEqual(b.call.await_args.args[-1], "StopDiscovery")

    async def test_audio_rollback(self):
        self.app.audio.apply = AsyncMock(side_effect=[RuntimeError("No sink"), None])
        with self.assertRaises(RuntimeError):
            await self.app.update(dict(op="set", id="guard", value=True))
        self.assertFalse(self.app.settings["guard"])
