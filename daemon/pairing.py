"""BlueZ Agent1. Never approve a request without an explicit UI response."""

import asyncio
import secrets
from dbus_next import DBusError, Message, MessageType
from dbus_next.service import ServiceInterface, method

PATH = "/org/onda/Agent"
MANAGER = "org.bluez.AgentManager1"


class Agent(ServiceInterface):
    def __init__(self, service):
        super().__init__("org.bluez.Agent1")
        self.service = service
        self.bus = None
        self.pending = None
        self.future = None
        self.status = "Waiting for Bluetooth"
        self.owner = None

    async def sync(self):
        blue = self.service.blue
        if not self.service.clients:
            if self.bus:
                await blue.call("/org/bluez", MANAGER, "UnregisterAgent", "o", [PATH])
                self.bus = None
            self.status = "Waiting for Onda"
            return
        if self.bus is blue.bus and self.bus:
            return
        bus = blue.bus
        if self.owner is not bus:

            def verify(msg):
                if (
                    msg.message_type == MessageType.METHOD_CALL
                    and msg.path == PATH
                    and msg.interface == "org.bluez.Agent1"
                    and msg.sender != blue.owner
                ):
                    return Message.new_error(
                        msg,
                        "org.freedesktop.DBus.Error.AccessDenied",
                        "Only BlueZ can request pairing",
                    )
                return False

            bus.add_message_handler(verify)
            bus.export(PATH, self)
            self.owner = bus
        try:
            await blue.call(
                "/org/bluez", MANAGER, "RegisterAgent", "os", [PATH, "KeyboardDisplay"]
            )
            self.bus = bus
        except Exception as exc:
            self.status = "Desktop handles pairing · " + str(exc)
            return
        try:
            await blue.call("/org/bluez", MANAGER, "RequestDefaultAgent", "o", [PATH])
            self.status = "Onda handles pairing"
        except Exception:
            self.status = (
                "Onda handles its own requests. Desktop handles incoming requests."
            )

    def finish(self):
        if self.future and not self.future.done():
            self.future.set_result(False)
        self.pending = None

    def answer(self, token, value):
        if not self.pending or token != self.pending["token"]:
            raise ValueError("Pairing request expired")
        if self.pending["kind"] == "display":
            self.finish()
            return
        if self.future and not self.future.done():
            self.future.set_result(value)

    def show(self, device, kind, code=""):
        if not self.service.clients or (self.future and not self.future.done()):
            raise DBusError("org.bluez.Error.Rejected", "No available dialog")
        d = self.service.blue.devices.get(device, {})
        address = d.get("address", device.split("dev_")[-1].replace("_", ":"))
        self.pending = dict(
            token=secrets.token_hex(12),
            name=d.get("name", address),
            address=address,
            kind=kind,
            code=code,
            device=device,
        )

    async def ask(self, device, kind, code=""):
        self.show(device, kind, code)
        f = self.future = asyncio.get_running_loop().create_future()
        try:
            value = await asyncio.wait_for(f, 55)
            if (
                kind == "pin"
                and isinstance(value, str)
                and 1 <= len(value) <= 16
                and value.isascii()
            ):
                return value
            if (
                kind == "passkey"
                and isinstance(value, str)
                and value.isascii()
                and value.isdigit()
                and len(value) <= 6
            ):
                return int(value)
            if kind not in ("pin", "passkey") and value is True:
                return
        except TimeoutError:
            pass
        finally:
            if self.future is f:
                self.pending = self.future = None
        raise DBusError("org.bluez.Error.Rejected", "Pairing denied or expired")

    @method()
    def Release(self):
        self.bus = None
        self.finish()

    @method()
    def Cancel(self):
        self.finish()

    @method()
    async def RequestPinCode(self, device: "o") -> "s":
        return await self.ask(device, "pin")

    @method()
    async def RequestPasskey(self, device: "o") -> "u":
        return await self.ask(device, "passkey")

    @method()
    async def RequestConfirmation(self, device: "o", passkey: "u"):
        await self.ask(device, "confirm", f"{passkey:06d}")

    @method()
    async def RequestAuthorization(self, device: "o"):
        await self.ask(device, "approve")

    @method()
    async def AuthorizeService(self, device: "o", uuid: "s"):
        await self.ask(device, "service", uuid)

    @method()
    def DisplayPinCode(self, device: "o", pin: "s"):
        self.show(device, "display", pin)

    @method()
    def DisplayPasskey(self, device: "o", passkey: "u", entered: "q"):
        self.show(device, "display", f"{passkey:06d} ({entered}/6)")
