import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
  session,
  clipboard,
  shell,
  nativeTheme,
} from "electron";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
let main: BrowserWindow,
  tray: Tray | undefined,
  quitting = false;
function show() {
  if (main) {
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  }
}
function menu(
  items: { name: string; id: string; active: boolean }[] = [],
  battery = "",
  guard = false,
) {
  if (!tray) return;
  tray.setToolTip(battery || "Onda");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Onda", click: show },
      ...(battery ? [{ label: battery, enabled: false }] : []),
      {
        label: "Audio output",
        enabled: !!items.length,
        submenu: items.map((x) => ({
          label: x.name,
          type: "radio" as const,
          checked: x.active,
          click: () => main.webContents.send("action", "route", x.id),
        })),
      },
      {
        label: "Audio Guard · Pre-beta",
        type: "checkbox",
        checked: guard,
        click: () => main.webContents.send("action", "guard", ""),
      },
      {
        label: "Stop all automations",
        click: () => main.webContents.send("action", "stop", ""),
      },
      { type: "separator" },
      { label: "Quit Onda", click: () => app.quit() },
    ]),
  );
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("before-quit", () => {
    quitting = true;
  });
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler(
      (_wc, _permission, respond) => respond(false),
    );
    Menu.setApplicationMenu(null);
    const icon = nativeImage.createFromPath(
      join(app.getAppPath(), "packaging/onda.png"),
    );
    main = new BrowserWindow({
      width: 960,
      height: 740,
      minWidth: 570,
      minHeight: 450,
      icon,
      show: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#252525" : "#f4f4f4",
      webPreferences: {
        preload: join(__dirname, "preload.js"),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
    const gtk = spawn(
      "/usr/bin/python3",
      ["-I", "-B", join(app.getAppPath(), "packaging/theme.py")],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    let palette: unknown;
    gtk.on("error", (error) =>
      console.warn("GTK appearance unavailable", error.message),
    );
    const sendPalette = () => {
      if (palette && !main.isDestroyed())
        main.webContents.send("palette", palette);
    };
    createInterface({ input: gtk.stdout }).on("line", (line) => {
      try {
        palette = JSON.parse(line);
        sendPalette();
      } catch {
        console.warn("Invalid GTK response");
      }
    });
    main.webContents.on("did-finish-load", sendPalette);
    app.once("before-quit", () => gtk.kill());
    main.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    main.webContents.on("will-navigate", (e) => e.preventDefault());
    main.on("close", (e) => {
      if (!quitting && tray) {
        e.preventDefault();
        main.hide();
      } else if (!quitting) app.quit();
    });
    main.webContents.on("render-process-gone", () => {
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
    ipcMain.on("copy", (e, v) => {
      if (e.sender === main.webContents) clipboard.writeText(v);
    });
    ipcMain.on("tray", (e, items, battery, guard) => {
      if (e.sender === main.webContents) menu(items, battery, guard);
    });
    ipcMain.on("window", (e, op) => {
      if (e.sender !== main.webContents) return;
      if (op === "show") show();
      if (op === "release")
        void shell.openExternal(
          "https://github.com/colin515/Onda/releases/latest",
        );
      if (op === "restart")
        execFile(
          "systemctl",
          ["--user", "restart", "onda-daemon.service"],
          (err) => {
            if (err) main.webContents.send("action", "error", err.message);
          },
        );
      if (op === "quit") app.quit();
    });
    ipcMain.handle("check", async () => {
      try {
        const { stdout } = await exec(
          "gh",
          [
            "release",
            "view",
            "-R",
            "colin515/Onda",
            "--json",
            "tagName",
            "-q",
            ".tagName",
          ],
          { timeout: 10000 },
        );
        const v = stdout.trim().replace(/^v/, "");
        if (!/^\d+\.\d+\.\d+$/.test(v)) throw Error();
        return v.localeCompare(app.getVersion(), undefined, { numeric: true }) >
          0
          ? "Update available · " + v
          : "Up to date";
      } catch {
        return "Sign in with GitHub CLI to check this private repository.";
      }
    });
    try {
      tray = new Tray(icon.resize({ width: 24 }));
      menu();
      tray.on("click", show);
    } catch {
      tray = undefined;
    }
    await main.loadFile(join(__dirname, "../ui/index.html"));
    if (!tray || !process.argv.includes("--tray")) show();
  });
}
