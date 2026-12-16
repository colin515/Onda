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
  ipcMain.handle("check", async () => "Up to date");
  ipcMain.handle("sign", (_, nonce) =>
    createHmac(
      "sha256",
      fs.readFileSync(path.join(process.env.XDG_RUNTIME_DIR, "onda/session")),
    )
      .update(nonce)
      .digest("hex"),
  );
  let prompt = "",
    trayState,
    windowOps = [];
  ipcMain.on("copy", (_, text) => {
    prompt = text;
  });
  ipcMain.on("tray", (_, items, battery, guard) => {
    trayState = { items, battery, guard };
  });
  ipcMain.on("window", (_, op) => windowOps.push(op));
  const prefs = {
    preload: path.join(root, "electron/preload.js"),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  };
  const win = new BrowserWindow({
    width: 912,
    height: 682,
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
    throw Error(
      "Not ready: " +
        expr +
        " " +
        (await js("document.body.innerText.slice(-250)")),
    );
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
  const setValue = async (selector, value) => {
    await js(
      "((el,value)=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));el.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp',bubbles:true}));})(document.querySelector(" +
        JSON.stringify(selector) +
        ")," +
        JSON.stringify(value) +
        ")",
    );
    await pause(230);
    assert.equal(
      await js(
        "document.querySelector(" + JSON.stringify(selector) + ").value",
      ),
      String(value),
    );
  };
  const press = async (label) => {
    await js(
      "Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()===" +
        JSON.stringify(label) +
        ").click()",
    );
    await pause(240);
  };
  const shortcut = async (key) => {
    wc.sendInputEvent({
      type: "keyDown",
      keyCode: key,
      modifiers: ["control"],
    });
    wc.sendInputEvent({ type: "keyUp", keyCode: key, modifiers: ["control"] });
    await pause(210);
  };
  await capture("Bluetooth");
  if (process.env.ONDA_SIM === "1") {
    assert(
      trayState.battery.includes("Nothing") && trayState.items.length === 2,
    );
    await shortcut("2");
    await check("!!document.querySelector('.eq')");
    await shortcut("f");
    await check("document.activeElement.type==='search'");
    await setValue("input[type=search]", "A2:1F");
    await check('document.querySelectorAll(".device").length===1');
    await setValue("input[type=search]", "");
    await setValue("[aria-label=Filter]", "Other devices");
    await check('document.querySelectorAll(".device").length===1');
    await setValue("[aria-label=Filter]", "All devices");
    await click('[aria-label="Bluetooth power"]');
    await check("!!document.querySelector('.empty')");
    await capture("PowerOff");
    await press("Turn on Bluetooth");
    await click(".scan");
    await setValue("[aria-label=Adapter]", "usb");
    await check('document.querySelectorAll(".device").length===0');
    await setValue("[aria-label=Adapter]", "dev");
    await click(".scan");
    await setValue('[aria-label="Scan mode"]', "bredr");
    await click(".scan");
    await check('document.querySelector(".scan").innerText.includes("Stop")');
    await click(".scan");
    for (const level of ["Low", "Medium", "ANC"])
      await setValue('[aria-label="ANC strength"]', level);
    for (const label of ["Transparency", "Off", "ANC", "Adaptive"]) {
      await press(label);
      await check(
        'document.querySelector(".segment [aria-pressed=true]").innerText===' +
          JSON.stringify(label),
      );
    }
    console.log(
      "PASS power, search, filters, shortcuts, scan, listening modes, ANC levels",
    );
    await check(
      'document.querySelector(".segment button:nth-child(3)").ariaPressed==="true"',
    );
    theme.themeSource = "dark";
    await capture("Dark");
    theme.themeSource = "light";
    const gtk = require("node:child_process").execFileSync(
      "/usr/bin/python3",
      ["-I", "-B", path.join(root, "../packaging/theme.py"), "--once"],
      { env: { ...process.env, GTK_THEME: "Adwaita" }, encoding: "utf8" },
    );
    const palette = JSON.parse(gtk);
    assert(/^#[0-9a-f]{6}$/.test(palette.accent));
    wc.send("palette", palette);
    await check(
      'document.documentElement.style.getPropertyValue("--accent")===' +
        JSON.stringify(palette.accent),
    );
    await capture("GTK");
    wc.send("palette", {
      bg: "#232323",
      accent: "#ffe99a",
      text: "#eeeaaa",
      size: 18,
    });
    await check(
      'document.documentElement.style.colorScheme==="dark" && document.documentElement.style.getPropertyValue("--selected")==="#090909"',
    );
    await fits();
    wc.send("palette", {});
    await check('!document.documentElement.style.getPropertyValue("--accent")');
    await click("section:last-of-type .summary button.connection");
    await check("!!document.querySelector('dialog[open]')");
    await capture("Pairing");
    await click("dialog button[type=button]");
    await check("!document.querySelector('dialog')");
    if (await js("!!document.querySelector('.toast')")) await click(".toast");
    assert(windowOps.includes("show"));
    await click("section:last-of-type .connection");
    await check("!!document.querySelector('dialog[open]')");
    await press("Approve");
    await check("document.querySelectorAll('.symbol.online').length===3");
    await click('[aria-label="Details for AirPods Pro 3"]');
    await js("void(window.confirm=()=>true)");
    await press("Forget device");
    await check("document.querySelectorAll('.symbol.online').length===2");
    await press("Connect");
    await check("document.querySelectorAll('.symbol.online').length===3");
    await click("section:first-of-type .deviceCard:last-child .connection");
    await check("document.querySelectorAll('.symbol.online').length===2");
    await click(".device");
    win.setSize(960, 860);
    await capture("Details");
    await click("[aria-label=Reconnect]");
    await check(
      'document.querySelector("[aria-label=Reconnect]").ariaChecked==="true"',
    );
    await click("[aria-label=Trusted]");
    await check(
      'document.querySelector("[aria-label=Reconnect]").disabled && document.querySelector("[aria-label=Reconnect]").ariaChecked==="false"',
    );
    await click("[aria-label=Trusted]");
    await click('[aria-label="Preferred output"]');
    await click('[aria-label="Low latency"]');
    await setValue('[aria-label="Mode on connection"]', "Adaptive");
    await setValue("[aria-label=profile]", "hfp");
    await setValue("[aria-label=codec]", "1");
    await setValue('[aria-label="Quick action"]', "Audio");
    await setValue('[aria-label="Device name"]', "My earbuds");
    await press("Rename");
    await check(
      'document.querySelector(".identity strong").innerText==="My earbuds"',
    );
    await setValue('[aria-label="Device name"]', "Nothing Ear (a)");
    await press("Rename");
    await setValue('[aria-label="Quick action"]', "Modes");
    await click('[aria-label="Move down"]');
    await check(
      'document.querySelector(".identity strong").innerText==="MX Master 3S"',
    );
    await click('[aria-label="Move up"]');
    await click('[title="Remove favourite"]');
    await click('[title="Add favourite"]');
    await click('[aria-label="Move up"]');
    await click('[aria-label="Move up"]');
    console.log(
      "PASS GTK theme, approve and deny, connect, disconnect, forget, trust, reconnect, preferences, profiles, codec, rename and favourites",
    );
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
  if (process.env.ONDA_SIM === "1") {
    await setValue('[aria-label="Output"]', "sink:internal");
    await setValue('[aria-label="Output"]', "sink:Nothing Ear (a)");
    await click('[aria-label="Mute"]');
    await click('[aria-label="Unmute"]');
    await setValue('[aria-label="Firefox volume"]', 37);
    await click('[aria-label="Bass boost"]');
    await click('[aria-label="Equalizer"]');
    await check(
      "document.querySelectorAll('article section:last-of-type [aria-checked=true]').length===2",
    );
    for (const [i, band] of [
      "31",
      "62",
      "125",
      "250",
      "500",
      "1k",
      "2k",
      "4k",
      "8k",
      "16k",
    ].entries())
      await setValue(
        '[aria-label="' + band + ' Hz"]',
        4 - Math.min(5, i, 9 - i),
      );
    await capture("Equalizer");
    await click("article section:last-of-type button:not([role=switch])");
    await check(
      'Array.from(document.querySelectorAll(".eq input")).every(x=>x.value==="0")',
    );
    await click('[aria-label="Bass boost"]');
    await click('[aria-label="Equalizer"]');
    wc.send("action", "guard", "");
    await check(
      'document.querySelector("[aria-label=\'Audio Guard\']").ariaChecked==="true"',
    );
    await nav(0);
    await check(
      "document.querySelectorAll('.segment button:disabled').length===4",
    );
    await capture("Locked");
    await click('[aria-label="Menu"]');
    await js(
      "document.querySelector('header').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
    );
    await check("!document.querySelector('.menu')");
    assert(trayState.guard);
    wc.send("action", "guard", "");
    await check(
      "document.querySelectorAll('.segment button:disabled').length===0",
    );
    await nav(1);
    console.log(
      "PASS tray IPC, Guard lock, routing, application volume, mute, bass, EQ and reset",
    );
  }
  await click("summary");
  await click('[aria-label="Learn from early resumes"]');
  await check(
    'document.querySelector("[aria-label=\'Learn from early resumes\']").ariaChecked==="true"',
  );
  await js('document.querySelector("details").scrollIntoView()');
  await capture("Guard");
  await setValue('[aria-label="Lower limit"]', -55);
  await setValue('[aria-label="Upper limit"]', -16);
  await setValue('[aria-label="Sensitivity"]', 9);
  await setValue('[aria-label="Delay"]', 5);
  await setValue('[aria-label="Speech response"]', "lower");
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
  await click('[title="Copy AI prompt"]');
  assert(prompt.includes("ONDA_DEVICE"));
  await press("Dry run");
  await check("document.body.innerText.includes('Dry run ·')");
  await press("Close");
  await press("New rule");
  await setValue('input[placeholder="Rule name"]', "Local script");
  await capture("Python");
  await press("Save");
  await press("Close");
  await js("void(window.confirm=()=>true)");
  await click("section:first-of-type .row:nth-child(3) button:nth-of-type(2)");
  await check("document.body.innerText.includes('exit 0 Event test')");
  await click("[aria-label=Automations]");
  wc.send("action", "stop", "");
  await check(
    'document.querySelector("[aria-label=Automations]").ariaChecked==="false"',
  );
  await menu(2);
  await capture("Preferences");
  await press("Check for updates");
  await check('document.body.innerText.includes("Up to date")');
  await click("[aria-label=connection]");
  await setValue("[aria-label=Threshold]", 35);
  const backup = path.join(
    app.getPath("temp"),
    "onda-" + process.pid + ".json",
  );
  const download = new Promise((resolve, reject) =>
    wc.session.once("will-download", (_, item) => {
      item.setSavePath(backup);
      item.once("done", (_, status) =>
        status === "completed" ? resolve() : reject(Error(status)),
      );
    }),
  );
  await press("Export");
  await download;
  const payload = JSON.parse(fs.readFileSync(backup, "utf8"));
  fs.unlinkSync(backup);
  assert.equal(payload.threshold, 35);
  assert.deepEqual(payload.zone, [-55, -16]);
  assert.equal(payload.rules.length, 2);
  await setValue("[aria-label=Threshold]", 20);
  await js(
    "(()=>{let el=document.querySelector('input[type=file]'), dt=new DataTransfer();dt.items.add(new File([" +
      JSON.stringify(JSON.stringify(payload)) +
      "],'backup.json'));el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}))})()",
  );
  await check('document.querySelector("[aria-label=Threshold]").value==="35"');
  console.log(
    "PASS rule preview, AI prompt IPC, Python script, stop, update UI, notifications, export and import",
  );
  await menu(3);
  await capture("Diagnostics");
  await press("Refresh");
  await press("Restart service");
  assert(windowOps.includes("restart"));
  await menu(4);
  await capture("Setup");
  await press("Done");
  await check("document.querySelector('h2').innerText==='Bluetooth'");
  await nav(1);
  await menu(2);
  await click('[aria-label="Back"]');
  await check("!!document.querySelector('.eq')");
  await shortcut("1");
  await check("document.querySelector('h2').innerText==='Bluetooth'");
  win.setSize(570, 500);
  for (const i of [0, 1]) {
    await nav(i);
    await fits();
  }
  for (const i of [1, 2, 3, 4]) {
    await menu(i);
    await fits();
  }
  await menu(6);
  assert(windowOps.includes("quit"));
  console.log(
    "PASS navigation, restart and quit IPC, preferences, small window and rules",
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
