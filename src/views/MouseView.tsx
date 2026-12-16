import { WheelPreview } from "./RadialOverlay";
import { useState } from "react";
import { Group, Row, Toggle } from "../components/InsetGroup";
import { command, useOndaStore, set } from "../store/useOndaStore";
export function MouseView() {
  const { settings: s, mouse, mice, actions } = useOndaStore((x) => x.state)!;
  const [key, select] = useState("Middle");
  const device = mice[s.mouse];
  const [preview, showPreview] = useState(false);
  const paths: Record<string, string> = {
    Left: "M80 8Q20 7 20 98H80Z",
    Right: "M80 8Q140 7 140 98H80Z",
    Back: "M11 118H20V152H11Z",
    Forward: "M11 72H20V108H11Z",
    Middle: "M70 40Q80 30 90 40V80Q80 90 70 80Z",
  };
  const options = (items: string[]) =>
    items.map((x) => <option key={x}>{x}</option>);
  return (
    <>
      <h2>Mouse</h2>
      <Group>
        <Row
          name="Pointer"
          info={
            mouse.active
              ? "Remapping active"
              : device
                ? "System controls"
                : "Choose a physical USB or Bluetooth mouse."
          }
        >
          <select
            aria-label="Pointer"
            value={s.mouse}
            onChange={(e) => set("mouse", e.target.value)}
          >
            <option value="">Select mouse…</option>
            {Object.entries(mice).map(([id, d]) => (
              <option key={id} value={id}>
                {d.name}
              </option>
            ))}
          </select>
          <Toggle
            label="Remap mouse"
            disabled={!device && !s.enabled}
            on={s.enabled}
            change={(v) => set("enabled", v)}
          />
        </Row>
      </Group>
      {!Object.keys(mice).length && (
        <p>
          No accessible mouse. Connect a mouse or check input permissions. You
          can edit and preview the wheel now.
        </p>
      )}
      {mouse.error && (
        <div className="alert">
          {mouse.error}
          <button onClick={() => command("retry", "mouse")}>Retry</button>
        </div>
      )}
      <div className="mouse">
        <svg viewBox="0 0 160 218" width="160">
          <rect
            x="20"
            y="8"
            width="120"
            height="202"
            rx="60"
            fill="#fafafa"
            stroke="#ccd1dc"
          />
          {Object.entries(paths).map(([k, d]) => (
            <path
              key={k}
              d={d}
              onClick={() => {
                select(k);
                document
                  .querySelector<HTMLSelectElement>(
                    'select[aria-label="' + k + '"]',
                  )
                  ?.focus();
              }}
              fill={
                k === key ? "#3178f8" : k === "Middle" ? "#9ba3b3" : "#edf0f7"
              }
              stroke="#c6ccda"
            >
              <title>{k}</title>
            </path>
          ))}
        </svg>
        <div>
          {Object.entries(s.bindings).map(([k, v]) => (
            <Row
              name={
                <button
                  className={key === k ? "primary" : ""}
                  onClick={() => select(k)}
                >
                  {k}
                </button>
              }
              key={k}
            >
              <select
                aria-label={k}
                disabled={
                  k === "Left" || (!!device && !device.buttons.includes(k))
                }
                value={v}
                onFocus={() => select(k)}
                onChange={(e) =>
                  set("bindings", { ...s.bindings, [k]: e.target.value })
                }
              >
                {options(["Default", "Wheel", "None", ...actions])}
              </select>
            </Row>
          ))}
        </div>
      </div>
      <div className="between">
        <h3>Gesture wheel</h3>
        <button onClick={() => showPreview(true)}>Preview wheel</button>
      </div>
      {preview && (
        <WheelPreview items={s.wheel} close={() => showPreview(false)} />
      )}
      <Group>
        <div className="slots">
          {s.wheel.map((a, i) => (
            <label key={i}>
              {["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"][i]}
              <select
                aria-label={
                  [
                    "North",
                    "Northeast",
                    "East",
                    "Southeast",
                    "South",
                    "Southwest",
                    "West",
                    "Northwest",
                  ][i]
                }
                value={a}
                onChange={(e) =>
                  set(
                    "wheel",
                    s.wheel.map((v, j) => (i === j ? e.target.value : v)),
                  )
                }
              >
                {options([...actions, "None"])}
              </select>
            </label>
          ))}
        </div>
      </Group>
      <p>
        Hold a wheel button for 360 ms, move towards an action, then release.
        Release in the centre to cancel. A quick tap keeps the original click.
      </p>
    </>
  );
}
