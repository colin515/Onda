import asyncio, os, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch, AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "daemon"))
from onda_daemon import Service
from dbus_next import DBusError


class Mint(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        path = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(
            patch.dict(os.environ, {"XDG_CONFIG_HOME": path, "XDG_RUNTIME_DIR": path})
        )
        self.s = Service()
        self.rule = dict(
            id="one",
            name="Example",
            enabled=True,
            event="connected",
            device="target",
            action="python",
            value='import os; print(os.environ["ONDA_EVENT"])',
        )

    async def ask(self, kind, answer):
        a = self.s.agent
        self.s.clients.add("test")
        t = asyncio.create_task(a.ask("device", kind))
        await asyncio.sleep(0)
        with self.assertRaises(ValueError):
            a.answer("stale", True)
        a.answer(a.pending["token"], answer)
        return await t

    async def test_pair(self):
        await self.ask("confirm", True)
        self.assertEqual(await self.ask("passkey", "001234"), 1234)
        self.assertEqual(await self.ask("pin", "0137"), "0137")
        self.assertIsNone(self.s.agent.pending)

    async def test_denied(self):
        for kind, value in [
            ("passkey", "1234567"),
            ("confirm", False),
            ("service", "true"),
            ("pin", ""),
        ]:
            with self.assertRaises(DBusError):
                await self.ask(kind, value)
        with self.assertRaises(DBusError):
            await Service().agent.ask("a", "confirm")

    async def test_rules(self):
        await self.s.update(dict(op="set", id="rules", value=[self.rule]))
        await self.s.update(dict(op="set", id="automation", value=True))
        self.s.rules.fire("connected", {"id": "other"})
        self.assertFalse(self.s.rules.jobs)
        self.s.rules.fire("connected", {"id": "target"})
        await self.s.rules.jobs["one"]
        self.assertIn("exit 0 connected", self.s.rules.history[0])
        await self.s.update(dict(op="import", value=self.s.settings.copy()))
        self.assertFalse(self.s.settings["automation"])
        self.assertFalse(Service().settings["rules"][0]["enabled"])

    async def test_stop(self):
        self.s.settings.update(
            automation=True, rules=[dict(self.rule, value="import time;time.sleep(20)")]
        )
        self.s.rules.fire("connected", {"id": "target"})
        await asyncio.sleep(0.15)
        task = self.s.rules.jobs["one"]
        await self.s.update(dict(op="stop"))
        with self.assertRaises(asyncio.CancelledError):
            await asyncio.wait_for(task, 2)
        self.assertFalse(self.s.settings["automation"])

    async def test_pause_resume(self):
        a = self.s.audio
        run = AsyncMock(
            side_effect=["firefox", "Playing", "track1", "", "Paused", "track1", ""]
        )
        with patch("audio_guard.run", run):
            await a.pause_media()
            await a.review({}, True)
        self.assertEqual(run.await_args.args[-1], "play")
        run = AsyncMock(
            side_effect=["browser", "Playing", "track1", "", "Paused", "track2"]
        )
        with patch("audio_guard.run", run):
            await a.pause_media()
            await a.review({}, True)
        self.assertNotIn("play", [c.args[-1] for c in run.await_args_list])

    async def test_learning(self):
        a = self.s.audio
        a.live = {"learning": True}
        with patch(
            "audio_guard.run",
            AsyncMock(side_effect=["browser", "Playing", "track1", "", "Playing"]),
        ):
            await a.pause_media()
            self.assertTrue(await a.review(a.live))
        self.assertEqual(Service().settings["adjustment"], 1)
        self.assertFalse(a.players)

    async def test_lock(self):
        self.s.settings.update(guard=True, headset="target")
        with self.assertRaisesRegex(ValueError, "Audio Guard"):
            await self.s.update(dict(op="mode", id="target", value="Adaptive"))

    async def test_battery_cycles_and_auto_preferences(self):
        d = dict(
            id="target",
            address="10:00",
            name="Earbuds",
            connected=True,
            mode="Off",
            cells={"Left": [9, False]},
        )
        self.s.blue.devices = {"target": d}
        self.s.settings.update(preferred={"target": "Adaptive"}, output=["target"])
        self.s.mixer.items = [
            dict(id="headset", key="bluez_output.10_00.1", kind="sink", active=False)
        ]
        with (
            patch.object(self.s.rules, "fire") as fire,
            patch.object(self.s, "notify") as notify,
            patch.object(self.s.mixer, "set") as route,
            patch.object(self.s.blue, "action") as mode,
        ):
            await self.s.events()
            await self.s.events()
            self.assertEqual(
                [x.args[0] for x in fire.call_args_list], ["connected", "battery"]
            )
            mode.assert_awaited_once_with("target", "mode", "Adaptive")
            route.assert_awaited_once_with("route", "headset", None)
            d["cells"]["Left"] = [11, True]
            await self.s.events()
            d["cells"]["Left"] = [10, False]
            await self.s.events()
            self.assertEqual(
                [x.args[0] for x in notify.call_args_list].count("battery"), 2
            )
            d["connected"] = False
            await self.s.events()
            self.assertEqual(fire.call_args.args[0], "disconnected")

    async def test_triggers(self):
        from automations import EVENTS

        self.s.settings["automation"] = True
        for event in EVENTS:
            rule = dict(self.rule, event=event, id=event, device="")
            self.s.settings["rules"] = [rule]
            if event == "manual":
                await self.s.update(dict(op="test", id=event))
            else:
                self.s.rules.fire(event)
            await self.s.rules.jobs[event]
            self.assertIn(
                "exit 0 " + ("test" if event == "manual" else event),
                self.s.rules.history[0],
            )
            self.s.rules.fire(event)
            self.assertIn("skipped repeated event", self.s.rules.history[0])

    async def test_mixer_targets_and_failure(self):
        for kind in ("sink", "source", "sink-input"):
            self.s.mixer.items = [dict(id="active", key="test", kind=kind)]
            with (
                patch("mixer.run", new_callable=AsyncMock) as run,
                patch.object(self.s.mixer, "refresh"),
            ):
                for op, value, expected in [
                    ("volume", 35, "35%"),
                    ("mute", True, "1"),
                    ("mute", False, "0"),
                ]:
                    await self.s.mixer.set(op, "active", value)
                    run.assert_awaited_with(
                        "pactl", "set-" + kind + "-" + op, "test", expected
                    )
                with self.assertRaises(ValueError):
                    await self.s.mixer.set("volume", "active", 101)
                with self.assertRaises(ValueError):
                    await self.s.mixer.set("volume", "missing", 50)

    async def test_import_is_atomic(self):
        original = self.s.settings.copy()
        for invalid in (
            {"threshold": 200},
            {"zone": [-40, -41]},
            {"rules": [dict(self.rule, value="1 +")]},
        ):
            with self.assertRaises(ValueError):
                await self.s.update(
                    dict(op="import", value={"compact": True, **invalid})
                )
            self.assertEqual(original, self.s.settings)
