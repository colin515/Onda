import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  Tray,
  session,
} from "electron";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
let main: BrowserWindow,
  overlay: BrowserWindow,
  tray: Tray | undefined,
  quitting = false;
let pulse: NodeJS.Timeout | undefined;
let center = { x: 0, y: 0 },
  actions: string[] = [];
const prefs = {
  preload: join(__dirname, "preload.js"),
  sandbox: true,
  nodeIntegration: false,
  contextIsolation: true,
};
const page = join(__dirname, "../ui/index.html");
function show() {
  if (main) {
    main.show();
    main.focus();
  }
}
function select() {
  const p = screen.getCursorScreenPoint(),
    x = p.x - center.x,
    y = p.y - center.y;
  return Math.hypot(x, y) < 24
    ? -1
    : (Math.round((Math.atan2(x, -y) * 4) / Math.PI) + 8) % 8;
}
function cancel() {
  clearInterval(pulse);
  pulse = undefined;
  actions = [];
  overlay.hide();
}
function wheel(event: string, items: string[]) {
  if (event === "show" && Array.isArray(items) && items.length === 8) {
    cancel();
    actions = items;
    center = screen.getCursorScreenPoint();
    overlay.setBounds({
      x: center.x - 195,
      y: center.y - 195,
      width: 390,
      height: 390,
    });
    overlay.showInactive();
    const draw = () => overlay.webContents.send("draw", actions, select());
    draw();
    pulse = setInterval(draw, 24);
  } else {
    const chosen = actions[select()];
    cancel();
    if (event === "release" && chosen) main.webContents.send("chosen", chosen);
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("before-quit", () => {
    quitting = true;
    clearInterval(pulse);
  });
  app.on("web-contents-created", (_, wc) => {
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", (e) => e.preventDefault());
  });
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler(
      (_wc, _permission, respond) => respond(false),
    );
    main = new BrowserWindow({
      width: 1120,
      height: 820,
      minWidth: 900,
      minHeight: 680,
      show: false,
      frame: false,
      backgroundColor: "#0c0c0c",
      webPreferences: prefs,
    });
    overlay = new BrowserWindow({
      width: 390,
      height: 390,
      show: false,
      frame: false,
      transparent: true,
      focusable: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: prefs,
    });
    overlay.setIgnoreMouseEvents(true);
    overlay.setVisibleOnAllWorkspaces(true);
    main.on("close", (e) => {
      if (!quitting && tray) {
        e.preventDefault();
        main.hide();
      } else if (!quitting) app.quit();
    });
    main.webContents.on("render-process-gone", () => {
      cancel();
      if (!quitting) main.reload();
    });
    ipcMain.handle("sign", async (e, nonce: string) => {
      if (e.sender !== main.webContents || !/^[a-f0-9]{64}$/.test(nonce))
        throw Error("Invalid session");
      const key = await readFile(
        join(
          process.env.XDG_RUNTIME_DIR || "/run/user/" + process.getuid!(),
          "onda/session",
        ),
        "utf8",
      );
      return createHmac("sha256", key).update(nonce).digest("hex");
    });
    ipcMain.on("wheel", (e, op, items) => {
      if (e.sender === main.webContents) wheel(op, items);
    });
    ipcMain.on("window", (e, op) => {
      if (e.sender !== main.webContents) return;
      if (op === "hide") main.close();
      if (op === "min") main.minimize();
      if (op === "zoom")
        main.isMaximized() ? main.unmaximize() : main.maximize();
      if (op === "quit") app.quit();
    });
    try {
      const icon = nativeImage.createFromPath(
        join(app.getAppPath(), "packaging/onda.png"),
      );
      tray = new Tray(icon.resize({ width: 24 }));
      tray.setToolTip("Onda");
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: "Open Onda", click: show },
          { label: "Quit Onda", click: () => app.quit() },
        ]),
      );
      tray.on("click", show);
    } catch (err) {
      console.error("Tray unavailable", err);
    }
    await overlay.loadFile(page, { hash: "wheel" });
    await main.loadFile(page);
    if (!tray || !process.argv.includes("--tray")) show();
  });
}
