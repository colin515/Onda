import { contextBridge, ipcRenderer } from "electron";
const api = {
  sign: (nonce: string): Promise<string> => ipcRenderer.invoke("sign", nonce),
  window: (op: string) => ipcRenderer.send("window", op),
  wheel: (op: string, items?: string[]) => ipcRenderer.send("wheel", op, items),
  chosen: (fn: (item: string) => void) =>
    ipcRenderer.on("chosen", (_, item) => fn(item)),
  draw: (fn: (items: string[], index: number) => void) =>
    ipcRenderer.on("draw", (_, items, i) => fn(items, i)),
};
contextBridge.exposeInMainWorld("onda", api);
declare global {
  interface Window {
    onda: typeof api;
  }
}
