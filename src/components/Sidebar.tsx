import {
  Bluetooth,
  Headphones,
  Mouse,
  SlidersHorizontal,
  Power,
  Minus,
  Square,
  X,
  LoaderCircle,
} from "lucide-react";
import { go, useOndaStore } from "../store/useOndaStore";

const mark = [
  "01110 10001 11110 01110",
  "10001 11001 10001 10001",
  "10001 11001 10001 10001",
  "10001 10101 10001 11111",
  "10001 10011 10001 10001",
  "10001 10011 10001 10001",
  "01110 10001 11110 10001",
];
const logo = (
  <svg
    width="102"
    height="28"
    viewBox="0 0 102 28"
    role="img"
    aria-label="Onda"
  >
    {mark.map((row, y) =>
      [...row].map(
        (bit, x) =>
          bit === "1" && (
            <circle
              key={x}
              cx={2 + 4 * x}
              cy={2 + 4 * y}
              r="1.68"
              fill="currentColor"
            />
          ),
      ),
    )}
    <circle cx="98" cy="24" r="3.5" fill="var(--red)" />
  </svg>
);
const tabs = ["Bluetooth", "Headphones", "Mouse", "Audio & Guard"];
export function Navigation() {
  const { tab, state, busy } = useOndaStore();
  return (
    <header>
      {logo}
      <nav aria-label="Main">
        {[Bluetooth, Headphones, Mouse, SlidersHorizontal].map((Icon, i) => (
          <button
            key={i}
            className={tab === i ? "nav active" : "nav"}
            aria-current={tab === i ? "page" : undefined}
            onClick={() => go(i)}
          >
            <Icon size={16} />
            {tabs[i]}
          </button>
        ))}
      </nav>
      <div className="status" role="status">
        {busy ? (
          <LoaderCircle className="spin" size={14} />
        ) : (
          <b className={state ? "dot green" : "dot"} />
        )}
        {state ? "Service online" : "Reconnecting…"}
      </div>
      <div className="controls">
        {[Power, Minus, Square, X].map((Icon, i) => (
          <button
            key={i}
            title={["Quit Onda", "Minimise", "Maximise", "Close to tray"][i]}
            aria-label={["Quit Onda", "Minimise", "Maximise", "Close"][i]}
            onClick={() =>
              window.onda.window(["quit", "min", "zoom", "hide"][i])
            }
          >
            <Icon size={i === 2 ? 12 : 16} />
          </button>
        ))}
      </div>
    </header>
  );
}
