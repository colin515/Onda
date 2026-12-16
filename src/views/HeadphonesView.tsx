import { lazy, Suspense, useState } from "react";
import { ChevronLeft, ChevronRight, Bluetooth, Rotate3d } from "lucide-react";
import {
  useOndaStore,
  go,
  set,
  command,
  isHeadset,
  Model,
} from "../store/useOndaStore";
import { BatteryRing } from "../components/BatteryRing";
import { Group, Row, Toggle } from "../components/InsetGroup";
import { SegmentedPill } from "../components/SegmentedPill";
import { Profiles } from "./BluetoothView";
const StudioStage = lazy(() => import("../components/studio/StudioStage"));
const names = {
  generic: "Studio Headphones",
  nothing: "Nothing Ear (a)",
  airpods: "AirPods Pro 3",
  jabra: "Jabra Evolve 65",
};
export function HeadphonesView() {
  const state = useOndaStore((s) => s.state),
    devices = state?.devices.filter((d) => isHeadset(d) && d.connected) || [];
  const [preview, choose] = useState(0);
  const selected = useOndaStore((s) => s.selected);
  const device =
    devices.find((d) => d.id === selected) ||
    devices.find((d) => d.id === state?.settings.headset) ||
    devices[0];
  const models = Object.keys(names) as Model[],
    model = device?.model || models[preview];
  const parts =
    ["nothing", "airpods"].includes(model) && !device?.cells.Device
      ? ["Left", "Right", "Case"]
      : ["Device"];
  const watch = state?.settings.watch || [];
  return (
    <>
      {devices.length > 1 && (
        <div className="between device-choice">
          <strong>Connected headphones</strong>
          <select
            aria-label="Connected headphones"
            value={device.id}
            onChange={(e) =>
              useOndaStore.setState({ selected: e.target.value })
            }
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="hero">
        <div className="heroTitle">
          <div className="eyebrow">
            {device ? (
              <>
                <b className="dot green" />
                Connected
              </>
            ) : (
              "Studio preview"
            )}
          </div>
          <h1>{device?.name || names[model]}</h1>
        </div>
        <Suspense fallback={<div className="stage" />}>
          <StudioStage
            model={model}
            anc={
              !!device?.mode && !["Transparency", "Off"].includes(device.mode)
            }
          />
        </Suspense>
        {!device && (
          <>
            {[ChevronLeft, ChevronRight].map((Icon, i) => (
              <button
                key={i}
                aria-label={i ? "Next model" : "Previous model"}
                className={"round " + (i ? "right" : "left")}
                onClick={() => choose((preview + (i ? 1 : 3)) % 4)}
              >
                <Icon size={18} />
              </button>
            ))}
            <div className="dots">
              {models.map((m, i) => (
                <button
                  key={m}
                  title={names[m]}
                  className={preview === i ? "selected" : ""}
                  onClick={() => choose(i)}
                />
              ))}
            </div>
          </>
        )}
        <div className="stillLabel">Static preview · WebGL unavailable</div>
        <div className="drag">
          <Rotate3d size={15} />
          Drag to rotate{model === "jabra" ? " · Click boom to pivot" : ""}
        </div>
      </div>
      {!device ? (
        <Group>
          <Row
            name="Connect your headphones"
            info="Pair a Bluetooth audio device to see battery levels and controls."
          >
            <button className="primary" onClick={() => go(0)}>
              <Bluetooth size={16} />
              Open Bluetooth
            </button>
          </Row>
        </Group>
      ) : (
        <>
          <div className="cells">
            {parts.map((label) => (
              <BatteryRing
                key={label}
                label={label}
                cell={device.cells[label]}
              />
            ))}
          </div>
          <Group title="Device settings">
            <Row
              name="Audio Guard headset"
              info="Select a headset for transparency during conversations."
            >
              <select
                aria-label="Guard headset"
                value={state?.settings.headset || ""}
                onChange={(e) => set("headset", e.target.value)}
              >
                <option value="">Volume only</option>
                {devices
                  .filter((d) => d.modes)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </Row>
            {device.modes && (
              <Row
                name="Noise control"
                info={
                  device.problem ||
                  (!device.mode ? "Waiting for headset…" : undefined)
                }
              >
                <SegmentedPill
                  items={device.modes}
                  value={device.mode}
                  select={(v) => command("mode", device.id, v)}
                />
              </Row>
            )}
            {device.latency !== undefined && (
              <Row name="Low latency">
                <Toggle
                  label="Low latency"
                  on={device.latency}
                  change={(v) => command("latency", device.id, v)}
                />
              </Row>
            )}
            <Profiles device={device} />
            <Row
              name="Reconnect automatically"
              info={
                device.trusted
                  ? "Disconnecting manually turns this off."
                  : "Trust this device in Bluetooth first."
              }
            >
              <Toggle
                label="Reconnect automatically"
                disabled={!device.trusted}
                on={watch.includes(device.id)}
                change={(v) =>
                  set(
                    "watch",
                    v
                      ? [...watch, device.id]
                      : watch.filter((a) => a !== device.id),
                  )
                }
              />
            </Row>
          </Group>
        </>
      )}
    </>
  );
}
