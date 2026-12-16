import { useEffect, useRef, useState } from "react";
import {
  Bluetooth,
  Volume2,
  Menu,
  Activity,
  Settings,
  Workflow,
  Power,
  Mic,
  HelpCircle,
  X,
  ArrowLeft,
  Check,
  ShieldCheck,
} from "lucide-react";
import { go, useOndaStore, command, Data, set } from "./store/useOndaStore";
import { BluetoothView } from "./views/BluetoothView";
import { AudioGuardView } from "./views/AudioGuardView";
import { Tools, Automations } from "./views/Tools";

function Pairing({ p }: { p: NonNullable<Data["pairing"]> }) {
  const [code, change] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    window.onda.window("show");
    ref.current?.showModal();
  }, []);
  const send = (x: string | boolean) => command("answer", p.token, x);
  const entry = p.kind === "pin" || p.kind === "passkey";
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        send(false);
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(entry ? code : true);
        }}
      >
        <ShieldCheck size={32} />
        <h2>
          {p.kind === "service"
            ? "Allow Bluetooth service?"
            : "Bluetooth pairing"}
        </h2>
        <strong>{p.name}</strong>
        <p>{p.address}</p>
        <p>
          {
            {
              pin: "Enter the PIN for this device.",
              passkey: "Enter the numeric passkey.",
              confirm: "Do both devices show this code?",
              approve: "Allow this device to pair?",
              display: "Enter this code on the other device.",
              service: "Only allow this service if you recognise the device.",
            }[p.kind]
          }
        </p>
        {p.code && <code>{p.code}</code>}
        {entry && (
          <input
            aria-label="Pairing code"
            required
            autoFocus
            maxLength={p.kind === "pin" ? 16 : 6}
            pattern={p.kind === "pin" ? "[ -~]{1,16}" : "[0-9]{1,6}"}
            value={code}
            onChange={(e) => change(e.target.value)}
          />
        )}
        <footer>
          {p.kind !== "display" && (
            <button type="button" onClick={() => send(false)}>
              Deny
            </button>
          )}
          <button className="primary" type="submit">
            {p.kind === "display" ? "Done" : "Approve"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
export default function App() {
  const { tab, state: s, error, busy } = useOndaStore();
  const [open, menu] = useState(false);
  const [available, version] = useState("");
  useEffect(() => {
    window.onda
      .check()
      .then((v) => {
        if (v.startsWith("Update available")) version(v);
      })
      .catch(() => version(""));
  }, []);
  const options = useRef<HTMLDivElement>(null);
  const outputs = JSON.stringify(
    s?.mixer
      .filter((x) => x.kind === "sink")
      .map(({ name, id, active }) => ({ name, id, active })) || [],
  );
  const battery =
    s?.devices
      .filter((x) => x.connected && x.audio)
      .map((d) =>
        [
          d.name,
          ...Object.entries(d.cells).map(([k, c]) => k + " " + c[0] + "%"),
        ].join(" · "),
      )
      .join(" / ") || "";
  const guard = !!s?.settings.guard;
  useEffect(() => {
    window.onda.tray(JSON.parse(outputs), battery, guard);
  }, [outputs, battery, guard]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!options.current?.contains(e.target as Node)) menu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const previous = useRef(0);
  if (tab < 2) previous.current = tab;
  useEffect(() => {
    const navigate = (e: KeyboardEvent) => {
      if (
        !e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        document.querySelector("dialog[open]")
      )
        return;
      if (!["1", "2", "f"].includes(e.key)) return;
      e.preventDefault();
      menu(false);
      go(e.key === "2" ? 1 : 0);
      if (e.key === "f")
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLInputElement>('input[type="search"]')
            ?.select(),
        );
    };
    document.addEventListener("keydown", navigate);
    return () => document.removeEventListener("keydown", navigate);
  }, []);
  const View = [
    BluetoothView,
    AudioGuardView,
    Automations,
    Tools,
    Tools,
    Tools,
  ][tab];
  return (
    <div
      className={s?.settings.compact ? "shell compact" : "shell"}
      onKeyDown={(e) => {
        if (e.key === "Escape") menu(false);
      }}
    >
      <header>
        {tab > 1 && (
          <button
            aria-label="Back"
            className="flat"
            onClick={() => go(previous.current)}
          >
            <ArrowLeft />
          </button>
        )}
        <nav aria-label="Main">
          {[Bluetooth, Volume2].map((Icon, i) => (
            <button
              key={i}
              aria-current={tab === i ? "page" : undefined}
              aria-keyshortcuts={i ? "Control+2" : "Control+1"}
              className={"nav " + (tab === i ? "active" : "")}
              onClick={() => {
                menu(false);
                go(i);
              }}
            >
              <Icon />
              {i ? "Audio" : "Bluetooth"}
            </button>
          ))}
        </nav>
        <div className="options" ref={options}>
          {busy > 0 && <span className="spin" />}
          {guard && (
            <button
              title={s?.audio.error || "Audio Guard · Pre-beta"}
              onClick={() => go(1)}
            >
              <Mic />
              {s?.audio.error ? "Error" : s?.audio.talking ? "Speech" : "Guard"}
            </button>
          )}
          <button
            className="flat"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => menu(!open)}
          >
            <Menu />
          </button>
          {open && (
            <div className="menu">
              {available && (
                <button onClick={() => window.onda.window("release")}>
                  {available}
                </button>
              )}
              {[Workflow, Settings, Activity, HelpCircle].map((Icon, i) => (
                <button
                  key={i}
                  onClick={() => {
                    go(i + 2);
                    menu(false);
                  }}
                >
                  <Icon />
                  {
                    [
                      "Automations",
                      "Preferences",
                      "Diagnostics",
                      "Getting started",
                    ][i]
                  }
                </button>
              ))}
              {s && (
                <button
                  onClick={() => {
                    set("compact", !s.settings.compact);
                    menu(false);
                  }}
                >
                  <Check opacity={s.settings.compact ? 1 : 0} />
                  Compact view
                </button>
              )}
              <button onClick={() => window.onda.window("quit")}>
                <Power />
                Quit Onda
              </button>
            </div>
          )}
        </div>
      </header>
      <main key={tab}>
        <article>
          {!s ? (
            <div className="empty">
              <h2>Connecting to Onda…</h2>
              <p>
                Check the background service if this takes more than a few
                seconds.
              </p>
              <button onClick={() => window.onda.window("restart")}>
                Restart service
              </button>
            </div>
          ) : (
            <>
              {s.settings.welcome && tab === 0 && (
                <div className="hint">
                  <span>New to Onda?</span>
                  <button onClick={() => go(5)}>
                    Set up Bluetooth and audio
                  </button>
                  <button
                    aria-label="Dismiss"
                    onClick={() => set("welcome", false)}
                  >
                    <X />
                  </button>
                </div>
              )}
              {s.notice && <p className="alert">{s.notice}</p>}
              {s.audio.talking && (
                <div className="hint">
                  <Mic />
                  Speech detected ·{" "}
                  {s.audio.media ? "Playback paused" : "Volume reduced"}
                  {s.audio.paused ? " · Transparency" : ""}
                </div>
              )}
              <View />
            </>
          )}
        </article>
      </main>
      {error && (
        <button
          className="toast"
          onClick={() => useOndaStore.setState({ error: "" })}
        >
          {error}
          <X />
        </button>
      )}
      {s?.pairing && <Pairing key={s.pairing.token} p={s.pairing} />}
    </div>
  );
}
