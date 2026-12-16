"""Per-session PipeWire graph, local speech detection and reversible attenuation."""

import asyncio
import contextlib
import json
import time
from pathlib import Path

from bluez_manager import run

BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]


def graph(settings, sink):
    modules = [
        {"name": "libpipewire-module-" + n}
        for n in ("protocol-native", "client-node", "adapter")
    ]
    if settings["eq"] or settings["bass"]:
        nodes = []
        for i, f in enumerate(BANDS):
            gain = (settings["gains"][i] if settings["eq"] else 0) + (
                [5, 4, 2][i] if settings["bass"] and i < 3 else 0
            )
            nodes.append(
                dict(
                    type="builtin",
                    name=f"b{i}",
                    label="bq_peaking",
                    control={"Freq": f, "Q": 1.4, "Gain": min(12, gain)},
                )
            )
        links = [{"output": f"b{i}:Out", "input": f"b{i + 1}:In"} for i in range(9)]
        modules.append(
            dict(
                name="libpipewire-module-filter-chain",
                args={
                    "node.description": "Onda Equalizer",
                    "audio.channels": 2,
                    "audio.position": ["FL", "FR"],
                    "filter.graph": dict(nodes=nodes, links=links),
                    "capture.props": {
                        "node.name": "onda.eq",
                        "media.class": "Audio/Sink",
                    },
                    "playback.props": {
                        "node.name": "onda.out",
                        "node.passive": True,
                        "target.object": sink,
                    },
                },
            )
        )
    if settings["guard"]:
        modules.append(
            dict(
                name="libpipewire-module-echo-cancel",
                args={
                    "library.name": "aec/libspa-aec-webrtc",
                    "monitor.mode": True,
                    "audio.channels": 1,
                    "audio.position": ["MONO"],
                    "source.props": {
                        "node.name": "onda.voice",
                        "node.description": "Onda Voice",
                    },
                    "capture.props": {"node.name": "onda.capture"},
                    "sink.props": {"node.name": "onda.reference"},
                },
            )
        )
    return json.dumps(
        {
            "context.spa-libs": {
                "audio.convert.*": "audioconvert/libspa-audioconvert",
                "support.*": "support/libspa-support",
                "aec.*": "aec/libspa-aec-webrtc",
            },
            "context.modules": modules,
        }
    )


class Voice:
    def __init__(self):
        import numpy as np
        import onnxruntime as ort

        self.np = np
        model = Path(__file__).with_name("silero_vad_16k_op15.onnx")
        if not model.exists():
            from importlib.util import find_spec

            model = Path(find_spec("silero_vad").origin).parent / "data" / model.name
        opts = ort.SessionOptions()
        opts.inter_op_num_threads = opts.intra_op_num_threads = 1
        self.session = ort.InferenceSession(
            str(model), opts, providers=["CPUExecutionProvider"]
        )
        self.memory = np.zeros((2, 1, 128), np.float32)
        self.tail = np.zeros(64, np.float32)
        self.rate = np.array(16000, dtype=np.int64)

    def measure(self, raw):
        np = self.np
        data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
        signal = np.concatenate([self.tail, data])[None, :]
        self.tail = data[-64:]
        probability, self.memory = self.session.run(
            None, {"input": signal, "state": self.memory, "sr": self.rate}
        )
        return max(-90, round(10 * np.log10(float(np.mean(data**2)) + 1e-10))), float(
            probability.item()
        )


class Gate:
    def __init__(self):
        self.count = 0
        self.until = 0

    def feed(self, db, score, zone, now, frames=4, hold=2.2):
        self.count = self.count + 1 if zone[0] <= db <= zone[1] and score > 0.65 else 0
        if self.count >= frames:
            self.until = now + hold
        return now < self.until


async def terminate(p):
    if p and p.returncode is None:
        p.terminate()
        try:
            await asyncio.wait_for(p.wait(), 2)
        except asyncio.TimeoutError:
            p.kill()
            await p.wait()


class Audio:
    def __init__(self, blue, folder):
        self.blue = blue
        self.file = folder / "audio.conf"
        self.voice_file = folder / "voice.conf"
        self.voice_pipe = None
        self.status = {"db": -90, "talking": False, "paused": False}
        self.worker = self.pipe = self.capture = self.original = self.restore = (
            self.duck
        ) = None
        self.lock = asyncio.Lock()
        self.players = {}
        self.started = 0
        self.check_at = 0
        self.learn = None

    async def pause_media(self):
        with contextlib.suppress(OSError, RuntimeError, TimeoutError):
            for player in (await run("playerctl", "-l")).splitlines():
                with contextlib.suppress(OSError, RuntimeError, TimeoutError):
                    if await run("playerctl", "-p", player, "status") != "Playing":
                        continue
                    track = await run(
                        "playerctl",
                        "-p",
                        player,
                        "metadata",
                        "--format",
                        "{{mpris:trackid}}|{{xesam:title}}",
                    )
                    if not track.strip("|"):
                        continue
                    await run("playerctl", "-p", player, "pause")
                    self.players[player] = track
        self.started = time.monotonic()
        self.check_at = self.started
        self.status["media"] = bool(self.players)

    async def review(self, settings, restore=False):
        overridden = False
        for player, track in list(self.players.items()):
            try:
                status = await run("playerctl", "-p", player, "status")
                if status == "Playing":
                    overridden = True
                    self.players.pop(player, None)
                elif (
                    status != "Paused"
                    or await run(
                        "playerctl",
                        "-p",
                        player,
                        "metadata",
                        "--format",
                        "{{mpris:trackid}}|{{xesam:title}}",
                    )
                    != track
                ):
                    self.players.pop(player, None)
                elif restore:
                    await run("playerctl", "-p", player, "play")
            except (OSError, RuntimeError, TimeoutError):
                self.players.pop(player, None)
        if (
            overridden
            and settings.get("learning")
            and time.monotonic() - self.started < 4
            and self.learn
        ):
            self.learn()
        self.status["media"] = bool(self.players) and not restore
        if restore:
            self.players.clear()
        return overridden

    async def apply(self, settings):
        async with self.lock:
            await self.stop()
            self.status.pop("error", None)
            self.status.pop("warning", None)
            if not (settings["bass"] or settings["eq"] or settings["guard"]):
                return
            try:
                self.original = await run("pactl", "get-default-sink")
                # Independent PipeWire clients keep the echo reference on the
                # active sink and avoid loading both factories into one graph.
                if settings["eq"] or settings["bass"]:
                    self.file.write_text(
                        graph({**settings, "guard": False}, self.original)
                    )
                    self.pipe = await asyncio.create_subprocess_exec(
                        "pipewire", "-c", str(self.file)
                    )
                    await self.wait_node("sinks", "onda.eq", self.pipe)
                    sinks = json.loads(
                        await run("pactl", "-f", "json", "list", "sinks")
                    )
                    source_index = next(
                        s["index"] for s in sinks if s["name"] == self.original
                    )
                    await run("pactl", "set-default-sink", "onda.eq")
                    for stream in json.loads(
                        await run("pactl", "-f", "json", "list", "sink-inputs")
                    ):
                        prop = stream.get("properties", {})
                        if (
                            stream.get("sink") == source_index
                            and prop.get("application.process.binary")
                            and prop.get("application.process.binary") != "pipewire"
                            and not prop.get("node.name", "").startswith("onda.")
                        ):
                            with contextlib.suppress(RuntimeError):
                                await run(
                                    "pactl",
                                    "move-sink-input",
                                    str(stream["index"]),
                                    "onda.eq",
                                )
                if settings["guard"]:
                    self.voice_file.write_text(
                        graph({**settings, "eq": False, "bass": False}, self.original)
                    )
                    self.voice_pipe = await asyncio.create_subprocess_exec(
                        "pipewire", "-c", str(self.voice_file)
                    )
                    await self.wait_node("sources", "onda.voice", self.voice_pipe)
                    vad = await asyncio.to_thread(Voice)
                    self.capture = await asyncio.create_subprocess_exec(
                        "parec",
                        "--device=onda.voice",
                        "--raw",
                        "--format=s16le",
                        "--rate=16000",
                        "--channels=1",
                        "--latency-msec=50",
                        stdout=-1,
                    )
                    self.live = settings.copy()
                    self.worker = asyncio.create_task(self.listen(vad, self.live))
            except Exception as exc:
                self.status["error"] = str(exc) or "Audio setup timed out"
                await self.stop()
                raise

    async def wait_node(self, kind, node, process):
        for _ in range(30):
            await asyncio.sleep(0.1)
            if process.returncode is not None:
                break
            if any(
                line.split()[1:2] == [node]
                for line in (await run("pactl", "list", "short", kind)).splitlines()
            ):
                return
        raise RuntimeError(
            "PipeWire could not start "
            + node
            + ". Check filter-chain and WebRTC support."
        )

    async def conversation(self, active, settings):
        if active:
            self.status["talking"] = True
            if settings.get("response") == "pause":
                await self.pause_media()
            if not self.players:
                sink = await run("pactl", "get-default-sink")
                sinks = json.loads(await run("pactl", "-f", "json", "list", "sinks"))
                vol = next(s["volume"] for s in sinks if s["name"] == sink)
                levels = [str(v["value"]) for v in vol.values()]
                quiet = [str(round(int(v) * 0.28)) for v in levels]
                self.duck = (sink, levels, quiet)
                await run("pactl", "set-sink-volume", sink, *quiet)
            link = self.blue.links.get(settings["headset"])
            if link and link.state["mode"] in (
                "ANC",
                "Adaptive",
                "Medium",
                "Low",
                "Off",
            ):
                self.restore = (link, link.state["mode"])
                try:
                    await link.change("mode", "Transparency")
                    self.status["paused"] = True
                except (ValueError, OSError, TimeoutError) as exc:
                    self.status["warning"] = f"Headset command failed ({exc})."
                else:
                    self.status.pop("warning", None)
        else:
            if self.players:
                await self.review(settings, True)
            if self.duck:
                sink, levels, quiet = self.duck
                with contextlib.suppress(Exception):
                    sinks = json.loads(
                        await run("pactl", "-f", "json", "list", "sinks")
                    )
                    vol = next(s["volume"] for s in sinks if s["name"] == sink)
                    if len(quiet) == len(vol) and all(
                        abs(int(q) - v["value"]) <= 2
                        for q, v in zip(quiet, vol.values())
                    ):
                        await run("pactl", "set-sink-volume", sink, *levels)
                self.duck = None
            if self.restore:
                link, mode = self.restore
                if link.state["mode"] == "Transparency":
                    with contextlib.suppress(Exception):
                        await link.change("mode", mode)
                self.restore = None
            self.status.update(talking=False, paused=False)

    async def listen(self, vad, settings):
        gate = Gate()
        ignore_until = 0
        try:
            while True:
                raw = await asyncio.wait_for(self.capture.stdout.readexactly(1024), 5)
                db, score = vad.measure(raw)
                self.status["db"] = db
                now = time.monotonic()
                frames = settings.get("frames", 6) + (
                    settings.get("adjustment", 0) if settings.get("learning") else 0
                )
                active = gate.feed(
                    db, score, settings["zone"], now, frames, settings.get("hold", 3)
                )
                if self.players and now >= self.check_at:
                    self.check_at = now + 0.6
                    if await self.review(settings):
                        ignore_until = now + 5
                active = active and now >= ignore_until
                if active != self.status["talking"]:
                    await self.conversation(active, settings)
        except Exception as exc:
            self.status["error"] = str(exc) or "Audio capture failed"
        finally:
            await self.conversation(False, settings)
            await terminate(self.capture)
            self.status["db"] = -90

    async def stop(self):
        if self.worker:
            self.worker.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.worker
            self.worker = None
        await terminate(self.capture)
        if self.voice_pipe:
            await terminate(self.voice_pipe)
            self.voice_pipe = None
        if self.pipe:
            with contextlib.suppress(Exception):
                if await run("pactl", "get-default-sink") == "onda.eq":
                    await run("pactl", "set-default-sink", self.original)
            await terminate(self.pipe)
            self.pipe = None
