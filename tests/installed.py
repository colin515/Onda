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

        async def send(op, key="", value=None):
            await ws.send(json.dumps(dict(op=op, id=key, value=value)))
            while True:
                reply = await receive()
                if reply.get("done"):
                    assert not reply.get("error"), reply
                    return reply["state"]

        state = initial
        for _ in range(15):
            if any(x["id"] == "sink:studio" for x in state["mixer"]):
                break
            await asyncio.sleep(0.2)
            state = await send("retry", "bluetooth")
        await send("volume", "sink:studio", 47)
        assert "47%" in call("pactl", "get-sink-volume", "studio")
        await send("volume", "sink:studio", 100)
        for muted in (True, False):
            await send("mute", "sink:studio", muted)
            assert call("pactl", "get-sink-mute", "studio").endswith(
                "yes" if muted else "no"
            )
        for target in ("voice", "studio"):
            await send("route", "sink:" + target)
            assert call("pactl", "get-default-sink") == target
        call("pactl", "set-default-source", "voice.monitor")
        await send("testMic", value=True)
        await asyncio.sleep(0.35)
        assert (await send("retry", "bluetooth"))["meter"] is not None
        await send("testMic", value=False)
        await asyncio.sleep(0.2)
        assert (await send("retry", "bluetooth"))["meter"] is None
        print("PASS volume, mute, output switching, microphone start and stop")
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
        await set_value("eq", True)
        await set_value("guard", True)
        await asyncio.sleep(1)
        assert "onda.voice" in call("pactl", "list", "short", "sources")
        assert call("pactl", "get-default-sink") == "onda.eq"


if __name__ == "__main__":
    asyncio.run(main())
