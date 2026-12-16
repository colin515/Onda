# Onda 2.1.0

Bluetooth and audio controls for Linux Mint 22.x Cinnamon on amd64. Onda uses BlueZ, PipeWire, WirePlumber and a per-user service. Its Electron window uses desktop decorations and reads the GTK 3 background, selection colour, text and font from the desktop. Theme changes apply while Onda is open. If GTK provides no named colours, Onda falls back to its own palette and the system light or dark appearance. Use Ctrl+1 and Ctrl+2 for Bluetooth and Audio, and Ctrl+F to search devices. Version 2 removes 3D previews, mouse remapping, the radial overlay and the uinput rule. Bluetooth mice still appear in the device list. Onda installs a tray icon and no Cinnamon applets.

## Install

Download [onda_2.1.0_amd64.deb](https://github.com/colin515/Onda/releases/download/v2.1.0/onda_2.1.0_amd64.deb) and SHA256SUMS from the same release. A private repository requires access. Quit the old Onda from the tray before upgrading. In the download folder run

```sh
sha256sum -c SHA256SUMS
sudo apt install ./onda_2.1.0_amd64.deb && systemctl --user daemon-reload && systemctl --user restart onda-daemon && onda
```

Alternatively run `./packaging/install.sh` from a checkout. It prefers a local build and otherwise downloads and verifies the release using an authenticated GitHub CLI for a private repository. The menu launcher starts the service. Disable the Onda entry in Startup Applications to stop the tray launching at login. If you previously enabled Onda 1 mouse integration, remove input group membership only if no other software needs it. The installer leaves account memberships alone.

## Bluetooth

Select an adapter, turn on Bluetooth and scan. Scans stop after 45 seconds. Try Classic only if a headset is listed twice or pairing fails. Check the device name, address and any confirmation number before approving. Onda registers an Agent1 on the system bus and asks BlueZ to use it by default while the client is connected. Desktop policy and other agents may retain incoming requests. Trusted devices and some connection types need no confirmation. Menu → Diagnostics shows registration status and session history.

Select a device to rename it or adjust trust, reconnect, audio routing, quick actions and listening preferences. Use stars and the arrows in details to reorder favourites. A manual disconnect disables automatic reconnect. Available profiles, codec selection and battery readings depend on the device and audio server. A preferred mode can play a tone on connection. Adaptive is the headset's own mode. Onda does not infer ANC from room noise. Nothing Ear (a) uses NT Link over RFCOMM and AirPods Pro uses an unofficial AAP implementation. Some models and firmware reject modes, including Adaptive or Off. Jabra Evolve 65 uses system profiles. These controls need testing on each physical headset.

## Audio

Switch output, microphone and playback volumes. Changing output moves existing application streams. The microphone test reads the default input for up to eight seconds. Bass boost and the ten-band equalizer create a temporary stereo output. Large boosts can clip. For missing audio after an external route change, select the output again or restart processing in Diagnostics.

### Audio Guard · Pre-beta

Guard is opt-in and can keep listening with the window closed. Select a headset under Conversation settings before enabling it for automatic transparency. The default keeps listening modes unchanged. Manual mode controls for a selected headset lock while Guard runs. The earbuds may play confirmation sounds. Onda cannot suppress those reliably.

Speech detection runs locally on an echo-cancelled mono input using Silero VAD. Audio samples stay in memory. The dBFS range is a loudness filter, not a distance measurement. Guard cannot determine who is being addressed. It can miss speech or respond to a TV or other people. Tune the level range, minimum speech duration and quiet delay. Guard tries to pause identifiable playing MPRIS players and resumes only matching paused tracks. Some browsers may not report track changes. If no player can be paused or you select lower volume, Guard reduces the current output setting to 28% of its prior value and restores it unless adjusted manually. When only some players respond, other streams can continue.

Optional passive learning adds 32 ms to the minimum speech duration after an observed manual resume within four seconds, up to 320 ms extra. This heuristic stores only the adjustment. It uses no voice identification, calibration or reports. Reset it under Conversation settings. Disable Guard to end its microphone capture.

## Automations

Open Menu → Automations. Choose an example or new rule, select a trigger, optional device filter and action. Saving disables that rule. Enable the rule and the master switch to run automatically. Service start includes logins when the daemon starts then. Connected devices present at startup count as connections. Other events include disconnection, low battery, speech, quiet and output changes. Repeated automatic runs of the same rule are suppressed for five seconds. Use Preferences to set battery and notification thresholds and export or import settings. Backups contain device identifiers and code. Imports disable Guard and all rules and clear preferred modes.

Dry run previews the event and action without executing code. Test runs the action immediately, even with automatic triggers disabled. Stop cancels the current job. Stop all also disables automatic triggers. The in-memory activity list retains up to 80 entries including abbreviated script output.

Custom Python runs as your Linux account with file, process and network access. Review scripts carefully. The 30-second timeout and process group cancellation do not sandbox code, undo actions or stop deliberately detached processes. Scripts use Python 3.12 in isolated mode with no interactive input. A small AI prompt button copies instructions for a coding assistant. The environment contains ONDA_EVENT (test on manual runs), ONDA_TRIGGER and ONDA_DEVICE (a JSON object, possibly empty). Treat device names as untrusted. Example script

```python
import json, os
device = json.loads(os.environ["ONDA_DEVICE"])
print(os.environ["ONDA_EVENT"], device.get("name", "No device"))
```

Onda checks for releases via the GitHub CLI on launch and on demand. Automatic checks need repository access. The tray can select an output, show headphone battery, toggle Guard or stop automations. Quit closes the interface. Background features continue in the service. Turn them off first or stop the user service.

## Build and test

Use Node 24, Python 3.12 with pip and venv, npm, dpkg-deb and the desktop dependencies in packaging/build-deb.sh.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r <(grep -v '^silero-vad' daemon/requirements.txt)
python3 -m pip install --no-deps silero-vad==6.3
npm ci
npx tsc --noEmit
python3 -m py_compile daemon/*.py
npm test
./packaging/build-deb.sh
```

Start daemon/onda_daemon.py using the virtual environment and run npm start in a second terminal. The client authenticates to 127.0.0.1:8765 via a per-session HMAC challenge. Settings are in ~/.config/onda/settings.json by default. For UI regression tests use a disposable desktop and fresh XDG_CONFIG_HOME and XDG_RUNTIME_DIR, with ONDA_SIM=1 and ONDA_DESKTOP_TEST=1 in both terminals. Start python3 tests/devices.py instead of the daemon and run npx electron tests/desktop.cjs. The fixture is excluded from the installer. The release workflow tests the installed package in an isolated Ubuntu 24.04 VM with X11, virtual audio and synthetic speech. It verifies the published download against that package. This does not verify physical Bluetooth pairing, earbud tones or speech recognition accuracy in a room.

Use `systemctl --user status onda-daemon`, `journalctl --user -u onda-daemon`, `pactl info` and `wpctl status` to troubleshoot. To remove Onda, quit, run `systemctl --user disable --now onda-daemon` and `sudo apt purge onda`. Preferences remain in the home directory.

## Licensing

MIT. Third-party notices ship in /usr/share/doc/onda, Electron's license files and Python package metadata. Protocol references include [BlueZ Agent1](https://bluez.readthedocs.io/en/latest/agent-api/), [NT Link](https://github.com/ncr/omarchy-headphones/blob/main/PROTOCOL.md), [AAP](https://github.com/olegoonline/airpods-pro-linux), [PipeWire filters](https://docs.pipewire.org/page_module_filter_chain.html) and [Silero VAD](https://github.com/snakers4/silero-vad). Onda is independent of the hardware vendors.
