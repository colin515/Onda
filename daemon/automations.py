"""Local rules. Python runs as the logged-in user and is never imported enabled."""

import asyncio
import contextlib
import json
import os
import signal
import sys
import time

EVENTS = [
    "manual",
    "login",
    "connected",
    "disconnected",
    "battery",
    "speech",
    "quiet",
    "output",
]
ACTIONS = ["notify", "pause", "play", "volume", "python"]


def validate_rules(rules):
    if len(rules) > 24:
        raise ValueError("Maximum 24 rules")
    seen = set()
    for r in rules:
        if (
            not isinstance(r, dict)
            or set(r) != set("id name event device action value enabled".split())
            or type(r["enabled"]) != bool
            or not all(isinstance(v, str) for k, v in r.items() if k != "enabled")
        ):
            raise ValueError("Invalid rule")
        if (
            r["event"] not in EVENTS
            or r["action"] not in ACTIONS
            or not r["id"]
            or r["id"] in seen
            or not r["name"].strip()
            or len(r["value"]) > 16000
        ):
            raise ValueError("Check rule name, event and action")
        seen.add(r["id"])
        if r["action"] == "volume" and not (
            r["value"].isdigit() and 0 <= int(r["value"]) <= 100
        ):
            raise ValueError("Choose a volume between 0 and 100")
        if r["action"] == "python":
            try:
                compile(r["value"], "Onda script", "exec")
            except SyntaxError as e:
                raise ValueError(f"Line {e.lineno} · {e.msg}") from e


class Rules:
    def __init__(self, service):
        self.s = service
        self.jobs = {}
        self.last = {}
        self.history = []

    def log(self, text):
        self.history.insert(0, time.strftime("%H:%M:%S") + "  " + text[:500])
        del self.history[80:]

    def fire(self, event, device=None):
        d = device or {}
        if self.s.settings["automation"]:
            for r in self.s.settings["rules"]:
                if (
                    r["enabled"]
                    and r["event"] == event
                    and (not r["device"] or r["device"] == d.get("id"))
                ):
                    self.start(r, event, d)

    def stop(self, key=None):
        for k, t in list(self.jobs.items()):
            if key is None or key == k:
                t.cancel()

    def start(self, r, event, d):
        key = r["id"]
        now = time.monotonic()
        if key in self.jobs or (event != "test" and now - self.last.get(key, -20) < 5):
            self.log(r["name"] + " · skipped repeated event")
            return
        self.last[key] = now
        task = self.jobs[key] = asyncio.create_task(self.execute(r, event, d))
        task.add_done_callback(lambda t: self.jobs.pop(key, None))

    async def execute(self, r, event, d):
        label = r["name"] + " · " + event
        v = r["value"]
        args = {
            "notify": ["notify-send", "--", "Onda", v],
            "pause": ["playerctl", "--all-players", "pause"],
            "play": ["playerctl", "play"],
            "volume": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", v + "%"],
            "python": [sys.executable, "-I", "-c", v],
        }[r["action"]]
        proc = None
        try:
            env = {
                **os.environ,
                "ONDA_EVENT": event,
                "ONDA_DEVICE": json.dumps(d),
                "ONDA_TRIGGER": r["event"],
            }
            env.pop("PYTHONPATH", None)
            proc = await asyncio.create_subprocess_exec(
                *args, env=env, stdin=-3, stdout=-1, stderr=-2, start_new_session=True
            )
            async with asyncio.timeout(30):
                data = bytearray()
                while chunk := await proc.stdout.read(4096):
                    data.extend(chunk[: max(0, 1024 - len(data))])
                rc = await proc.wait()
            self.log(f"{label} · exit {rc} " + data.decode(errors="replace").strip())
        except asyncio.CancelledError:
            self.log(label + " · stopped")
            raise
        except Exception as exc:
            self.log(label + " · " + (str(exc) or "timed out"))
        finally:
            if proc and proc.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    os.killpg(proc.pid, signal.SIGKILL)
                await proc.wait()
