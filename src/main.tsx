import { createRoot } from "react-dom/client";
import App from "./App";
import { command, connect, useOndaStore, set } from "./store/useOndaStore";
import "./styles/mint.css";
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((position) => {
    const v = parseInt(hex.slice(position, position + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

window.onda.onPalette((palette) => {
  const style = document.documentElement.style;
  for (const key of ["accent", "bg", "card", "text", "line"]) {
    const value = palette[key];
    style.removeProperty("--" + key);
    if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value))
      style.setProperty("--" + key, value);
  }
  const bg = style.getPropertyValue("--bg");
  style.colorScheme = bg
    ? luminance(bg) < 0.18
      ? "dark"
      : "light"
    : "light dark";
  const accent = style.getPropertyValue("--accent");
  style.setProperty(
    "--selected",
    accent && luminance(accent) > 0.18 ? "#090909" : "#fff",
  );
  const { font, size } = palette;
  style.fontFamily =
    typeof font === "string" && font
      ? font === "Sans"
        ? "sans-serif"
        : JSON.stringify(font) + ", sans-serif"
      : "";
  style.fontSize =
    typeof size === "number" ? Math.max(12, Math.min(22, size)) + "px" : "";
});
window.onda.onAction((op, id) => {
  if (op === "guard")
    set("guard", !useOndaStore.getState().state?.settings.guard);
  else if (op === "error") useOndaStore.setState({ error: id });
  else command(op, id);
});
connect();
createRoot(document.getElementById("root")!).render(<App />);
