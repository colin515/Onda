import { useState } from "react";
import {
  Bluetooth,
  Headset,
  Keyboard,
  Laptop,
  Mouse,
  Smartphone,
  Speaker,
  Search,
  Star,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  ArrowDown,
  Radar,
  Zap,
  AudioLines,
  Gamepad2,
  Watch,
  Printer,
  Monitor,
  AudioWaveform,
} from "lucide-react";
import { Device, command, set, useOndaStore, go } from "../store/useOndaStore";
import { Row, Toggle } from "../components/InsetGroup";
export function Profiles({ device: d }: { device: Device }) {
  return (
    <>
      {(["profile", "codec"] as const).map((k) => {
        const options = k === "profile" ? d.profiles : d.codecs;
        return Object.keys(options).length ? (
          <Row
            key={k}
            name={k === "profile" ? "Audio profile" : "Bluetooth codec"}
          >
            <select
              aria-label={k}
              value={d[k] || ""}
              onChange={(e) => command(k, d.id, e.target.value)}
            >
              <option value="" disabled>
                Choose…
              </option>
              {Object.entries(options).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </Row>
        ) : null;
      })}
    </>
  );
}

function Earbuds() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
    >
      {[0, 1].map((i) => (
        <g key={i} transform={i ? "translate(32 0) scale(-1 1)" : ""}>
          <path d="M5 5C1 6 1 13 5 15v11a2 2 0 004 0V15c3-1 5-3 5-6S10 3 5 5Z" />
          <ellipse cx="11" cy="9" rx="1.3" ry="2.5" fill="var(--card)" />
          <path d="M6 25h2" stroke="var(--card)" />
        </g>
      ))}
    </svg>
  );
}
function DeviceIcon({ d }: { d: Device }) {
  const t = d.icon || "";
  if (
    ["nothing", "airpods"].includes(d.model) ||
    /earbud|airpods|galaxy buds|pixel buds/i.test(d.name)
  )
    return <Earbuds />;
  const Icon = t.includes("mouse")
    ? Mouse
    : t.includes("keyboard")
      ? Keyboard
      : t.includes("speaker") || /speaker|soundbar/i.test(d.name)
        ? Speaker
        : t.includes("phone") && !d.audio
          ? Smartphone
          : t.includes("computer")
            ? Laptop
            : t.includes("gaming")
              ? Gamepad2
              : t.includes("watch")
                ? Watch
                : t.includes("printer")
                  ? Printer
                  : t.includes("display")
                    ? Monitor
                    : d.audio
                      ? Headset
                      : Bluetooth;
  return <Icon size={26} strokeWidth={1.7} />;
}
function Modes({ d }: { d: Device }) {
  const s = useOndaStore((x) => x.state!.settings);
  const locked = s.guard && s.headset === d.id;
  const modes = d.modes || [];
  const levels = ["ANC", "Medium", "Low"].filter((x) => modes.includes(x));
  const anc = levels.includes(d.mode || "");
  return (
    <div className="modes">
      <div className="segment">
        {["Off", "ANC", "Adaptive", "Transparency"]
          .filter((x) => modes.includes(x))
          .map((x) => (
            <button
              key={x}
              aria-pressed={x === "ANC" ? anc : d.mode === x}
              disabled={locked || !d.mode}
              onClick={() => command("mode", d.id, x)}
            >
              {x}
            </button>
          ))}
      </div>
      {anc && levels.length > 1 && (
        <select
          aria-label="ANC strength"
          disabled={locked}
          value={d.mode}
          onChange={(e) => command("mode", d.id, e.target.value)}
        >
          {levels.map((x) => (
            <option key={x} value={x}>
              {x === "ANC" ? "High" : x}
            </option>
          ))}
        </select>
      )}
      {locked && <small>Controlled by Audio Guard</small>}
      {!d.mode && <small>{d.problem || "Waiting for headset controls…"}</small>}
    </div>
  );
}
function DeviceCard({ d, power }: { d: Device; power: boolean }) {
  const { settings: s, operations, mixer } = useOndaStore((x) => x.state!);
  const [open, expand] = useState(false);
  const [name, rename] = useState(d.name);
  const fav = s.favourites.includes(d.id);
  const toggle = (k: "favourites" | "output" | "watch") =>
    set(
      k,
      s[k].includes(d.id) ? s[k].filter((v) => v !== d.id) : [...s[k], d.id],
    );
  const move = (delta: number) => {
    const arr = s.favourites.slice();
    const i = arr.indexOf(d.id);
    arr.splice(i, 1);
    arr.splice(i + delta, 0, d.id);
    set("favourites", arr);
  };
  const op = d.connected ? "disconnect" : d.paired ? "connect" : "pair";
  const busy = operations[d.id];
  const channel = mixer.find(
    (x) =>
      x.kind === "sink" &&
      x.key
        .toUpperCase()
        .replaceAll(":", "_")
        .includes(d.address.toUpperCase().replaceAll(":", "_")),
  );
  const action = s.quick[d.id] || (d.modes ? "Modes" : "Connection");
  return (
    <div className="deviceCard">
      <div className="summary">
        <button
          aria-expanded={open}
          className="device"
          onClick={() => expand(!open)}
        >
          <span className={"symbol " + (d.connected ? "online" : "")}>
            <DeviceIcon d={d} />
          </span>
          <span className="identity">
            <strong>{d.name}</strong>
            <small>
              {busy ? (
                (
                  {
                    pair: "Pairing…",
                    connect: "Connecting…",
                    disconnect: "Disconnecting…",
                  } as Record<string, string>
                )[busy]
              ) : d.connected ? (
                <>
                  <i />
                  Connected{channel?.active ? " · Audio output" : ""}
                </>
              ) : d.paired ? (
                "Paired"
              ) : (
                d.address
              )}
            </small>
          </span>
        </button>
        {d.connected && Object.keys(d.cells).length > 0 && (
          <div className="battery">
            {Object.entries(d.cells).map(([key, [level, charging]]) => (
              <span key={key} className="cell">
                <span className="charge" aria-hidden="true">
                  <i
                    style={{
                      width: Math.min(100, Math.max(0, level)) + "%",
                      background: level <= 15 ? "#d04c40" : undefined,
                    }}
                  />
                </span>
                {key === "Device" ? "" : key + " "}
                <b>{level}%</b>
                {charging && <Zap aria-label="Charging" fill="currentColor" />}
              </span>
            ))}
          </div>
        )}
        {d.paired && (
          <button
            title={fav ? "Remove favourite" : "Add favourite"}
            className="flat"
            onClick={() => toggle("favourites")}
          >
            <Star
              fill={fav ? "#e7af31" : "none"}
              color={fav ? "#bd8d21" : undefined}
            />
          </button>
        )}
        {d.connected && action === "Audio" && (
          <button onClick={() => go(1)}>
            <AudioLines />
            Audio
          </button>
        )}
        <button
          className="connection"
          disabled={!power || !!busy}
          onClick={() => command(op, d.id)}
        >
          {busy
            ? "Working…"
            : d.connected
              ? "Disconnect"
              : d.paired
                ? "Connect"
                : "Pair"}
        </button>
        <button
          className="flat"
          aria-label={"Details for " + d.name}
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          {open ? <ChevronUp /> : <ChevronDown />}
        </button>
      </div>
      {d.modes && (open || action === "Modes") && <Modes d={d} />}
      {open && (
        <div className="details">
          <Row name="Device name" info={d.address}>
            <input
              aria-label="Device name"
              maxLength={80}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
            <button
              disabled={!name.trim() || name === d.name}
              onClick={() => command("rename", d.id, name)}
            >
              Rename
            </button>
          </Row>
          {fav && (
            <Row name="Favourite order">
              <button
                aria-label="Move up"
                disabled={s.favourites[0] === d.id}
                onClick={() => move(-1)}
              >
                <ArrowUp />
              </button>
              <button
                aria-label="Move down"
                disabled={s.favourites.at(-1) === d.id}
                onClick={() => move(1)}
              >
                <ArrowDown />
              </button>
            </Row>
          )}
          {d.paired && (
            <>
              <Row name="Trusted">
                <Toggle
                  label="Trusted"
                  on={d.trusted}
                  change={(v) => command("trust", d.id, v)}
                />
              </Row>
              <Row
                name="Reconnect automatically"
                info="Manual disconnect disables this."
              >
                <Toggle
                  label="Reconnect"
                  disabled={!d.trusted}
                  on={s.watch.includes(d.id)}
                  change={() => toggle("watch")}
                />
              </Row>
            </>
          )}
          {d.audio && (
            <>
              <Row name="Quick action">
                <select
                  aria-label="Quick action"
                  value={action}
                  onChange={(e) =>
                    set("quick", { ...s.quick, [d.id]: e.target.value })
                  }
                >
                  {[
                    "Connection",
                    "Audio",
                    ...(d.modes || action === "Modes" ? ["Modes"] : []),
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Row>
              <Row name="Use for audio when connected">
                {channel && !channel.active && (
                  <button onClick={() => command("route", channel.id)}>
                    Switch now
                  </button>
                )}
                <Toggle
                  label="Preferred output"
                  on={s.output.includes(d.id)}
                  change={() => toggle("output")}
                />
              </Row>
              {d.modes && (
                <Row
                  name="Mode on connection"
                  info="The earbuds may play a tone."
                >
                  <select
                    aria-label="Mode on connection"
                    value={s.preferred[d.id] || ""}
                    onChange={(e) =>
                      set("preferred", {
                        ...s.preferred,
                        [d.id]: e.target.value,
                      })
                    }
                  >
                    <option value="">Keep current</option>
                    {d.modes.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Row>
              )}
              {d.latency !== undefined && (
                <Row name="Low latency">
                  <Toggle
                    label="Low latency"
                    on={d.latency}
                    change={(v) => command("latency", d.id, v)}
                  />
                </Row>
              )}
              <Profiles device={d} />
            </>
          )}
          {d.paired && (
            <Row name="Remove pairing">
              <button
                className="danger"
                onClick={() => {
                  if (confirm("Forget " + d.name + "?"))
                    command("forget", d.id);
                }}
              >
                Forget device
              </button>
            </Row>
          )}
        </div>
      )}
    </div>
  );
}
export function BluetoothView() {
  const { state, adapter, classic } = useOndaStore();
  const { adapters, devices, settings: s, bluetoothError, mixer } = state!;
  const a =
    adapters.find((x) => x.id === adapter) ||
    adapters.find((x) => x.power) ||
    adapters[0];
  const [query, search] = useState("");
  const [filter, choose] = useState("All devices");
  const items = devices.filter(
    (d) =>
      d.adapter === a?.id &&
      (d.name + " " + d.address).toLowerCase().includes(query.toLowerCase()) &&
      (filter === "All devices" ||
        (filter === "Audio devices" ? d.audio : !d.audio)),
  );
  const fav = (d: Device) => s.favourites.includes(d.id);
  const active = mixer.find((x) => x.kind === "sink" && x.active);
  const groups = [
    items.filter((d) => d.connected),
    items.filter((d) => !d.connected && fav(d)),
    items.filter((d) => !d.connected && !fav(d) && d.paired),
    items.filter((d) => !d.connected && !d.paired && !fav(d) && a?.power),
  ];
  const sort = (d: Device) => (fav(d) ? s.favourites.indexOf(d.id) : 9999);
  return (
    <>
      <div className="title">
        <h2>Bluetooth</h2>
        {a && (
          <Toggle
            label="Bluetooth power"
            on={a.power}
            change={(v) => {
              useOndaStore.setState({ adapter: a.id });
              command("power", a.id, v);
            }}
          />
        )}
        <div className="right">
          {adapters.length > 1 && (
            <select
              aria-label="Adapter"
              value={a.id}
              onChange={(e) =>
                useOndaStore.setState({ adapter: e.target.value })
              }
            >
              {adapters.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          )}
          {a?.power && (
            <>
              <select
                aria-label="Scan mode"
                title="Try Classic if a headset fails to pair."
                value={classic ? "bredr" : "auto"}
                disabled={a.scanning}
                onChange={(e) =>
                  useOndaStore.setState({ classic: e.target.value === "bredr" })
                }
              >
                <option value="auto">Automatic</option>
                <option value="bredr">Classic only</option>
              </select>
              <button
                className="primary scan"
                onClick={() =>
                  command(
                    "scan",
                    a.id,
                    a.scanning ? "stop" : classic ? "bredr" : "auto",
                  )
                }
              >
                <Radar />
                {a.scanning ? "Stop scan" : "Scan devices"}
              </button>
            </>
          )}
        </div>
      </div>
      {!a || !a.power ? (
        <div className="empty">
          <Bluetooth size={42} />
          <h3>{a ? "Bluetooth is off" : "No Bluetooth adapter"}</h3>
          <p>
            {a
              ? "Turn Bluetooth on to find nearby devices."
              : bluetoothError
                ? "Check the BlueZ service and your Bluetooth permissions."
                : "Connect an adapter or turn off airplane mode."}
          </p>
          <button onClick={() => (a ? command("power", a.id, true) : go(4))}>
            {a ? "Turn on Bluetooth" : "Open diagnostics"}
          </button>
        </div>
      ) : (
        <>
          <div className="search">
            <label>
              <Search />
              <input
                type="search"
                placeholder="Search by name or address"
                aria-label="Search devices"
                aria-keyshortcuts="Control+f"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <select
              aria-label="Filter"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              <option>All devices</option>
              <option>Audio devices</option>
              <option>Other devices</option>
            </select>
          </div>
          {groups.map((group, i) =>
            group.length || i === 3 ? (
              <section key={i}>
                <h3>
                  {
                    [
                      "Connected",
                      "Favourites",
                      "Paired devices",
                      "Available devices",
                    ][i]
                  }{" "}
                  <small>{group.length}</small>
                  {i === 3 && a.scanning && (
                    <small className="right">Scanning…</small>
                  )}
                </h3>
                <div className="group">
                  {group.length ? (
                    group
                      .sort(
                        (x, y) =>
                          sort(x) - sort(y) || x.name.localeCompare(y.name),
                      )
                      .map((d) => (
                        <DeviceCard d={d} power={a.power} key={d.id} />
                      ))
                  ) : (
                    <div className="blank">
                      {a.scanning
                        ? "Searching nearby…"
                        : query || filter !== "All devices"
                          ? "No matching devices"
                          : "Put your device in pairing mode, then select Scan devices."}
                    </div>
                  )}
                </div>
              </section>
            ) : null,
          )}
          {active && (
            <button title={active.name} className="link" onClick={() => go(1)}>
              <AudioWaveform />
              <span>Audio output · {active.name}</span>
            </button>
          )}
        </>
      )}
    </>
  );
}
