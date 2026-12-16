import asyncio
import contextlib
import json
import math
from array import array
from bluez_manager import run


async def listing(kind):
    return json.loads(await run("pactl", "-f", "json", "list", kind))


class Mixer:
    def __init__(self, service):
        self.s = service
        self.items = []
        self.error = ""
        self.level = None
        self.task = None
        self.lock = asyncio.Lock()

    async def refresh(self):
        try:
            out, src, sinks, sources, apps = await asyncio.gather(
                run("pactl", "get-default-sink"),
                run("pactl", "get-default-source"),
                listing("sinks"),
                listing("sources"),
                listing("sink-inputs"),
            )
            if out == "onda.eq":
                out = self.s.audio.original
            result = []
            for kind, rows, default in [
                ("sink", sinks, out),
                ("source", sources, src),
                ("sink-input", apps, None),
            ]:
                for row in rows:
                    prop = row.get("properties", {})
                    key = str(row.get("name") or row["index"])
                    if (
                        key.startswith("onda.")
                        or key.endswith(".monitor")
                        or prop.get("node.name", "").startswith("onda.")
                        or prop.get("application.process.binary") == "pipewire"
                    ):
                        continue
                    name = (
                        row.get("description")
                        or prop.get("application.name")
                        or prop.get("media.name")
                        or key
                    )
                    v = max([x["value"] for x in row.get("volume", {}).values()] or [0])
                    result.append(
                        dict(
                            id=kind + ":" + key,
                            key=key,
                            name=name,
                            kind=kind,
                            active=key == default,
                            volume=round(100 * v / 65536),
                            mute=row.get("mute", False),
                        )
                    )
            self.items = result
            self.error = ""
        except Exception as e:
            self.error = str(e) or "Audio service unavailable"
            self.items = []

    async def test(self):
        p = None
        try:
            self.level = -90
            p = await asyncio.create_subprocess_exec(
                "parec",
                "--raw",
                "--format=s16le",
                "--rate=16000",
                "--channels=1",
                "--latency-msec=50",
                stdout=-1,
            )
            async with asyncio.timeout(8):
                while True:
                    data = array("h", await p.stdout.readexactly(3200))
                    self.level = max(
                        -90,
                        round(
                            10
                            * math.log10(
                                sum(x * x for x in data) / len(data) / 32768**2 + 1e-10
                            )
                        ),
                    )
        except TimeoutError:
            pass
        except Exception as e:
            self.s.notice = "Microphone test failed · " + str(e)
        finally:
            self.level = None
            if p and p.returncode is None:
                p.kill()
                await p.wait()

    async def set(self, op, key, v):
        async with self.lock:
            x = next((x for x in self.items if x["id"] == key), None)
            if not x:
                raise ValueError("Audio device is no longer available")
            kind = x["kind"]
            if op == "route" and kind in ("sink", "source"):
                async with self.s.lock:
                    await self.s.audio.stop()
                    try:
                        await run("pactl", "set-default-" + kind, x["key"])
                        if kind == "sink":
                            for stream in await listing("sink-inputs"):
                                if (
                                    not stream.get("properties", {})
                                    .get("node.name", "")
                                    .startswith("onda.")
                                ):
                                    with contextlib.suppress(RuntimeError):
                                        await run(
                                            "pactl",
                                            "move-sink-input",
                                            str(stream["index"]),
                                            x["key"],
                                        )
                    finally:
                        await self.s.audio.apply(self.s.settings)
            elif op == "volume" and type(v) == int and 0 <= v <= 100:
                await run("pactl", "set-" + kind + "-volume", x["key"], str(v) + "%")
            elif op == "mute" and type(v) == bool:
                await run("pactl", "set-" + kind + "-mute", x["key"], str(int(v)))
            else:
                raise ValueError("Invalid mixer operation")
            await self.refresh()
