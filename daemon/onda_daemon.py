#!/usr/bin/env python3
import asyncio
import contextlib
import hmac
import json
import os
import secrets
import signal
from pathlib import Path

from audio_guard import Audio
from bluez_manager import Bluez
from mouse_daemon import BUTTONS, COMMANDS, Mouse
from websockets.asyncio.server import broadcast, serve
from websockets.exceptions import ConnectionClosed

DEFAULTS = dict(
    eq=False,
    bass=False,
    guard=False,
    zone=[-47, -18],
    gains=[0] * 10,
    watch=[],
    headset="",
    mouse="",
    enabled=False,
    bindings={k: ("Wheel" if k == "Middle" else "Default") for k in BUTTONS},
    wheel=list(COMMANDS)[:8],
)
AUDIO = {"guard", "eq", "bass", "gains", "zone"}


def validate(key, value):
    if key not in DEFAULTS or type(value) != type(DEFAULTS[key]):
        raise ValueError("Invalid setting")
    if key == "gains" and not (
        len(value) == 10 and all(type(x) == int and -12 <= x <= 12 for x in value)
    ):
        raise ValueError("Invalid equalizer")
    if key == "zone" and not (
        len(value) == 2
        and all(type(x) == int for x in value)
        and -80 <= value[0] <= value[1] - 3 <= -3
    ):
        raise ValueError("Invalid voice zone")
    if key == "watch" and not all(isinstance(x, str) for x in value):
        raise ValueError("Invalid reconnect list")
    if key == "bindings" and (
        value.keys() != BUTTONS.keys()
        or not all(a in (*COMMANDS, "Default", "None", "Wheel") for a in value.values())
        or value["Left"] != "Default"
    ):
        raise ValueError("Keep primary click enabled")
    if key == "wheel" and (
        len(value) != 8 or not all(a in (*COMMANDS, "None") for a in value)
    ):
        raise ValueError("Invalid wheel")


class Service:
    def __init__(self):
        os.umask(0o077)
        home = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "onda"
        runtime = (
            Path(os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")) / "onda"
        )
        for d in (home, runtime):
            d.mkdir(exist_ok=True, parents=True, mode=0o700)
        self.file = home / "settings.json"
        self.settings = DEFAULTS.copy()
        self.notice = ""
        if self.file.exists():
            try:
                saved = json.loads(self.file.read_text())
                for k, v in saved.items():
                    validate(k, v)
                self.settings.update(saved)
            except (ValueError, TypeError, AttributeError):
                self.notice = "Could not load saved preferences"
        self.secret = secrets.token_hex(32)
        self.key = runtime / "session"
        self.clients = set()
        self.wake = asyncio.Event()
        self.blue = Bluez()
        self.audio = Audio(self.blue, runtime)
        self.mouse = Mouse(self.settings, self.emit)
        self.error = ""
        self.lock = asyncio.Lock()

    def emit(self, event):
        broadcast(self.clients, json.dumps(event))

    def state(self):
        return dict(
            settings=self.settings,
            adapters=list(self.blue.adapters.values()),
            devices=list(self.blue.devices.values()),
            audio=self.audio.status,
            mouse=self.mouse.status,
            mice=self.mouse.devices,
            actions=list(COMMANDS),
            bluetoothError=self.error,
            notice=self.notice,
        )

    async def update(self, msg):
        op = msg["op"]
        value = msg.get("value")
        path = msg.get("id", "")
        if op == "action":
            if value not in self.settings["wheel"]:
                raise ValueError("Unassigned action")
            return await self.mouse.action(value)
        if op == "retry":
            if path == "mouse":
                self.mouse.refresh(False)
                self.mouse.refresh(bool(self.clients))
            else:
                await self.audio.apply(self.settings)
            return
        if op != "set":
            if (
                op in ("disconnect", "forget") or (op == "trust" and value is False)
            ) and path in self.settings["watch"]:
                await self.update(
                    dict(
                        op="set",
                        id="watch",
                        value=[p for p in self.settings["watch"] if p != path],
                    )
                )
            await self.blue.action(path, op, value)
            if op == "forget" and self.settings["headset"] == path:
                await self.update(dict(op="set", id="headset", value=""))
            self.wake.set()
            return
        validate(path, value)
        async with self.lock:
            if self.settings[path] == value:
                return
            new = {**self.settings, path: value}
            if path in AUDIO and path != "zone" and (path != "gains" or new["eq"]):
                try:
                    await self.audio.apply(new)
                except Exception:
                    with contextlib.suppress(Exception):
                        await self.audio.apply(self.settings)
                    raise
            self.settings.update(new)
            if self.audio.worker:
                self.audio.live.update(self.settings)
            temp = self.file.with_suffix(".tmp")
            temp.write_text(json.dumps(self.settings))
            temp.replace(self.file)
            self.notice = ""
            self.mouse.refresh(bool(self.clients))

    async def handle(self, ws):
        nonce = secrets.token_hex(32)
        try:
            await ws.send(json.dumps({"challenge": nonce}))
            expected = hmac.digest(self.secret.encode(), nonce.encode(), "sha256").hex()
            answer = await asyncio.wait_for(ws.recv(), 5)
            if not isinstance(answer, str) or not hmac.compare_digest(expected, answer):
                return
            self.clients.add(ws)
            self.wake.set()
            await ws.send(json.dumps({"state": self.state()}))
            async for raw in ws:
                try:
                    await self.update(json.loads(raw))
                    await ws.send(json.dumps({"state": self.state(), "done": True}))
                except Exception as exc:
                    await ws.send(
                        json.dumps(
                            {
                                "error": str(exc)[:200] or "Operation timed out",
                                "done": True,
                            }
                        )
                    )
        except (ConnectionClosed, asyncio.TimeoutError, TypeError):
            pass
        finally:
            self.clients.discard(ws)
            if not self.clients:
                self.mouse.refresh(False)

    async def poll(self):
        while True:
            try:
                await self.blue.audio_cards()
                await self.blue.refresh(self.settings["watch"])
                self.error = ""
            except Exception as e:
                self.error = str(e) or "Bluetooth unavailable"
                self.blue.adapters.clear()
                self.blue.devices.clear()
                self.blue.close()
                self.blue.bus = None
                self.blue.discovery = None
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self.wake.wait(), 2 if self.clients else 8)
            self.wake.clear()

    async def main(self):
        done = asyncio.Event()
        for sig in (signal.SIGTERM, signal.SIGINT):
            asyncio.get_running_loop().add_signal_handler(sig, done.set)
        async with serve(
            self.handle,
            "127.0.0.1",
            8765,
            origins=["null", "file://", None],
            max_size=8192,
            ping_interval=10,
            ping_timeout=8,
        ):
            self.key.write_text(self.secret)
            poll = asyncio.create_task(self.poll())
            try:
                with contextlib.suppress(Exception):
                    await self.audio.apply(self.settings)
                n = 0
                previous = None
                while not done.is_set():
                    if n % 15 == 0:
                        self.mouse.refresh(bool(self.clients))
                    if self.clients:
                        data = json.dumps({"state": self.state()})
                        if previous != data:
                            broadcast(self.clients, data)
                        previous = data
                    n += 1
                    await asyncio.sleep(0.1)
            finally:
                self.key.unlink(missing_ok=True)
                poll.cancel()
                self.mouse.refresh(False)
                await self.audio.stop()
                self.blue.close()


if __name__ == "__main__":
    asyncio.run(Service().main())
