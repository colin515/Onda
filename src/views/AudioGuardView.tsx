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
import { Channel } from "../store/useOndaStore";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";
function Volume({ channel: c }: { channel: Channel }) {
  const [v, update] = useState<number>();
  const Icon =
    c.kind === "source" ? (c.mute ? MicOff : Mic) : c.mute ? VolumeX : Volume2;
  const commit = () => {
    if (v !== undefined) {
      command("volume", c.id, v);
      update(undefined);
    }
  };
  return (
    <Row name={c.kind === "sink-input" ? c.name : "Volume"}>
      <button
        aria-label={c.mute ? "Unmute" : "Mute"}
        onClick={() => command("mute", c.id, !c.mute)}
      >
        <Icon />
      </button>
      <input
        aria-label={c.name + " volume"}
        type="range"
        min="0"
        max="100"
        value={v ?? c.volume}
        onChange={(e) => update(+e.target.value)}
        onKeyUp={commit}
        onPointerUp={commit}
        onBlur={commit}
      />
      <span>{v ?? c.volume}%</span>
    </Row>
  );
}
export function AudioGuardView() {
  const {
    settings: s,
    audio: a,
    devices,
    mixer,
    audioError,
    meter,
  } = useOndaStore((x) => x.state!);
  const apps = mixer.filter((x) => x.kind === "sink-input");
  useEffect(() => () => command("testMic", "", false), []);
  return (
    <>
      <h2>Audio</h2>
      {audioError && (
        <p className="alert">Audio service unavailable · {audioError}</p>
      )}
      {["sink", "source"].map((k) => {
        const list = mixer.filter((x) => x.kind === k),
          active = list.find((x) => x.active);
        const title = k === "sink" ? "Output" : "Microphone";
        return (
          <Group key={k}>
            <Row name={title}>
              <select
                aria-label={title}
                disabled={!list.length}
                value={active?.id || ""}
                onChange={(e) => command("route", e.target.value)}
              >
                <option value="" disabled>
                  {list.length ? "Select device" : "No device available"}
                </option>
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              {k === "source" && (
                <button
                  disabled={!list.length}
                  onClick={() => command("testMic", "", meter === null)}
                >
                  {meter === null ? "Test microphone" : "Stop test"}
                </button>
              )}
            </Row>
            {active && <Volume key={active.id} channel={active} />}
            {k === "source" && meter !== null && (
              <Row name="Input level">
                <meter min="-90" max="0" value={meter} />
                {meter} dBFS
              </Row>
            )}
          </Group>
        );
      })}
      {apps.length > 0 && (
        <Group title="Applications">
          {apps.map((x) => (
            <Volume key={x.id} channel={x} />
          ))}
        </Group>
      )}
      <Group>
        <Row
          name={
            <strong>
              Audio Guard <em>Pre-beta</em>
            </strong>
          }
          info="Uses your microphone locally. Nearby voices can trigger it, and it may miss speech directed at you."
        >
          <Toggle
            label="Audio Guard"
            on={s.guard}
            change={(v) => set("guard", v)}
          />
        </Row>
        <details>
          <summary>Conversation settings</summary>
          <Row name="When speech starts">
            <select
              aria-label="Speech response"
              value={s.response}
              onChange={(e) => set("response", e.target.value)}
            >
              <option value="pause">
                Pause media · lower volume if unavailable
              </option>
              <option value="lower">Lower volume</option>
            </select>
          </Row>
          <Row
            name="Switch to transparency"
            info="May play the earbuds’ tone. Manual modes lock while Guard is on."
          >
            <select
              aria-label="Headset"
              disabled={s.guard}
              value={s.headset}
              onChange={(e) => set("headset", e.target.value)}
            >
              <option value="">Keep listening mode</option>
              {s.headset &&
                !devices.some((d) => d.id === s.headset && d.modes) && (
                  <option value={s.headset}>
                    Saved headset · disconnected
                  </option>
                )}
              {devices
                .filter((d) => d.modes?.includes("Transparency"))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          </Row>
          <Row name="Speech before triggering">
            <input
              type="range"
              aria-label="Sensitivity"
              min="3"
              max="20"
              value={s.frames}
              onChange={(e) => set("frames", +e.target.value)}
            />
            {(s.frames + (s.learning ? s.adjustment : 0)) * 32} ms
          </Row>
          <Row name="Resume after silence">
            <input
              aria-label="Delay"
              type="range"
              min="1"
              max="12"
              value={s.hold}
              onChange={(e) => set("hold", +e.target.value)}
            />
            {s.hold} s
          </Row>
          <Row
            name="Learn from early resumes"
            info="If you restart playback within four seconds, require slightly longer speech next time. No recordings."
          >
            <button
              disabled={!s.adjustment}
              onClick={() => set("adjustment", 0)}
            >
              Reset
            </button>
            <Toggle
              label="Learn from early resumes"
              on={s.learning}
              change={(v) => set("learning", v)}
            />
          </Row>
          <SliderPanel zone />
        </details>
      </Group>
      {a.warning && <p className="alert">{a.warning}</p>}
      {a.error && (
        <div className="alert">
          {a.error} <button onClick={() => command("retry")}>Retry</button>
        </div>
      )}
      <Group>
        <Row name="Bass boost" info="Lift frequencies below 250 Hz.">
          <Toggle
            label="Bass boost"
            on={s.bass}
            change={(v) => set("bass", v)}
          />
        </Row>
        <Row name="10-band equalizer">
          <button onClick={() => set("gains", Array(10).fill(0))}>Reset</button>
          <Toggle label="Equalizer" on={s.eq} change={(v) => set("eq", v)} />
        </Row>
        <SliderPanel />
      </Group>
    </>
  );
}
