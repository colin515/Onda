import {
  AudioLines,
  Headphones,
  Bluetooth,
  Mouse,
  SlidersHorizontal,
  Power,
} from "lucide-react";
import { go, useOndaStore } from "../store/useOndaStore";
export const tabs = ["Headphones", "Bluetooth", "Mouse", "Audio & Guard"];
export function Sidebar() {
  const { tab, state } = useOndaStore();
  return (
    <aside>
      <div className="brand">
        <i>
          <AudioLines size={25} strokeWidth={2.5} />
        </i>
        Onda
      </div>
      <small>Workspace</small>
      {[Headphones, Bluetooth, Mouse, SlidersHorizontal].map((Icon, i) => (
        <button
          className={tab === i ? "nav active" : "nav"}
          key={i}
          onClick={() => go(i)}
        >
          <Icon size={18} />
          {tabs[i]}
        </button>
      ))}
      <div className="bottom">
        <div>
          <b className={state ? "dot green" : "dot"} />
          {state ? "Service online" : "Reconnecting…"}
        </div>
        <button
          title="Quit Onda"
          aria-label="Quit Onda"
          onClick={() => window.onda.window("quit")}
        >
          <Power size={15} />
        </button>
      </div>
    </aside>
  );
}
