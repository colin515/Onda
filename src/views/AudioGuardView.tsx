import { useEffect, useState } from "react";
import { set, command, useOndaStore } from "../store/useOndaStore";
import { Group, Row, Toggle } from "../components/InsetGroup";
const bands = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
function SliderPanel({ zone = false }: { zone?: boolean }) {
  const { settings, audio } = useOndaStore((s) => s.state)!;
  const key = zone ? "zone" : "gains";
  const initial = settings[key];
  const [values, change] = useState(initial);
  const signature = initial.join();
  useEffect(() => change(initial), [signature]);
  const busy = useOndaStore((s) => s.busy);
  const error = useOndaStore((s) => s.error);
  useEffect(() => {
    if (error && !busy) change(initial);
  }, [error, busy]);
  const commit = () => {
    if (values.join() !== signature) set(key, values);
  };
  const pct = (n: number) => Math.max(0, 100 + 1.25 * n) + "%";
  const slider = (i: number) => (
    <input
      type="range"
      aria-label={zone ? (i ? "Upper limit" : "Lower limit") : bands[i] + " Hz"}
      min={zone ? -80 : -12}
      max={zone ? 0 : 12}
      value={values[i]}
      onChange={(e) => {
        let n = Number(e.target.value);
        if (zone)
          n = i ? Math.max(n, values[0] + 3) : Math.min(n, values[1] - 3);
        change(values.map((v, j) => (j === i ? n : v)));
      }}
      onPointerUp={commit}
      onPointerCancel={() => change(initial)}
      onKeyUp={commit}
      onBlur={() => {
        if (values.join() !== signature) change(initial);
      }}
    />
  );
  return zone ? (
    <div className="zone">
      <div className="between">
        <strong>Room Voice Zone</strong>
        <span>{values.join(" to ")} dBFS</span>
      </div>
      <div className="track">
        <div style={{ left: pct(values[0]), right: -1.25 * values[1] + "%" }} />
        <b style={{ left: pct(audio.db) }} />
        {slider(0)}
        {slider(1)}
      </div>
      <div className="between">
        <p>−80 dBFS</p>
        <b>{settings.guard ? audio.db + " dBFS" : "Microphone off"}</b>
        <p>0 dBFS</p>
      </div>
    </div>
  ) : (
    <div className="eq">
      {bands.map((b, i) => (
        <label key={b}>
          <span>
            {values[i] > 0 ? "+" : ""}
            {values[i]}
          </span>
          {slider(i)}
          {b}
        </label>
      ))}
    </div>
  );
}
export function AudioGuardView() {
  const { settings: s, audio: a } = useOndaStore((x) => x.state)!;
  return (
    <>
      <h2>Audio & Guard</h2>
      <Group>
        <Row name="Bass boost" info="Lift frequencies below 250 Hz.">
          <Toggle
            label="Bass boost"
            on={s.bass}
            change={(v) => set("bass", v)}
          />
        </Row>
        <Row
          name="10-band equalizer"
          info="Adjust the output by up to 12 dB per band."
        >
          <button onClick={() => set("gains", Array(10).fill(0))}>Reset</button>
          <Toggle label="Equalizer" on={s.eq} change={(v) => set("eq", v)} />
        </Row>
        <SliderPanel />
      </Group>
      <Group title="Conversation detection">
        <Row
          name="Audio Guard"
          info="Use the microphone locally to lower volume and switch supported headphones to transparency during speech."
        >
          <Toggle
            label="Audio Guard"
            on={s.guard}
            change={(v) => set("guard", v)}
          />
        </Row>
        <SliderPanel zone />
      </Group>
      <p>
        Only speech inside the selected level range triggers a response. Volume
        returns after two seconds of quiet.
      </p>
      {a.warning && <p className="alert">{a.warning}</p>}
      {a.error && (
        <div className="alert">
          {a.error} <button onClick={() => command("retry")}>Retry</button>
        </div>
      )}
    </>
  );
}
