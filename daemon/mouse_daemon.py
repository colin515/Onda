import asyncio
import contextlib
from pathlib import Path

import evdev
from bluez_manager import run
from evdev import ecodes as E

BUTTONS = {
    "Left": E.BTN_LEFT,
    "Right": E.BTN_RIGHT,
    "Middle": E.BTN_MIDDLE,
    "Back": E.BTN_SIDE,
    "Forward": E.BTN_EXTRA,
}
COMMANDS = {
    "Play / pause": ["playerctl", "play-pause"],
    "Next track": ["playerctl", "next"],
    "Previous track": ["playerctl", "previous"],
    "Volume up": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "+3%"],
    "Volume down": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "-3%"],
    "Mute": ["pactl", "set-sink-mute", "@DEFAULT_SINK@", "toggle"],
    "Overview": ["xdotool", "key", "super+s"],
    "Show desktop": ["xdotool", "key", "super+d"],
    "Copy": ["xdotool", "key", "ctrl+c"],
    "Paste": ["xdotool", "key", "ctrl+v"],
    "Go back": ["xdotool", "key", "alt+Left"],
    "Go forward": ["xdotool", "key", "alt+Right"],
    "Switch window": ["xdotool", "key", "alt+Tab"],
    "Search": ["xdotool", "key", "super"],
}


def mice():
    result = {}
    for path in evdev.list_devices():
        try:
            dev = evdev.InputDevice(path)
            with contextlib.closing(dev):
                caps = dev.capabilities()
                keys = caps.get(E.EV_KEY, [])
                if (
                    dev.name.startswith("Onda virtual")
                    or E.BTN_LEFT not in keys
                    or E.REL_X not in caps.get(E.EV_REL, [])
                    or E.KEY_A in keys
                ):
                    continue
                stable = next(
                    (
                        p
                        for p in sorted(Path("/dev/input/by-id").glob("*-event-mouse"))
                        if str(p.resolve()) == path
                    ),
                    None,
                )
                identifier = str(stable or (dev.name + " · " + dev.phys))
                result[identifier] = {
                    "name": dev.name,
                    "path": path,
                    "buttons": [name for name, c in BUTTONS.items() if c in keys],
                }
        except OSError:
            continue
    return result


class Mouse:
    def __init__(self, settings, emit):
        self.settings = settings
        self.emit = emit
        self.devices = {}
        self.status = {"active": False}
        self.task = self.timer = None
        self.pending = set()
        self.open = False
        self.down = None
        self.current = None

    def refresh(self, online):
        self.devices = mice()
        chosen = self.settings["mouse"]
        target = (
            self.devices.get(chosen) if online and self.settings["enabled"] else None
        )
        if target != self.current:
            if self.task:
                self.task.cancel()
            self.current = target
            self.status.pop("error", None)
            if target:
                self.task = asyncio.create_task(self.read(target["path"]))

    async def action(self, name):
        if name == "None":
            return
        if name not in COMMANDS:
            raise ValueError("Unknown action")
        try:
            await run(*COMMANDS[name])
        except Exception as e:
            self.status["error"] = str(e) or "Action timed out"

    async def hold(self):
        await asyncio.sleep(0.36)
        self.open = True
        self.emit({"wheel": "show", "actions": self.settings["wheel"]})

    def event(self, e, ui):
        if e.type != E.EV_KEY or e.code not in BUTTONS.values():
            ui.write_event(e)
            return
        name = next(k for k, c in BUTTONS.items() if c == e.code)
        if self.down == e.code and e.value == 0:
            self.down = None
            if self.timer:
                self.timer.cancel()
            if self.open:
                self.emit({"wheel": "release"})
                self.open = False
            else:
                ui.write(E.EV_KEY, e.code, 1)
                ui.syn()
                ui.write_event(e)
            return
        act = self.settings["bindings"][name]
        if act == "Default":
            ui.write_event(e)
        elif e.value == 1:
            if act == "Wheel":
                if self.down is None:
                    self.down = e.code
                    self.timer = asyncio.create_task(self.hold())
            elif len(self.pending) < 8:
                t = asyncio.create_task(self.action(act))
                self.pending.add(t)
                t.add_done_callback(self.pending.discard)

    async def read(self, path):
        try:
            with contextlib.closing(evdev.InputDevice(path)) as dev:
                caps = dev.capabilities()
                allowed = {
                    k: caps[k] for k in (E.EV_KEY, E.EV_REL, E.EV_MSC) if k in caps
                }
                with (
                    evdev.UInput(allowed, name="Onda virtual pointer") as ui,
                    dev.grab_context(),
                ):
                    self.status["active"] = True
                    async for event in dev.async_read_loop():
                        if event.type in allowed or event.type == E.EV_SYN:
                            self.event(event, ui)
        except Exception as e:
            self.status["error"] = str(e)
        finally:
            if self.timer:
                self.timer.cancel()
            self.down = None
            if self.open:
                self.emit({"wheel": "cancel"})
            self.open = False
            self.status["active"] = False
