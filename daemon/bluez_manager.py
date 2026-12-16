import asyncio
import json
import time

from dbus_next import BusType, Message, MessageType, Variant
from dbus_next.aio import MessageBus
from headset_protocols import Headset, kind, profile_choices


async def run(*args):
    p = await asyncio.create_subprocess_exec(*args, stdout=-1, stderr=-1)
    try:
        out, err = await asyncio.wait_for(p.communicate(), 6)
    except BaseException:
        if p.returncode is None:
            p.kill()
        await p.wait()
        raise
    if p.returncode:
        raise RuntimeError(err.decode(errors="replace")[:180] or "Command failed")
    return out.decode().strip()


class Bluez:
    def __init__(self):
        self.bus = None
        self.owner = None
        self.adapters = {}
        self.devices = {}
        self.links = {}
        self.retry = {}
        self.discovery = None
        self.cards = []

    async def call(self, path, iface, member, sig="", body=None, timeout=12):
        if not self.bus or not self.bus.connected:
            self.bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
        reply = await asyncio.wait_for(
            self.bus.call(
                Message(
                    destination="org.bluez",
                    path=path,
                    interface=iface,
                    member=member,
                    signature=sig,
                    body=body or [],
                )
            ),
            timeout,
        )
        if reply.message_type == MessageType.ERROR:
            raise RuntimeError(str(reply.body[0] if reply.body else reply.error_name))
        if member == "GetManagedObjects":
            self.owner = reply.sender
        return reply.body[0] if reply.body else None

    async def scan(self, adapter, mode):
        if self.discovery:
            old = self.discovery
            self.discovery = None
            try:
                await self.call(old, "org.bluez.Adapter1", "StopDiscovery")
            except RuntimeError:
                pass
        if mode != "stop":
            if mode not in ("auto", "bredr") or adapter not in self.adapters:
                raise ValueError("Select an adapter")
            await self.call(
                adapter,
                "org.bluez.Adapter1",
                "SetDiscoveryFilter",
                "a{sv}",
                [{"Transport": Variant("s", mode)}],
            )
            await self.call(adapter, "org.bluez.Adapter1", "StartDiscovery")
            self.discovery = adapter
            self.deadline = time.monotonic() + 45

    async def action(self, path, op, value):
        if op == "scan":
            return await self.scan(path, value)
        if op in ("power", "trust"):
            power = op == "power"
            if (
                path not in (self.adapters if power else self.devices)
                or type(value) != bool
            ):
                raise ValueError("Invalid device")
            return await self.call(
                path,
                "org.freedesktop.DBus.Properties",
                "Set",
                "ssv",
                [
                    "org.bluez.Adapter1" if power else "org.bluez.Device1",
                    "Powered" if power else "Trusted",
                    Variant("b", value),
                ],
            )
        if path not in self.devices:
            raise ValueError("Device is no longer available")
        d = self.devices[path]
        if op == "rename" and isinstance(value, str) and len(value) <= 80:
            return await self.call(
                path,
                "org.freedesktop.DBus.Properties",
                "Set",
                "ssv",
                ["org.bluez.Device1", "Alias", Variant("s", value.strip())],
            )
        if op == "forget":
            return await self.call(
                d["adapter"], "org.bluez.Adapter1", "RemoveDevice", "o", [path]
            )
        if op == "profile" and value in d["profiles"]:
            return await run("pactl", "set-card-profile", d["card"], value)
        if op == "codec" and value in d["codecs"]:
            return await run(
                "pactl", "send-message", d["handler"], "switch-codec", json.dumps(value)
            )
        if op in ("mode", "latency"):
            if path not in self.links:
                raise ValueError("Connect the headset first")
            return await self.links[path].change(op, value)
        if op == "pair":
            if self.discovery:
                await self.scan(self.discovery, "stop")
            await self.call(path, "org.bluez.Device1", "Pair", timeout=70)
            op = "connect"
        if op not in ("connect", "disconnect"):
            raise ValueError("Unavailable command")
        return await self.call(path, "org.bluez.Device1", op.title(), timeout=25)

    async def audio_cards(self):
        try:
            self.cards = json.loads(await run("pactl", "-f", "json", "list", "cards"))
        except (OSError, RuntimeError, ValueError, asyncio.TimeoutError):
            self.cards = []

    async def refresh(self, watch):
        if self.discovery and time.monotonic() > self.deadline:
            await self.scan(self.discovery, "stop")
        raw = await self.call(
            "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects"
        )
        adapters = {}
        devices = {}
        for path, ifaces in raw.items():
            for iface, target in [
                ("org.bluez.Adapter1", adapters),
                ("org.bluez.Device1", devices),
            ]:
                if iface not in ifaces:
                    continue
                p = {k: v.value for k, v in ifaces[iface].items()}
                addr = p["Address"]
                d = target[path] = dict(
                    id=path, name=p.get("Alias", addr), address=addr
                )
                if target is adapters:
                    d.update(
                        power=p.get("Powered", False), scanning=self.discovery == path
                    )
                    continue
                model = kind(p.get("Name", d["name"]))
                icon = p.get("Icon", "")
                d.update(
                    adapter=p["Adapter"],
                    icon=icon,
                    model=model,
                    connected=p.get("Connected", False),
                    paired=p.get("Paired", False),
                    trusted=p.get("Trusted", False),
                    audio=model != "generic"
                    or icon.startswith("audio")
                    or any(
                        u.startswith(("0000110b", "0000111e", "00001108"))
                        for u in p.get("UUIDs", [])
                    ),
                    profiles={},
                    codecs={},
                    cells={},
                )
                battery = ifaces.get("org.bluez.Battery1", {}).get("Percentage")
                if battery:
                    d["cells"]["Device"] = [battery.value, False]
                if d["connected"]:
                    self.retry.pop(path, None)
                    if model in ("airpods", "nothing"):
                        if path not in self.links:
                            self.links[path] = Headset(addr, model)
                        link = self.links[path]
                        d.update(link.state)
                        if not link.state["cells"] and battery:
                            d["cells"] = {"Device": [battery.value, False]}
                    for card in self.cards:
                        if addr.upper().replace(":", "_") not in card["name"].upper():
                            continue
                        d.update(
                            card=card["name"],
                            profiles=profile_choices(card.get("profiles", {}), model),
                            profile=card.get("active_profile"),
                        )
                        d["handler"] = "/card/" + card["name"] + "/bluez"
                        try:
                            codecs = json.loads(
                                await run(
                                    "pactl", "send-message", d["handler"], "list-codecs"
                                )
                            )
                            d["codecs"] = {
                                str(c["name"]): c.get("description", c["name"])
                                for c in codecs
                                if isinstance(c, dict) and "name" in c
                            }
                            d["codec"] = str(
                                json.loads(
                                    await run(
                                        "pactl",
                                        "send-message",
                                        d["handler"],
                                        "get-codec",
                                    )
                                )
                            )
                        except (
                            RuntimeError,
                            ValueError,
                            OSError,
                            asyncio.TimeoutError,
                        ):
                            pass
        if self.discovery and not adapters.get(self.discovery, {}).get("power"):
            self.discovery = None
        for path in list(self.links):
            if not devices.get(path, {}).get("connected"):
                self.links.pop(path).close()
        self.devices, self.adapters = devices, adapters
        for path, d in devices.items():
            if (
                path in watch
                and d["trusted"]
                and d["paired"]
                and not d["connected"]
                and adapters.get(d["adapter"], {}).get("power")
                and time.monotonic() > self.retry.get(path, 0)
            ):
                self.retry[path] = time.monotonic() + 45
                asyncio.create_task(self.reconnect(path))

    async def reconnect(self, path):
        try:
            await self.action(path, "connect", None)
        except (KeyError, RuntimeError, OSError, asyncio.TimeoutError):
            self.retry[path] = time.monotonic() + 120

    def close(self):
        for link in self.links.values():
            link.close()
        self.links.clear()
        if self.bus:
            self.bus.disconnect()
