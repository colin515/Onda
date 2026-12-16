import { useState } from "react";
import { Bluetooth, Headphones, Radio } from "lucide-react";
import { Device, useOndaStore, command } from "../store/useOndaStore";
import { Group, Row, Toggle } from "../components/InsetGroup";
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
function Card({ d }: { d: Device }) {
  const [more, expand] = useState(false),
    Icon = d.audio ? Headphones : Bluetooth;
  return (
    <div className="card">
      <Row
        name={
          <button
            className="device"
            aria-expanded={more}
            onClick={() => expand(!more)}
          >
            <Icon size={20} />
            <span>
              {d.name}
              <p>
                {d.connected ? "Connected" : d.paired ? "Paired" : d.address} ·{" "}
                {more ? "Hide details" : "Details"}
              </p>
            </span>
          </button>
        }
      >
        <button
          className={d.connected ? "" : "primary"}
          onClick={() =>
            command(
              d.connected ? "disconnect" : d.paired ? "connect" : "pair",
              d.id,
            )
          }
        >
          {d.connected ? "Disconnect" : d.paired ? "Connect" : "Pair"}
        </button>
      </Row>
      {more && (
        <>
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
        </>
      )}
    </div>
  );
}
export function BluetoothView() {
  const { adapters, devices, bluetoothError } = useOndaStore((s) => s.state)!;
  const [classic, toggle] = useState(false);
  return (
    <>
      <h2>Bluetooth</h2>
      {!adapters.length && (
        <div className="empty">
          <Bluetooth size={40} />
          <h3>No Bluetooth adapter</h3>
          <p>
            {bluetoothError
              ? "Onda can’t reach the Bluetooth service. Check that BlueZ is running and your account has access."
              : "Connect an adapter and check the Bluetooth service."}
          </p>
          {bluetoothError && (
            <details>
              <summary>Technical details</summary>
              <code>{bluetoothError}</code>
            </details>
          )}
        </div>
      )}
      {adapters.map((a) => (
        <Group key={a.id}>
          <Row
            name={a.name}
            info={a.power ? "Bluetooth is on" : "Bluetooth is off"}
          >
            <Toggle
              label="Bluetooth power"
              on={a.power}
              change={(v) => command("power", a.id, v)}
            />
          </Row>
          {a.power && (
            <Row
              name="Find devices"
              info="Try Classic for headsets that appear twice or fail to pair."
            >
              <label>
                <input
                  type="checkbox"
                  checked={classic}
                  onChange={(e) => toggle(e.target.checked)}
                />
                Classic
              </label>
              <button
                className="primary"
                onClick={() =>
                  command(
                    "scan",
                    a.id,
                    a.scanning ? "stop" : classic ? "bredr" : "auto",
                  )
                }
              >
                <Radio size={16} />
                {a.scanning ? "Stop scan" : "Scan"}
              </button>
            </Row>
          )}
        </Group>
      ))}
      {[true, false].map((p) => {
        const items = devices.filter((d) => d.paired === p);
        return items.length ? (
          <Group key={String(p)} title={p ? "My devices" : "Nearby devices"}>
            {items.map((d) => (
              <Card key={d.id} d={d} />
            ))}
          </Group>
        ) : null;
      })}
    </>
  );
}
