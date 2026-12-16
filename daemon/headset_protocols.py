"""Headset transports. Only report modes and cells received on the wire."""

import asyncio
import socket
import struct
import time

NOTHING = {1: "ANC", 2: "Medium", 3: "Low", 4: "Adaptive", 5: "Off", 7: "Transparency"}
APPLE = {1: "Off", 2: "ANC", 3: "Transparency", 4: "Adaptive"}


def kind(name):
    name = name.lower()
    if "airpods pro" in name:
        return "airpods"
    if "ear (a)" in name or "ear(a)" in name:
        return "nothing"
    if "jabra" in name and "65" in name:
        return "jabra"
    return "generic"


def crc(data):
    c = 0xFFFF
    for b in data:
        c ^= b
        for _ in range(8):
            c = (c >> 1) ^ (0xA001 if c & 1 else 0)
    return struct.pack("<H", c)


def nt(cmd, payload=b""):
    body = struct.pack("<BHHHB", 85, 0x160, cmd, len(payload), 1) + payload
    return body + crc(body)


def frames(buf):
    while len(buf) >= 10:
        n = 10 + int.from_bytes(buf[5:7], "little")
        if not buf.startswith(bytes.fromhex("556001")) or n > 4096:
            del buf[0]
            continue
        if len(buf) < n:
            return
        raw = bytes(buf[:n])
        del buf[:n]
        if crc(raw[:-2]) == raw[-2:]:
            yield int.from_bytes(raw[3:5], "little"), raw[8:-2]


def decode_nt(data, state):
    for cmd, p in frames(data):
        if cmd in (0x4007, 0xE001) and p:
            if len(p) < 1 + p[0] * 2:
                continue
            if cmd == 0x4007:
                state["cells"].clear()
            for i in range(1, 1 + p[0] * 2, 2):
                part = {2: "Left", 3: "Right", 4: "Case"}.get(p[i])
                level = p[i + 1] & 127
                if part and level <= 100:
                    state["cells"][part] = [level, bool(p[i + 1] & 128)]
        elif cmd in (0x401E, 0xE003) and len(p) >= 2:
            state["mode"] = NOTHING.get(p[1])
        elif cmd == 0x4041 and p:
            state["latency"] = p[0] == 1


def decode_aap(data, state):
    if len(data) < 7 or data[:4] != bytes.fromhex("04000400"):
        return
    if data[4:7] == bytes([9, 0, 13]) and len(data) >= 8:
        state["mode"] = APPLE.get(data[7])
    if data[4:6] == bytes([4, 0]):
        for offset in range(7, min(len(data) - 4, 7 + 5 * data[6]), 5):
            part = {4: "Left", 2: "Right", 8: "Case"}.get(data[offset])
            level, status = data[offset + 2 : offset + 4]
            if part and level <= 100 and status != 4:
                state["cells"][part] = [level, status == 1]
            elif part:
                state["cells"].pop(part, None)


def profile_choices(profiles, model):
    def title(key):
        if model == "jabra":
            if "a2dp" in key:
                return "Music · " + key
            if "headset" in key or "handsfree" in key:
                return "Calls + mic · " + key
        return key

    return {
        k: title(k)
        for k, v in profiles.items()
        if v.get("available") not in ("no", False) and k != "off"
    }


class Headset:
    def __init__(self, address, model):
        self.address = address
        self.apple = model == "airpods"
        self.modes = APPLE if self.apple else NOTHING
        self.state = {"cells": {}, "mode": None, "modes": list(self.modes.values())}
        self.sock = None
        self.task = asyncio.create_task(self.watch())

    def close(self):
        self.task.cancel()
        if self.sock:
            self.sock.close()

    async def send(self, data):
        if not self.sock:
            raise ValueError("Headset control channel unavailable")
        await asyncio.wait_for(
            asyncio.get_running_loop().sock_sendall(self.sock, data), 2
        )

    async def change(self, key, value):
        if key == "latency" and not self.apple and isinstance(value, bool):
            await self.send(nt(0xF040, bytes([1 if value else 2])))
            await asyncio.sleep(0.4)
            await self.send(nt(0xC041))
            for _ in range(15):
                if self.state.get("latency") == value:
                    return
                await asyncio.sleep(0.1)
            raise ValueError("Earbuds did not confirm low latency")
        if key != "mode" or value not in self.modes.values():
            raise ValueError("Unsupported listening mode")
        code = next(i for i, m in self.modes.items() if m == value)
        await self.send(
            bytes([4, 0, 4, 0, 9, 0, 13, code, 0, 0, 0])
            if self.apple
            else nt(0xF00F, bytes([1, code, 0]))
        )
        for i in range(20):
            await asyncio.sleep(0.1)
            if self.state["mode"] == value:
                return
            if not self.apple and i == 4:
                await self.send(nt(0xC01E))
        raise ValueError("Headset did not confirm mode")

    async def watch(self):
        loop = asyncio.get_running_loop()
        while True:
            try:
                typ, proto, port = (
                    (socket.SOCK_SEQPACKET, socket.BTPROTO_L2CAP, 0x1001)
                    if self.apple
                    else (socket.SOCK_STREAM, socket.BTPROTO_RFCOMM, 15)
                )
                with socket.socket(socket.AF_BLUETOOTH, typ, proto) as s:
                    s.settimeout(5)
                    await asyncio.to_thread(s.connect, (self.address, port))
                    s.setblocking(False)
                    self.sock = s
                    self.state.pop("problem", None)
                    buf = bytearray()
                    if self.apple:
                        for packet in (
                            "00000400010002000000000000000000",
                            "040004004d00d700000000000000",
                            "040004000f00ffffffffff",
                        ):
                            await self.send(bytes.fromhex(packet))
                            await asyncio.sleep(0.1)
                    else:
                        await self.send(nt(0xC006))
                        await asyncio.sleep(0.6)
                    next_read = count = 0
                    while True:
                        if not self.apple and time.monotonic() >= next_read:
                            await self.send(nt(0xC01E))
                            if count % 5 == 0:
                                await self.send(nt(0xC007))
                                await self.send(nt(0xC041))
                            count += 1
                            next_read = time.monotonic() + 3
                        try:
                            data = await asyncio.wait_for(loop.sock_recv(s, 4096), 1)
                        except asyncio.TimeoutError:
                            continue
                        if not data:
                            raise ConnectionError("Control channel closed")
                        if self.apple:
                            decode_aap(data, self.state)
                        else:
                            buf.extend(data)
                            decode_nt(buf, self.state)
            except (AttributeError, OSError, ValueError) as exc:
                self.state.pop("latency", None)
                self.state.update(
                    problem=str(exc) or "Control timeout", cells={}, mode=None
                )
            finally:
                self.sock = None
            await asyncio.sleep(15)
