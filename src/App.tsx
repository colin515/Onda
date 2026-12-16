import { X } from "lucide-react";
import { Navigation } from "./components/Sidebar";
import { ConversationBanner } from "./components/ConversationBanner";
import { useOndaStore } from "./store/useOndaStore";
import { HeadphonesView } from "./views/HeadphonesView";
import { BluetoothView } from "./views/BluetoothView";
import { AudioGuardView } from "./views/AudioGuardView";
import { MouseView } from "./views/MouseView";
export default function App() {
  const { tab, state, error } = useOndaStore(),
    View = [BluetoothView, HeadphonesView, MouseView, AudioGuardView][tab];
  return (
    <div className="shell">
      <Navigation />
      <main>
        <article key={tab}>
          <div className="content">
            {!state && (
              <p className="alert">
                Waiting for the local service. Start it with{" "}
                <code>systemctl --user start onda-daemon</code>.
              </p>
            )}
            {state?.notice && <p className="alert">{state.notice}</p>}
            {(tab < 2 || state) && <View />}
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
