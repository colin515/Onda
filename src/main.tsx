import { createRoot } from "react-dom/client";
import App from "./App";
import { command, connect, useOndaStore, set } from "./store/useOndaStore";
import "./styles/mint.css";
window.onda.onAction((op, id) => {
  if (op === "guard")
    set("guard", !useOndaStore.getState().state?.settings.guard);
  else if (op === "error") useOndaStore.setState({ error: id });
  else command(op, id);
});
connect();
createRoot(document.getElementById("root")!).render(<App />);
