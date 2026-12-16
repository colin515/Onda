import { createRoot } from "react-dom/client";
import App from "./App";
import { RadialOverlay } from "./views/RadialOverlay";
import { command, connect } from "./store/useOndaStore";
import "@fontsource-variable/space-grotesk";
import "./styles/apple.css";
const radial = location.hash === "#wheel";
if (!radial) {
  window.onda?.chosen((value) => command("action", "", value));
  connect();
}
createRoot(document.getElementById("root")!).render(
  radial ? <RadialOverlay /> : <App />,
);
