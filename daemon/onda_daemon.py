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
from pairing import Agent
from automations import Rules, validate_rules
from mixer import Mixer
from bluez_manager import run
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
    favourites=[],
    output=[],
    preferred={},
    quick={},
    threshold=20,
    alerts=["battery", "errors"],
    hold=3,
    frames=6,
    learning=False,
    adjustment=0,
    response="pause",
    automation=False,
    rules=[],
    welcome=True,
    compact=False,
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
    if key in ("alerts", "favourites", "output") and not all(
        isinstance(x, str) for x in value
    ):
        raise ValueError("Invalid list")
    if key in ("preferred", "quick") and not all(
        isinstance(x, str) for x in value.values()
    ):
        raise ValueError("Invalid device defaults")
    limits = {
        "threshold": (5, 50),
        "hold": (1, 12),
        "frames": (3, 20),
        "adjustment": (0, 10),
    }
    if key in limits and not limits[key][0] <= value <= limits[key][1]:
        raise ValueError("Out of range")
    if key == "rules":
        validate_rules(value)
    if key == "response" and value not in ("pause", "lower"):
        raise ValueError("Invalid response")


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
                saved = {k: v for k, v in saved.items() if k in DEFAULTS}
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
        self.agent = Agent(self)
        self.rules = Rules(self)
        self.mixer = Mixer(self)
        self.audio.learn = self.learn
        self.operations = {}
        self.previous = {}
        self.low = set()
        self.pending_modes = set()
        self.pending_outputs = set()
        self.last_output = None
        self.error = ""
        self.lock = asyncio.Lock()

    def save(self):
        temp = self.file.with_suffix(".tmp")
        temp.write_text(json.dumps(self.settings))
        temp.replace(self.file)

    def learn(self):
        self.settings["adjustment"] = min(10, self.settings["adjustment"] + 1)
        self.audio.live["adjustment"] = self.settings["adjustment"]
        self.save()
        self.rules.log("Playback resumed early · increased speech delay")

    def emit(self, event):
        broadcast(self.clients, json.dumps(event))

    def state(self):
        return dict(
            settings=self.settings,
            adapters=list(self.blue.adapters.values()),
            devices=list(self.blue.devices.values()),
            audio=self.audio.status,
            pairing=self.agent.pending,
            agent=self.agent.status,
            operations=self.operations,
            history=self.rules.history,
            running=list(self.rules.jobs),
            mixer=self.mixer.items,
            meter=self.mixer.level,
            audioError=self.mixer.error,
            bluetoothError=self.error,
            notice=self.notice,
        )

    async def update(self, msg):
        op = msg["op"]
        value = msg.get("value")
        path = msg.get("id", "")
        if op == "answer":
            return self.agent.answer(path, value)
        if op == "retry":
            if path == "bluetooth":
                self.wake.set()
                return
            async with self.lock:
                await self.audio.apply(self.settings)
            return
        if op == "testMic":
            if self.mixer.task and not self.mixer.task.done():
                self.mixer.task.cancel()
            elif value:
                self.mixer.task = asyncio.create_task(self.mixer.test())
            return
        if op in ("route", "volume", "mute"):
            return await self.mixer.set(op, path, value)
        if op == "stop":
            self.rules.stop(path or None)
            if not path:
                await self.update(dict(op="set", id="automation", value=False))
            return
        if op == "test":
            rule = next(r for r in self.settings["rules"] if r["id"] == path)
            self.rules.start(rule, "test", self.blue.devices.get(rule["device"], {}))
            return
        if op == "import":
            if not isinstance(value, dict):
                raise ValueError("Invalid backup")
            for k, v in value.items():
                validate(k, v)
            new = {
                **self.settings,
                **value,
                "automation": False,
                "guard": False,
                "preferred": {},
            }
            new["rules"] = [dict(r, enabled=False) for r in new["rules"]]
            async with self.lock:
                self.rules.stop()
                try:
                    await self.audio.apply(new)
                except Exception:
                    with contextlib.suppress(Exception):
                        await self.audio.apply(self.settings)
                    raise
                self.settings.update(new)
                self.save()
            return
        if op == "mode" and self.settings["guard"] and path == self.settings["headset"]:
            raise ValueError(
                "Turn off Audio Guard before changing this listening mode."
            )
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
            if op in ("pair", "connect", "disconnect"):
                if path in self.operations:
                    raise ValueError("Device is already busy")
                self.operations[path] = op
                asyncio.create_task(self.device_task(path, op, value))
                return
            await self.blue.action(path, op, value)
            if op == "forget":
                for key in ("favourites", "output"):
                    await self.update(
                        dict(
                            op="set",
                            id=key,
                            value=[x for x in self.settings[key] if x != path],
                        )
                    )
                for key in ("preferred", "quick"):
                    await self.update(
                        dict(
                            op="set",
                            id=key,
                            value={
                                k: v for k, v in self.settings[key].items() if k != path
                            },
                        )
                    )
                if self.settings["headset"] == path:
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
            self.save()
            if path == "automation" and not value:
                self.rules.stop()
            if path == "rules":
                self.rules.stop()
            self.notice = ""

    async def device_task(self, path, op, value):
        name = self.blue.devices.get(path, {}).get("name", path)
        try:
            await self.blue.action(path, op, value)
            self.rules.log(name + " · " + op + " succeeded")
        except Exception as exc:
            message = (
                f"{name} · {op} failed. Check pairing mode and other connections. {exc}"
            )
            self.rules.log(message)
            self.emit({"error": message})
            self.notify("errors", message)
        finally:
            self.operations.pop(path, None)
            if self.agent.pending and self.agent.pending["device"] == path:
                self.agent.finish()
            self.wake.set()

    def notify(self, event, message):
        if event in self.settings["alerts"]:

            async def send():
                with contextlib.suppress(Exception):
                    await run("notify-send", "--", "Onda", message)

            asyncio.create_task(send())

    async def events(self):
        current = {k: d for k, d in self.blue.devices.items() if d["connected"]}
        for k in self.previous.keys() - current.keys():
            d = self.previous[k]
            self.rules.fire("disconnected", d)
            self.rules.log(d["name"] + " disconnected")
            self.notify("connection", d["name"] + " disconnected")
            self.low.discard(k)
            self.pending_outputs.discard(k)
            self.pending_modes.discard(k)
        for k, d in current.items():
            if k not in self.previous:
                self.rules.fire("connected", d)
                self.rules.log(d["name"] + " connected")
                self.notify("connection", d["name"] + " connected")
                if k in self.settings["preferred"]:
                    self.pending_modes.add(k)
                if k in self.settings["output"]:
                    self.pending_outputs.add(k)
            if k in self.pending_modes and d.get("mode"):
                self.pending_modes.discard(k)
                mode = self.settings["preferred"].get(k)
                if (
                    mode
                    and mode != d["mode"]
                    and not (self.settings["guard"] and self.settings["headset"] == k)
                ):
                    try:
                        await self.blue.action(k, "mode", mode)
                    except Exception as exc:
                        self.rules.log("Preferred mode · " + str(exc))
            if k in self.pending_outputs:
                output = next(
                    (
                        x
                        for x in self.mixer.items
                        if x["kind"] == "sink"
                        and d["address"].replace(":", "_").upper()
                        in x["key"].upper().replace(":", "_")
                    ),
                    None,
                )
                if output:
                    self.pending_outputs.discard(k)
                    if not output["active"]:
                        try:
                            await self.mixer.set("route", output["id"], None)
                        except Exception as exc:
                            self.rules.log("Preferred output · " + str(exc))
            levels = [v[0] for v in d["cells"].values() if not v[1]]
            if levels and min(levels) <= self.settings["threshold"]:
                if k not in self.low:
                    self.low.add(k)
                    self.rules.fire("battery", d)
                    self.notify(
                        "battery",
                        d["name"] + " · low battery " + str(min(levels)) + "%",
                    )
            elif d["cells"]:
                self.low.discard(k)
        self.previous = current

    async def mixers(self):
        while True:
            async with self.mixer.lock:
                await self.mixer.refresh()
            output = next(
                (x for x in self.mixer.items if x["kind"] == "sink" and x["active"]),
                None,
            )
            if output and self.last_output and self.last_output != output["id"]:
                self.rules.fire("output", output)
            if output:
                self.last_output = output["id"]
            await asyncio.sleep(1.2 if self.clients else 5)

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
                self.agent.finish()
                self.wake.set()

    async def poll(self):
        while True:
            try:
                await self.blue.audio_cards()
                await self.blue.refresh(self.settings["watch"])
                await self.agent.sync()
                await self.events()
                self.error = ""
            except Exception as e:
                self.error = str(e) or "Bluetooth unavailable"
                self.blue.adapters.clear()
                self.blue.devices.clear()
                self.agent.finish()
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
            max_size=524288,
            ping_interval=10,
            ping_timeout=8,
        ):
            self.key.write_text(self.secret)
            poll = asyncio.create_task(self.poll())
            mixer = asyncio.create_task(self.mixers())
            self.rules.fire("login")
            talking = False
            try:
                with contextlib.suppress(Exception):
                    await self.audio.apply(self.settings)
                previous = None
                while not done.is_set():
                    if talking != self.audio.status["talking"]:
                        talking = not talking
                        self.rules.fire(
                            "speech" if talking else "quiet",
                            self.blue.devices.get(self.settings["headset"]),
                        )
                    if self.clients:
                        data = json.dumps({"state": self.state()})
                        if previous != data:
                            broadcast(self.clients, data)
                        previous = data
                    await asyncio.sleep(0.1)
            finally:
                self.key.unlink(missing_ok=True)
                poll.cancel()
                mixer.cancel()
                jobs = list(self.rules.jobs.values())
                self.rules.stop()
                await asyncio.gather(*jobs, return_exceptions=True)
                if self.mixer.task:
                    self.mixer.task.cancel()
                self.agent.finish()
                self.wake.set()
                await self.audio.stop()
                self.blue.close()


if __name__ == "__main__":
    asyncio.run(Service().main())
