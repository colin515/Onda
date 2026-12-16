"""Exercise the installed daemon on a disposable virtual audio desktop."""

import asyncio
import hmac
import json
import os
import subprocess
from pathlib import Path

from websockets.asyncio.client import connect


def call(*args):
    return subprocess.check_output(args, text=True).strip()


async def tones():
    # Send all ten band centres together at low level. Read the physical
    # target's monitor, downstream of the processing graph.
    import numpy as np

    freqs = np.array([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000])
    time = np.arange(96000) / 48000
    samples = np.sum(np.sin(2 * np.pi * time[:, None] * freqs), axis=1) * 700
    raw = samples.astype("<i2").tobytes()
    mic = await asyncio.create_subprocess_exec(
        "parec",
        "--raw",
        "--device=studio.monitor",
        "--rate=48000",
        "--channels=1",
        "--format=s16le",
        "--latency-msec=35",
        stdout=-1,
    )
    read = asyncio.create_task(mic.stdout.read())
    try:
        await asyncio.sleep(0.3)
        player = await asyncio.create_subprocess_exec(
            "pacat",
            "--playback",
            "--raw",
            "--rate=48000",
            "--channels=1",
            "--format=s16le",
            "--latency-msec=80",
            stdin=-1,
        )
        await asyncio.wait_for(player.communicate(raw), 8)
        assert player.returncode == 0
        await asyncio.sleep(0.3)
    finally:
        if mic.returncode is None:
            mic.terminate()
        data = await asyncio.wait_for(read, 4)
        await mic.wait()
    signal = np.frombuffer(data, dtype="<i2")
    onset = np.flatnonzero(np.abs(signal) > 300)
    assert len(onset), "No signal on studio monitor"
    start = onset[0] + 16000
    frame = signal[start : start + 48000]
    assert len(frame) == 48000
    amps = np.abs(np.fft.rfft(frame * np.hanning(len(frame))))[freqs]
    return amps


async def main():
    key = (Path(os.environ["XDG_RUNTIME_DIR"]) / "onda/session").read_bytes()
    async with connect("ws://127.0.0.1:8765", origin="null", proxy=None) as ws:

        async def receive():
            return json.loads(await asyncio.wait_for(ws.recv(), 15))

        challenge = (await receive())["challenge"]
        await ws.send(hmac.digest(key, challenge.encode(), "sha256").hex())
        initial = (await receive())["state"]
        print("PASS socket", initial["bluetoothError"], initial["adapters"])

        async def set_value(k, value):
            await ws.send(json.dumps(dict(op="set", id=k, value=value)))
            while True:
                reply = await receive()
                if reply.get("done"):
                    assert "error" not in reply, reply.get("error")
                    assert reply["state"]["settings"][k] == value
                    print("PASS", k, value)
                    return reply["state"]

        import numpy as np

        reference = await tones()
        await set_value("zone", [-70, 0])
        await set_value("gains", [-3, -1, 1, 2, 3, 4, 5, 6, 7, 8])
        await set_value("bass", True)
        assert call("pactl", "get-default-sink") == "onda.eq"
        bass = 20 * np.log10(await tones() / reference)
        print("Bass response (dB)", bass.round(1))
        assert bass[0] > 3 and abs(bass[5]) < 1
        await set_value("eq", True)
        await set_value("bass", False)
        gains = 20 * np.log10(await tones() / reference)
        print("EQ response (dB)", gains.round(1))
        assert gains[0] < -1 and gains[5] > 2 and gains[9] > 5
        await set_value("eq", False)
        await asyncio.sleep(0.5)
        assert call("pactl", "get-default-sink") == "studio"
        await set_value("guard", True)
        print(call("pactl", "list", "short", "sources"))
        await asyncio.sleep(1)
        call(
            "espeak-ng",
            "-w",
            "speech.wav",
            "Hello my friend. Let us talk about the weather this afternoon. It is a beautiful day today.",
        )
        player = await asyncio.create_subprocess_exec(
            "paplay", "--device=voice", "speech.wav"
        )
        heard = False
        peak = -90
        start = asyncio.get_running_loop().time()
        while asyncio.get_running_loop().time() - start < 13:
            try:
                msg = json.loads(await asyncio.wait_for(ws.recv(), 0.6))
            except TimeoutError:
                continue
            state = msg["state"]["audio"]
            assert not state.get("error"), state
            peak = max(peak, state["db"])
            if state["talking"] and not heard:
                print(
                    "Volume while talking", call("pactl", "get-sink-volume", "studio")
                )
                heard = True
            if heard and not state["talking"]:
                break
        await player.wait()
        print("peak", peak, "speech detected", heard)
        assert heard and not state["talking"]
        assert "100%" in call("pactl", "get-sink-volume", "studio")
        print(call("pactl", "get-sink-volume", "studio"))
        await set_value("guard", False)
        if Path("/dev/uinput").exists():
            await pointer(set_value, receive)
        else:
            print("SKIP kernel uinput unavailable")
        await set_value("eq", True)
        await set_value("guard", True)
        await asyncio.sleep(1)
        assert "onda.voice" in call("pactl", "list", "short", "sources")
        assert call("pactl", "get-default-sink") == "onda.eq"


async def pointer(set_value, receive):
    import evdev
    from evdev import ecodes as e

    with evdev.UInput(
        {
            e.EV_KEY: [e.BTN_LEFT, e.BTN_RIGHT, e.BTN_MIDDLE, e.BTN_SIDE, e.BTN_EXTRA],
            e.EV_REL: [e.REL_X, e.REL_Y, e.REL_WHEEL],
        },
        name="Test Onda pointer",
    ) as device:
        await asyncio.sleep(1)
        node = next(
            p.parent.name
            for p in Path("/sys/class/input").glob("event*/device")
            if (p / "name").read_text().strip() == "Test Onda pointer"
        )
        call("sudo", "setfacl", "-m", f"u:{os.getuid()}:rw", "/dev/input/" + node)
        await asyncio.sleep(2)
        state = await set_value("enabled", False)
        key = next(
            k for k, v in state["mice"].items() if v["name"] == "Test Onda pointer"
        )
        await set_value("mouse", key)
        await set_value("enabled", True)
        await asyncio.sleep(1)
        for val, expected in [(1, "show"), (0, "release")]:
            device.write(e.EV_KEY, e.BTN_MIDDLE, val)
            device.syn()
            async with asyncio.timeout(5):
                while True:
                    msg = await receive()
                    if msg.get("wheel") == expected:
                        break
                    if msg.get("state", {}).get("mouse", {}).get("error"):
                        raise AssertionError(msg["state"]["mouse"])
            print("PASS virtual mouse", expected)
        await set_value("bindings", {**state["settings"]["bindings"], "Back": "Mute"})
        before = call("pactl", "get-sink-mute", "studio")
        for value in [1, 0]:
            device.write(e.EV_KEY, e.BTN_SIDE, value)
            device.syn()
        await asyncio.sleep(0.6)
        assert before != call("pactl", "get-sink-mute", "studio")
        call("pactl", "set-sink-mute", "studio", "0")
        print("PASS side button changed output mute")
        await set_value("enabled", False)


if __name__ == "__main__":
    asyncio.run(main())
