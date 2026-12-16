import { create } from "zustand";
export type Model = "nothing" | "airpods" | "jabra" | "generic";
export type Device = {
  adapter: string;
  icon?: string;
  id: string;
  address: string;
  name: string;
  model: Model;
  connected: boolean;
  paired: boolean;
  trusted: boolean;
  audio: boolean;
  cells: Record<string, [number, boolean]>;
  mode?: string;
  modes?: string[];
  latency?: boolean;
  problem?: string;
  profiles: Record<string, string>;
  profile?: string;
  codecs: Record<string, string>;
  codec?: string;
};
export const isHeadset = (d: Device) =>
  d.audio && !/speaker|audio-card|audio-receiver/.test(d.icon ?? "");
export type Settings = {
  eq: boolean;
  bass: boolean;
  guard: boolean;
  zone: number[];
  gains: number[];
  watch: string[];
  headset: string;
  mouse: string;
  enabled: boolean;
  bindings: Record<string, string>;
  wheel: string[];
};
type Data = {
  settings: Settings;
  devices: Device[];
  adapters: { id: string; name: string; power: boolean; scanning: boolean }[];
  audio: {
    db: number;
    paused: boolean;
    warning?: string;
    talking: boolean;
    error?: string;
  };
  mouse: { active: boolean; error?: string };
  mice: Record<string, { name: string; buttons: string[] }>;
  actions: string[];
  bluetoothError: string;
  notice: string;
};
type Store = {
  state?: Data;
  error: string;
  busy: number;
  tab: number;
  selected?: string;
  adapter?: string;
  classic?: boolean;
};
export const useOndaStore = create<Store>(() => ({
  tab: 0,
  error: "",
  busy: 0,
}));
export const go = (tab: number) => useOndaStore.setState({ tab, error: "" });
let ws: WebSocket,
  delay = 500;
export function command(op: string, id = "", value?: unknown) {
  if (ws.readyState !== 1 || !useOndaStore.getState().state) return;
  ws.send(JSON.stringify({ op, id, value }));
  useOndaStore.setState((s) => ({ busy: s.busy + 1, error: "" }));
}
export function set<K extends keyof Settings>(id: K, value: Settings[K]) {
  command("set", id, value);
}
export function connect() {
  const client = (ws = new WebSocket("ws://127.0.0.1:8765"));
  client.onmessage = async ({ data }) => {
    try {
      const msg = JSON.parse(data);
      if (msg.challenge) {
        client.send(await window.onda.sign(msg.challenge));
        return;
      }
      if (msg.wheel) {
        window.onda.wheel(msg.wheel, msg.actions);
        return;
      }
      delay = 500;
      useOndaStore.setState((s) => ({
        state: msg.state || s.state,
        busy: Math.max(0, s.busy - (msg.done ? 1 : 0)),
        error: msg.error || s.error,
      }));
    } catch {
      client.close();
    }
  };
  client.onclose = () => {
    window.onda?.wheel("cancel");
    useOndaStore.setState({ state: undefined, busy: 0 });
    setTimeout(connect, delay);
    delay = Math.min(6000, delay * 2);
  };
}
