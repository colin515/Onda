import { useState } from "react";
import {
  ArrowUpRight,
  Bluetooth,
  ChevronDown,
  Headphones,
  Keyboard,
  Laptop,
  Mouse,
  Radar,
  Smartphone,
  Speaker,
  Square,
  Unplug,
  BluetoothOff,
} from "lucide-react";
import {
  Device,
  useOndaStore,
  command,
  go,
  isHeadset,
} from "../store/useOndaStore";
import { Row, Toggle } from "../components/InsetGroup";
import { BatteryRing } from "../components/BatteryRing";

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

function openStudio(id?: string) {
  useOndaStore.setState({ selected: id });
  go(1);
}

function Card({ d, enabled }: { d: Device; enabled: boolean }) {
  const [more, expand] = useState(false);
  const Icon = d.icon?.includes("mouse")
    ? Mouse
    : d.icon?.includes("keyboard")
      ? Keyboard
      : d.icon?.includes("phone") && !d.audio
        ? Smartphone
        : d.icon?.includes("computer")
          ? Laptop
          : d.icon?.includes("speaker")
            ? Speaker
            : d.audio
              ? Headphones
              : Bluetooth;
  const action = d.connected ? "Disconnect" : d.paired ? "Connect" : "Pair";
  return (
    <div className="card">
      <div className="summary">
        <button
          className="device"
          title={d.name}
          aria-expanded={more}
          onClick={() => expand(!more)}
        >
          <span className="type">
            <Icon size={21} strokeWidth={1.6} />
          </span>
          <span className="identity">
            <strong>{d.name}</strong>
            <span>
              {d.connected ? "Connected" : d.paired ? "Paired" : d.address}
            </span>
          </span>
          <ChevronDown size={15} />
        </button>
        <button
          className={d.paired || d.connected ? "" : "pair"}
          disabled={!enabled}
          onClick={() => command(action.toLowerCase(), d.id)}
        >
          {action}
        </button>
      </div>
      {more && (
        <div className="details">
          {d.connected && isHeadset(d) && (
            <button onClick={() => openStudio(d.id)}>
              Headphone controls <ArrowUpRight size={15} />
            </button>
          )}
          <Row name="Trusted" info={d.address}>
            <Toggle
              on={d.trusted}
              label="Trusted"
              change={(v) => command("trust", d.id, v)}
            />
          </Row>
          <Profiles device={d} />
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

const waves = (
  <svg className="signal" viewBox="-250 -250 500 500" aria-hidden="true">
    {Array.from({ length: 16 }, (_, i) => (
      <circle
        key={i}
        r={66 + i * 12}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth={i % 4 === 0 ? 3 : 1.6}
        strokeDasharray=".1 8.3"
        opacity={(i % 4 === 0 ? 0.9 : 0.43) * (1 - i / 16)}
      />
    ))}
  </svg>
);

export function BluetoothView() {
  const { state, adapter, selected, classic } = useOndaStore();
  const toggle = (classic: boolean) => useOndaStore.setState({ classic });
  const adapters = state?.adapters || [];
  const a =
    adapters.find((x) => x.id === adapter) ||
    adapters.find((x) => x.power) ||
    adapters[0];
  const devices = (state?.devices || []).filter((d) => d.adapter === a?.id);
  const connected = devices.filter(
    (d) => a?.power && d.connected && isHeadset(d),
  );
  const d =
    connected.find((x) => x.id === selected) ||
    connected.find((x) => x.id === state?.settings.headset) ||
    connected[0];
  const headline = !state
    ? "Connecting to Onda"
    : !a
      ? "No Bluetooth adapter"
      : !a.power
        ? "Bluetooth is off"
        : a.scanning
          ? "Searching nearby…"
          : "Ready to pair";
  const hint = !state
    ? "Waiting for the background service."
    : !a
      ? state.bluetoothError
        ? "Check that BlueZ is running and your account has access."
        : "Connect a Bluetooth adapter to get started."
      : !a.power
        ? "Turn Bluetooth on to find and connect devices."
        : a.scanning
          ? "Keep your device in pairing mode. It will appear below."
          : "Put your device in pairing mode, then start a scan.";
  const power = a && (
    <Toggle
      label="Bluetooth power"
      on={a.power}
      change={(v) => {
        useOndaStore.setState({ adapter: a.id });
        command("power", a.id, v);
      }}
    />
  );
  return (
    <div className="portal">
      <div className="toolbar">
        <h2>Bluetooth</h2>
        {power}
        <div className="scan-controls">
          {adapters.length > 1 && (
            <select
              aria-label="Bluetooth adapter"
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
                title="Use Classic for headsets that appear twice or fail to pair."
                value={classic ? "bredr" : "auto"}
                disabled={a.scanning}
                onChange={(e) => toggle(e.target.value === "bredr")}
              >
                <option value="auto">All devices</option>
                <option value="bredr">Classic only</option>
              </select>
              <button
                className="scan"
                onClick={() =>
                  command(
                    "scan",
                    a.id,
                    a.scanning ? "stop" : classic ? "bredr" : "auto",
                  )
                }
              >
                {a.scanning ? (
                  <Square size={14} fill="currentColor" />
                ) : (
                  <Radar size={17} />
                )}
                {a.scanning ? "Stop scan" : "Scan devices"}
              </button>
            </>
          )}
        </div>
      </div>
      <div
        className={
          "feature" + (d ? " paired" : "") + (a?.scanning ? " searching" : "")
        }
      >
        <div className="art" aria-hidden="true">
          {waves}
          {d ? (
            <img src={"./studio/" + d.model + ".webp"} alt="" />
          ) : (
            <div className="radio">
              <Bluetooth size={56} strokeWidth={1.7} />
            </div>
          )}
        </div>
        <div className="feature-copy">
          <div className="eyebrow">
            <b className="dot" />
            {d
              ? "Connected"
              : a?.scanning
                ? "Scanning"
                : a?.power
                  ? "Discovery"
                  : "Status"}
          </div>
          <h1>{d?.name || headline}</h1>
          {d ? (
            <>
              <div className="levels">
                {Object.entries(d.cells).map(([label, cell]) => (
                  <BatteryRing label={label} cell={cell} key={label} />
                ))}
              </div>
              <div className="actions">
                <button className="primary" onClick={() => openStudio(d.id)}>
                  Device controls <ArrowUpRight size={17} />
                </button>
                <button
                  title="Disconnect"
                  onClick={() => command("disconnect", d.id)}
                >
                  <Unplug size={16} />
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p>{hint}</p>
              {state?.bluetoothError && (
                <details>
                  <summary>Technical details</summary>
                  <code>{state.bluetoothError}</code>
                </details>
              )}
              <div className="actions">
                {a && !a.power ? (
                  <button
                    className="primary"
                    onClick={() => command("power", a.id, true)}
                  >
                    Turn Bluetooth on
                  </button>
                ) : (
                  <button onClick={() => openStudio()}>
                    Headphone studio <ArrowUpRight size={16} />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="lists">
        {[true, false].map((p) => {
          const items = devices
            .filter((x) => (x.paired || x.connected) === p && (p || a?.power))
            .sort(
              (x, y) =>
                Number(y.connected) - Number(x.connected) ||
                x.name.localeCompare(y.name),
            );
          const Icon = p ? Bluetooth : a?.power ? Radar : BluetoothOff;
          return (
            <section key={String(p)}>
              <h3>
                {p ? "My devices" : "Nearby devices"}
                <span>{String(items.length).padStart(2, "0")}</span>
                {!p && a?.scanning && <em>Scanning…</em>}
              </h3>
              <div className="group">
                {items.length ? (
                  items.map((x) => (
                    <Card d={x} enabled={!!a?.power} key={x.id} />
                  ))
                ) : (
                  <div className="blank">
                    <Icon size={22} strokeWidth={1.5} />
                    {!a
                      ? p
                        ? "Paired devices will appear here"
                        : "Waiting for an adapter"
                      : !a.power
                        ? p
                          ? "No paired devices available"
                          : "Turn Bluetooth on to scan"
                        : p
                          ? "No paired devices yet"
                          : a.scanning
                            ? "Searching for devices…"
                            : "Scan to find nearby devices"}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {a && <div className="adapter">Adapter · {a.name}</div>}
    </div>
  );
}
