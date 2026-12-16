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
    width: 1160,
    height: 910,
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
  await check('document.body.innerText.includes("Service online")');
  await check(
    'document.querySelector(".nav.active")?.innerText === "Bluetooth" && !!document.querySelector(".portal")',
  );
  await nav(1);
  const flat = process.env.ONDA_FLAT === "1";
  for (const name of ["Studio", "Nothing", "AirPods", "Jabra"]) {
    if (name !== "Studio") await click(".right");
    await check(
      'document.querySelector("h1")?.innerText.includes("' + name + '")',
    );
    await check(
      flat
        ? 'document.querySelector(".still")?.naturalWidth > 0'
        : 'document.querySelector("canvas")?.width > 0',
    );
    await pause(flat ? 200 : name === "Studio" ? 2600 : 1150);
    await capture((flat ? "Static-" : "") + name);
  }
  await click(".left");
  await check('document.querySelector("h1").innerText.includes("AirPods")');
  if (flat) return;
  await click(".hero + section .primary");
  await check('document.querySelector("h2")?.innerText === "Bluetooth"');
  await capture("Bluetooth");
  await nav(2);
  await check('document.querySelectorAll(".slots select").length===8');
  await js(
    'document.querySelector(".mouse path:nth-of-type(4)").dispatchEvent(new MouseEvent("click",{bubbles:true}))',
  );
  await check('document.activeElement.getAttribute("aria-label")==="Forward"');
  const choose = async (label, value) => {
    await js(
      "(()=>{const s=document.querySelector('select[aria-label=\"" +
        label +
        '"]\');s.value="' +
        value +
        '";s.dispatchEvent(new Event("change",{bubbles:true}))})()',
    );
    await pause(300);
    await check(
      "document.querySelector('select[aria-label=\"" +
        label +
        '"]\').value==="' +
        value +
        '"',
    );
  };
  await choose("Forward", "Go forward");
  await choose("North", "Mute");
  await capture("Mouse");
  await click(".mouse+.between button");
  await check('!!document.querySelector(".practice .wheel")');
  await js(
    '(()=>{let p=document.querySelector(".practice");let r=p.getBoundingClientRect();p.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,clientX:r.x+325,clientY:r.y+195}))})()',
  );
  await check('document.querySelector(".lit")?.innerText==="Previous track"');
  await capture("Wheel");
  await click(".preview button");
  await nav(3);
  await check('document.querySelectorAll("input[type=range]").length===12');
  const updateSlider = async (i, n) => {
    await js(
      '(()=>{let r=document.querySelectorAll("input[type=range]")[' +
        i +
        '];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(r,"' +
        n +
        '");r.dispatchEvent(new Event("input",{bubbles:true}))})()',
    );
    await pause(80);
    await js(
      'document.querySelectorAll("input[type=range]")[' +
        i +
        '].dispatchEvent(new PointerEvent("pointerup",{bubbles:true}))',
    );
    await pause(180);
  };
  const values = [3, 2, 1, -1, -2, -1, 0, 2, 3, 2, -52, -16];
  for (const [i, n] of values.entries()) await updateSlider(i, n);
  await wc.reload();
  await check('document.body.innerText.includes("Service online")');
  await nav(3);
  assert.deepEqual(
    await js(
      'Array.from(document.querySelectorAll("input[type=range]"),x=>Number(x.value))',
    ),
    values,
  );
  await capture("Audio");
  await click(".group .row:nth-child(2) button");
  await check(
    'Array.from(document.querySelectorAll(".eq input")).every(x=>x.value==="0")',
  );
  for (const i of [0, 1, 2, 3]) {
    win.setSize(900, 680);
    await nav(i);
    assert(
      await js(
        'document.querySelector("article").scrollWidth<=document.querySelector("article").clientWidth',
      ),
      "Overflow on tab " + i,
    );
  }
  const overlay = new BrowserWindow({
    width: 390,
    height: 390,
    frame: false,
    transparent: true,
    webPreferences: prefs,
  });
  await overlay.loadFile(ui, { hash: "wheel" });
  await pause(300);
  const items = await (async () => {
    await nav(2);
    return js(
      'Array.from(document.querySelectorAll(".slots select"),s=>s.value)',
    );
  })();
  for (let i = 0; i < 8; i++) {
    overlay.webContents.send("draw", items, i);
    await pause(85);
    assert.equal(
      await overlay.webContents.executeJavaScript(
        'document.querySelector(".lit")?.innerText',
      ),
      items[i],
    );
  }
  await capture("Overlay", overlay);
  console.log(
    "PASS configured bindings, all slots, wheel, sliders, persistence, reset, layout",
  );
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
