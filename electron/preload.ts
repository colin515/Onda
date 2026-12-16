import { contextBridge, ipcRenderer } from "electron";
const api = {
  onPalette: (fn: (value: Record<string, unknown>) => void) => {
    ipcRenderer.on("palette", (_, value) => fn(value));
  },
  sign: (nonce: string): Promise<string> => ipcRenderer.invoke("sign", nonce),
  window: (op: string) => ipcRenderer.send("window", op),
  tray: (
    items: { name: string; id: string; active: boolean }[],
    battery: string,
    guard: boolean,
  ) => ipcRenderer.send("tray", items, battery, guard),
  onAction: (fn: (op: string, id: string) => void) =>
    ipcRenderer.on("action", (_, op, id) => fn(op, id)),
  check: (): Promise<string> => ipcRenderer.invoke("check"),
  copy: (text: string) => ipcRenderer.send("copy", text),
};
contextBridge.exposeInMainWorld("onda", api);
declare global {
  interface Window {
    onda: typeof api;
  }
}
