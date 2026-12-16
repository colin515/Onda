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
