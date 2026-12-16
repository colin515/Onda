import { Minus, Square, X, LoaderCircle } from "lucide-react";
import { Sidebar, tabs } from "./components/Sidebar";
import { ConversationBanner } from "./components/ConversationBanner";
import { useOndaStore } from "./store/useOndaStore";
import { HeadphonesView } from "./views/HeadphonesView";
import { BluetoothView } from "./views/BluetoothView";
import { AudioGuardView } from "./views/AudioGuardView";
import { MouseView } from "./views/MouseView";
export default function App() {
  const { tab, state, busy, error } = useOndaStore(),
    View = [HeadphonesView, BluetoothView, MouseView, AudioGuardView][tab];
  return (
    <div className="shell">
      <Sidebar />
      <main>
        <header>
          <strong>{tabs[tab]}</strong>
          {busy > 0 && <LoaderCircle className="spin" size={16} />}
          <div className="controls">
            {[Minus, Square, X].map((Icon, i) => (
              <button
                key={i}
                aria-label={["Minimise", "Maximise", "Close"][i]}
                onClick={() => window.onda.window(["min", "zoom", "hide"][i])}
              >
                <Icon size={i === 1 ? 12 : 16} />
              </button>
            ))}
          </div>
        </header>
        <article key={tab}>
          <div className="content">
            {!state && (
              <p className="alert">
                Waiting for the local service. Start it with{" "}
                <code>systemctl --user start onda-daemon</code>.
              </p>
            )}
            {state?.notice && <p className="alert">{state.notice}</p>}
            {(tab === 0 || state) && <View />}
          </div>
        </article>
        {error && (
          <button
            className="toast"
            onClick={() => useOndaStore.setState({ error: "" })}
          >
            {error}
            <X size={16} />
          </button>
        )}
        {state?.audio.talking && (
          <ConversationBanner paused={state.audio.paused} />
        )}
      </main>
    </div>
  );
}
