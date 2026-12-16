import asyncio, sys, os
from pathlib import Path

sys.path.insert(0, str(Path(os.getenv("SERVICE_DIR", "daemon")).resolve()))
from onda_daemon import Service
from headset_protocols import NOTHING

s = Service()
s.notice = ""
s.blue.adapters = {
    "dev": dict(
        id="dev", name="Simulated devices · UI test", power=True, scanning=False
    )
}


def device(name, model):
    return dict(
        name=name,
        model=model,
        address="00:00:00:00:00:00",
        id=model,
        adapter="dev",
        audio=True,
        connected=True,
        trusted=True,
        paired=True,
        profiles={"a2dp": "Stereo", "hfp": "Calls"},
        profile="a2dp",
        codecs={"1": "SBC", "2": "AAC"},
        codec="2",
        cells={"Left": [72, False], "Right": [85, False], "Case": [43, True]},
        mode="ANC",
        modes=list(NOTHING.values()),
        latency=False,
    )


s.blue.devices = {
    "nothing": device("Nothing Ear (a)", "nothing"),
    "airpods": device("AirPods Pro 3", "airpods"),
}
s.blue.devices["airpods"].update(connected=False, paired=False)
s.blue.devices.update(
    mouse=dict(
        device("MX Master 3S", "generic"),
        id="mouse",
        audio=False,
        icon="input-mouse",
        connected=False,
    ),
    keyboard=dict(
        device("Keychron K3", "generic"),
        id="key",
        audio=False,
        icon="input-keyboard",
        connected=False,
        paired=False,
        address="78:92:B1:02:E8:AC",
    ),
    jabra=dict(device("Jabra Evolve 65", "jabra"), connected=False),
    speaker=dict(
        device("JBL Flip 6", "generic"),
        id="speaker",
        icon="audio-speakers",
        connected=False,
        paired=False,
        address="AE:34:1C:82:A9:02",
    ),
)
s.blue.devices["airpods"]["address"] = "A2:1F:45:CC:29:FB"
assert os.getenv("ONDA_SIM") == "1"
s.settings.update(favourites=["nothing", "mouse"], headset="nothing")
for k, d in s.blue.devices.items():
    if k != "nothing":
        for key in ["modes", "mode", "latency"]:
            d.pop(key)
        d["cells"] = {}
        d["profiles"] = {}
        d["codecs"] = {}
for i, key in enumerate(("nothing", "mouse", "jabra"), 1):
    s.blue.devices[key]["address"] = f"00:11:22:33:44:{i:02d}"
s.blue.devices["mouse"].update(connected=True, cells={"Device": [91, False]})
s.settings["favourites"].append("jabra")
s.blue.devices.pop("keyboard")
s.mixer.items = [
    dict(id=k + ":" + n, key=n, name=n, kind=k, active=True, volume=v, mute=False)
    for k, n, v in [
        ("sink", "Nothing Ear (a)", 54),
        ("source", "Built-in microphone", 72),
        ("sink-input", "Firefox", 65),
    ]
]


async def poll():
    await asyncio.Future()


s.poll = s.mixers = poll


s.mixer.items[0]["key"] = "bluez_output.00_11_22_33_44_01.1"
s.mixer.items.append(
    dict(
        id="sink:internal",
        key="internal",
        name="Laptop speakers",
        active=False,
        volume=50,
        kind="sink",
        mute=False,
    )
)


async def action(path, op, value):
    if op == "scan":
        s.blue.adapters[path]["scanning"] = value != "stop"
        if value == "auto":
            s.blue.adapters["usb"] = dict(
                id="usb", name="USB", power=True, scanning=False
            )
        elif value == "stop":
            s.blue.adapters.pop("usb", None)
        return
    if op == "power":
        s.blue.adapters[path]["power"] = value
        return
    d = s.blue.devices[path]
    if op == "pair":
        await s.agent.ask(path, "confirm", "042197")
        d.update(paired=True, connected=True)
    elif op in ("connect", "disconnect"):
        d["connected"] = op == "connect"
    elif op in ("mode", "codec", "latency", "profile", "trust", "rename"):
        d[{"trust": "trusted", "rename": "name"}.get(op, op)] = value
    elif op == "forget":
        d.update(paired=False, connected=False, trusted=False)
    else:
        raise ValueError(op)


async def mixer(op, key, value):
    selected = next(c for c in s.mixer.items if c["id"] == key)
    if op == "route":
        for c in s.mixer.items:
            if c["kind"] == selected["kind"]:
                c["active"] = c is selected
    else:
        selected[op] = value


async def apply(settings):
    s.audio.live = settings.copy()


s.audio.apply = apply
s.mixer.set = mixer
s.blue.action = action
asyncio.run(s.main())
