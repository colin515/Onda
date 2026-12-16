// Run with Electron on a disposable desktop and a fresh daemon configuration.
const { app, BrowserWindow, ipcMain } = require("electron");
const { createHmac } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = process.env.ONDA_BUILD || path.resolve(__dirname, "../build");
const output = path.resolve(process.env.ONDA_SHOTS || "build/screens");
const pause = (n) => new Promise((r) => setTimeout(r, n));
async function run() {
  assert(
    process.env.ONDA_DESKTOP_TEST === "1",
    "Use a disposable daemon before running these UI tests.",
  );
  fs.mkdirSync(output, { recursive: true });
  ipcMain.handle("sign", (_, nonce) =>
    createHmac(
      "sha256",
      fs.readFileSync(path.join(process.env.XDG_RUNTIME_DIR, "onda/session")),
    )
      .update(nonce)
      .digest("hex"),
  );
  const prefs = {
    preload: path.join(root, "electron/preload.js"),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  };
  const win = new BrowserWindow({
    width: 970,
    height: 830,
    frame: false,
    webPreferences: prefs,
  });
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const check = async (expr) => {
    for (let i = 0; i < 75; i++) {
      if (await js(expr)) return;
      await pause(140);
    }
    throw Error("Not ready: " + expr);
  };
  const click = async (selector) => {
    await js(
      "document.querySelector(" + JSON.stringify(selector) + ").click()",
    );
    await pause(250);
  };
  const nav = async (index) => {
    await js('document.querySelectorAll(".nav")[' + index + "].click()");
    await pause(350);
  };
  const capture = async (name, window = win) => {
    await pause(360);
    const image = await window.webContents.capturePage();
    assert(!image.isEmpty());
    fs.writeFileSync(path.join(output, name + ".png"), image.toPNG());
    console.log("Captured", name);
  };
  const ui = path.join(root, "ui/index.html");
  await win.loadFile(ui);

  const theme = require("electron").nativeTheme;
  theme.themeSource = "light";
  await check(
    "!!document.querySelector('h2') && document.querySelector('h2').innerText==='Bluetooth'",
  );
  const menu = async (i) => {
    await click('[aria-label="Menu"]');
    await click(".menu button:nth-child(" + i + ")");
  };
  if (await js('!!document.querySelector("[aria-label=Dismiss]")'))
    await click('[aria-label="Dismiss"]');
  const fits = async () =>
    assert(
      await js(
        'document.querySelector("main").scrollWidth<=document.querySelector("main").clientWidth',
      ),
    );
  await capture("Bluetooth");
  if (process.env.ONDA_SIM === "1") {
    await click(".scan");
    await check('document.querySelector(".scan").innerText.includes("Stop")');
    await click(".scan");
    await click(".segment button:nth-child(3)");
    await check(
      'document.querySelector(".segment button:nth-child(3)").ariaPressed==="true"',
    );
    theme.themeSource = "dark";
    await capture("Dark");
    theme.themeSource = "light";
    await click("section:last-of-type .summary button.primary");
    await check("!!document.querySelector('dialog[open]')");
    await capture("Pairing");
    await click("dialog button[type=button]");
    await check("!document.querySelector('dialog')");
    if (await js("!!document.querySelector('.toast')")) await click(".toast");
    await click(".device");
    await capture("Details");
    await click(".device");
    win.setSize(570, 600);
    await menu(5);
    await fits();
    await capture("Compact");
    await menu(5);
    win.setSize(970, 830);
  }
  await nav(1);
  await check('document.querySelectorAll(".eq input").length===10');
  await capture("Audio");
  await click("summary");
  await click('[aria-label="Learn from early resumes"]');
  await check(
    'document.querySelector("[aria-label=\'Learn from early resumes\']").ariaChecked==="true"',
  );
  await js('document.querySelector("details").scrollIntoView()');
  await capture("Guard");
  await wc.reload();
  await check("!!document.querySelector('.title')");
  await nav(1);
  await check(
    'document.querySelector("[aria-label=\'Learn from early resumes\']").ariaChecked==="true"',
  );
  await menu(1);
  await click(".group .row:last-child button:first-child");
  await check("!!document.querySelector('textarea')");
  await capture("Rules");
  await click("article section:nth-of-type(2) .primary");
  await check("document.querySelectorAll('article [role=switch]').length===2");
  await menu(2);
  await capture("Preferences");
  await menu(3);
  await capture("Diagnostics");
  await menu(4);
  await capture("Setup");
  win.setSize(570, 500);
  for (const i of [0, 1]) {
    await nav(i);
    await fits();
  }
  for (const i of [1, 2, 3, 4]) {
    await menu(i);
    await fits();
  }
  console.log("PASS navigation, preferences, small window and rules");
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
