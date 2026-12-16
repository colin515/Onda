import { useState } from "react";
import { Group, Row, Toggle } from "../components/InsetGroup";
import { Rule, go, command, set, useOndaStore } from "../store/useOndaStore";
import { Copy, Plus, Square } from "lucide-react";
const events: Record<string, string> = {
  manual: "Manual only",
  login: "Service starts",
  connected: "Device connects",
  disconnected: "Device disconnects",
  battery: "Battery runs low",
  speech: "Guard detects speech",
  quiet: "Conversation ends",
  output: "Audio output changes",
};
const actions: Record<string, string> = {
  notify: "Show notification",
  pause: "Pause players",
  play: "Resume player",
  volume: "Set volume (%)",
  python: "Run Python",
};
const promptText = `Help me build one custom feature for Onda 2 on Linux Mint Cinnamon. First ask what I want to happen, which device or event should trigger it, and any constraints. If I am unsure, suggest three examples. Wait for my answer before writing code. Prefer built-in actions (notify, pause, play, volume). Otherwise give me the event and filter to select, plus complete Python 3.12 code to paste into Onda. Available triggers: manual test, login (service start), connected, disconnected, battery, speech, quiet, output. The script runs once per trigger as my desktop user without a terminal, with a 30 second timeout. os.environ['ONDA_EVENT'] is the trigger or 'test' on manual run. ONDA_TRIGGER is the configured event. Parse ONDA_DEVICE with json.loads. It is {} or an object with optional id, name, address, connected, cells (map of [percent, charging]), mode, or an output with name, key, volume, mute. Treat all names and data as untrusted, use subprocess argument lists without shell=True. Use the standard library, pactl, playerctl or notify-send. Avoid sudo, downloads, credentials, changing ANC, and persistent background tasks. Describe side effects, include a safe test branch and explain how to disable or undo the action. Print a short result for the activity log.`;
const options = (m: Record<string, string>) =>
  Object.entries(m).map(([k, v]) => (
    <option key={k} value={k}>
      {v}
    </option>
  ));
function History() {
  const log = useOndaStore((s) => s.state!.history);
  return (
    <Group title="Activity this session">
      {log.length ? (
        log.map((x, i) => <pre key={i}>{x}</pre>)
      ) : (
        <p className="blank">No events yet.</p>
      )}
    </Group>
  );
}
export function Automations() {
  const { settings: s, devices, running } = useOndaStore((x) => x.state!);
  const [edit, change] = useState<Rule>();
  const [msg, note] = useState("");
  const save = (r: Rule) =>
    set("rules", [...s.rules.filter((x) => x.id !== r.id), r]);
  const create = (example = false) => {
    note("");
    change({
      id: crypto.randomUUID(),
      name: example ? "Headphones connected" : "",
      event: example ? "connected" : "manual",
      device: "",
      enabled: false,
      action: example ? "notify" : "python",
      value: example
        ? "Your headphones are connected."
        : 'import os\nprint("Event", os.environ["ONDA_EVENT"])',
    });
  };
  return (
    <>
      <div className="title">
        <h2>Automations</h2>
        <button className="right danger" onClick={() => command("stop")}>
          <Square />
          Stop all
        </button>
      </div>
      <Group>
        <Row
          name="Run enabled rules"
          info="Manual tests run immediately, even when automatic triggers are off."
        >
          <Toggle
            label="Automations"
            on={s.automation}
            change={(v) => set("automation", v)}
          />
        </Row>
        {s.rules.map((r) => (
          <Row
            key={r.id}
            name={r.name}
            info={events[r.event] + " · " + actions[r.action]}
          >
            <button
              onClick={() => {
                note("");
                change(r);
              }}
            >
              Edit
            </button>
            <button
              onClick={() => {
                if (running.includes(r.id)) command("stop", r.id);
                else if (
                  confirm(
                    "Run " + r.name + " now? This performs the real action.",
                  )
                )
                  command("test", r.id);
              }}
            >
              {running.includes(r.id) ? "Stop" : "Test"}
            </button>
            <Toggle
              label={r.name}
              on={r.enabled}
              change={(v) => save({ ...r, enabled: v })}
            />
          </Row>
        ))}
        <div className="row">
          <button onClick={() => create(true)}>Use example</button>
          <button className="primary" onClick={() => create()}>
            <Plus />
            New rule
          </button>
        </div>
      </Group>
      {edit && (
        <Group title="Rule editor">
          <Row name="Name">
            <input
              placeholder="Rule name"
              value={edit.name}
              onChange={(e) => change({ ...edit, name: e.target.value })}
            />
          </Row>
          <Row name="When">
            <select
              aria-label="Trigger"
              value={edit.event}
              onChange={(e) =>
                change({ ...edit, event: e.target.value, device: "" })
              }
            >
              {options(events)}
            </select>
          </Row>
          {["connected", "disconnected", "battery"].includes(edit.event) && (
            <Row name="Device">
              <select
                aria-label="Device"
                value={edit.device}
                onChange={(e) => change({ ...edit, device: e.target.value })}
              >
                <option value="">Any device</option>
                {devices.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.name}
                  </option>
                ))}
                {edit.device && !devices.some((d) => d.id === edit.device) && (
                  <option value={edit.device}>Saved device</option>
                )}
              </select>
            </Row>
          )}
          <Row name="Action">
            <select
              aria-label="Action"
              value={edit.action}
              onChange={(e) =>
                change({ ...edit, action: e.target.value, value: "" })
              }
            >
              {options(actions)}
            </select>
          </Row>
          {edit.action === "python" && (
            <p className="alert">
              Python runs with your user account’s access to files, programs and
              the network. Review code before testing or enabling it.
            </p>
          )}
          {["notify", "volume", "python"].includes(edit.action) && (
            <textarea
              aria-label="Action value"
              rows={edit.action === "python" ? 7 : 2}
              spellCheck={false}
              value={edit.value}
              onChange={(e) => change({ ...edit, value: e.target.value })}
            />
          )}
          <div className="row">
            <button
              title="Copy AI prompt"
              onClick={() => {
                window.onda.copy(promptText);
                note("Prompt copied. Paste it into your AI chat.");
              }}
            >
              <Copy />
              AI prompt
            </button>
            <button
              onClick={() =>
                note(
                  "Dry run · " +
                    events[edit.event] +
                    " · " +
                    (devices.find((d) => d.id === edit.device)?.name ||
                      edit.device ||
                      "No filter") +
                    " → " +
                    actions[edit.action] +
                    " " +
                    (edit.action === "python"
                      ? "· Preview only. Python side effects cannot be simulated."
                      : edit.value),
                )
              }
            >
              Dry run
            </button>
            {s.rules.some((r) => r.id === edit.id) && (
              <button
                className="danger"
                onClick={() => {
                  if (confirm("Delete this rule?")) {
                    set(
                      "rules",
                      s.rules.filter((r) => r.id !== edit.id),
                    );
                    change(undefined);
                  }
                }}
              >
                Delete
              </button>
            )}
            <button onClick={() => change(undefined)}>Close</button>
            <button
              className="primary"
              disabled={!edit.name.trim()}
              onClick={() => {
                save({ ...edit, enabled: false });
                note(
                  "Saving with automatic triggers disabled. Check the rule list above.",
                );
              }}
            >
              Save
            </button>
          </div>
          {msg && <p className="hint">{msg}</p>}
        </Group>
      )}
      <History />
    </>
  );
}
export function Tools() {
  const { tab, state } = useOndaStore();
  const { settings: s, agent, bluetoothError, audioError, audio } = state!;
  const [update, check] = useState("");
  if (tab === 5)
    return (
      <>
        <h2>Getting started</h2>
        <Group>
          <Row
            name="1. Pair a device"
            info="Turn on Bluetooth, put your device in pairing mode and scan. Check the name and code before approving. Try Classic only if a headset appears twice."
          >
            <button onClick={() => go(0)}>Bluetooth</button>
          </Row>
          <Row
            name="2. Choose audio devices"
            info="Choose your output and test the microphone. Use the laptop microphone if the headset switches to call quality."
          >
            <button onClick={() => go(1)}>Audio</button>
          </Row>
          <Row
            name="3. Try Audio Guard · Pre-beta"
            info="Select your headset under Conversation settings before enabling Guard. Tune the voice zone for your room. Guard can keep listening after you close the window."
          >
            <button onClick={() => go(1)}>Configure</button>
          </Row>
          <Row name="Connection or permission problem?">
            <button onClick={() => go(4)}>Diagnostics</button>
          </Row>
        </Group>
        <button
          className="primary"
          onClick={() => {
            set("welcome", false);
            go(0);
          }}
        >
          Done
        </button>
      </>
    );
  if (tab === 4)
    return (
      <>
        <h2>Diagnostics</h2>
        <Group>
          <Row
            name="Onda service"
            info="Connected · Restarting interrupts active audio processing."
          >
            <button onClick={() => window.onda.window("restart")}>
              Restart service
            </button>
          </Row>
          <Row name="Bluetooth" info={bluetoothError || agent}>
            <button onClick={() => command("retry", "bluetooth")}>
              Refresh
            </button>
          </Row>
          <Row
            name="PipeWire"
            info={audioError || audio.error || "Audio service available"}
          >
            <button onClick={() => command("retry")}>Restart processing</button>
          </Row>
        </Group>
        <History />
      </>
    );
  return (
    <>
      <h2>Preferences</h2>
      <Group title="Notifications">
        {["battery", "connection", "errors"].map((x, i) => (
          <Row
            key={x}
            name={["Low battery", "Connections", "Connection errors"][i]}
          >
            <Toggle
              label={x}
              on={s.alerts.includes(x)}
              change={(v) =>
                set(
                  "alerts",
                  v ? [...s.alerts, x] : s.alerts.filter((y) => x !== y),
                )
              }
            />
          </Row>
        ))}
        <Row name="Low battery threshold">
          <input
            type="range"
            min="5"
            max="50"
            aria-label="Threshold"
            value={s.threshold}
            onChange={(e) => set("threshold", +e.target.value)}
          />
          {s.threshold}%
        </Row>
      </Group>
      <Group>
        <Row
          name="Backup"
          info="Includes device identifiers and script source. Imported rules, Guard and preferred listening modes start disabled."
        >
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(s, null, 2)], {
                  type: "application/json",
                }),
              );
              a.download = "onda-settings.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 3000);
            }}
          >
            Export
          </button>
          <label className="button">
            Import
            <input
              hidden
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  if (f.size > 500000) throw Error();
                  const v = JSON.parse(await f.text());
                  if (confirm("Replace your preferences and stop automations?"))
                    command("import", "", v);
                } catch {
                  useOndaStore.setState({
                    error: "Choose a valid Onda JSON backup under 500 KB.",
                  });
                }
              }}
            />
          </label>
        </Row>
        <Row
          name="Onda 2.1.0"
          info={update || "Follows your desktop appearance."}
        >
          <button onClick={async () => check(await window.onda.check())}>
            Check for updates
          </button>
          <button onClick={() => window.onda.window("release")}>
            Releases
          </button>
        </Row>
      </Group>
    </>
  );
}
