# Onda

A Linux Mint 22.x desktop studio for Bluetooth audio, headset controls and mouse gestures. Version 1.1.0 targets **amd64, Cinnamon on X11, PipeWire with WirePlumber and BlueZ**. The package ships Electron, the UI, a Python 3.12 user service, ONNX Runtime and a Silero VAD model. Mint supplies evdev and the desktop services.

## Install

From a directory containing the downloaded installer, run

```sh
sudo apt install ./onda_1.1.0_amd64.deb && onda
```

Open Onda from the menu on subsequent launches. The launcher starts the user service. Onda also starts in the tray on login. To turn that off, disable Onda in Startup Applications. To enable the service independently, run `systemctl --user enable --now onda-daemon`. Closing the window hides it. Quit from the tray or with the power button in the top bar. Audio Guard can keep running in the background. Turn it off under Audio & Guard to stop listening.

From a clone, `./packaging/install.sh` installs the local build in dist when present. Otherwise it downloads version 1.1.0 and verifies SHA256SUMS. For a private GitHub release it requires a signed-in GitHub CLI with repository access.

### Mouse permissions

Mouse remapping is off by default. The optional `./packaging/install.sh --enable-mouse` adds the current user to the input group, loads uinput and reloads udev rules. Log out and in again. This grants broad access to input events including other keyboards and to synthesizing input. Use only on a trusted account. For an installed package without a checkout, use `bash /usr/share/doc/onda/install.sh --enable-mouse` with the installer nearby or grant equivalent permissions through your administrator.

Select a physical mouse and turn on remapping. A tap on a wheel binding preserves the click. Hold for 360 ms, move in one of eight directions and release. Return within 24 pixels of the centre to cancel. Primary click stays mapped. Media commands use playerctl. Desktop shortcuts use xdotool and require X11. The pointer is released when the UI disconnects. If necessary, use a keyboard to run `systemctl --user stop onda-daemon`.

## Listening

- In Bluetooth, enable the adapter, scan, pair, and approve any prompts in your desktop Bluetooth agent. Classic discovery requests BR/EDR for dual-mode devices. Click a device name to trust, forget or change a device. Scans expire after 45 seconds. For paired and trusted headsets you can opt into reconnect on the Headphones page. Manual disconnect disables that preference.
- When disconnected, the studio previews four original procedural models. Drag to orbit and click the Jabra microphone to pivot it. With a connected headset, only reported battery data appears. A dash indicates missing telemetry.
- Nothing Ear (a) uses NT Link on RFCOMM 15. AirPods Pro uses AAP on L2CAP PSM 0x1001. These unofficial controls depend on firmware, Bluetooth permissions and kernel support. A device may connect for music without exposing its control channel. Jabra Evolve 65 uses the audio profiles exposed by PipeWire. Profiles and codecs depend on the adapter and negotiated capabilities.
- Bass boost and the ten-band EQ route playback through a temporary stereo filter. Positive gains can clip. Start at low volume. After changing physical outputs, toggle processing to bind the graph to the new sink. Applications with explicit output routing may need manual selection of Onda Equalizer.
- Audio Guard is opt-in. It reads a local echo-cancelled mono source at 16 kHz. Speech probability and the selected dBFS range gate attenuation. The range is a proxy for proximity, not a distance measurement. Four qualifying frames trigger ducking. After 2.2 seconds without qualifying speech, the daemon restores previous levels unless manually changed. Choose a supported headset to temporarily switch ANC to transparency. The universal fallback ducks playback. Audio samples stay in memory and are never uploaded or saved. Microphone availability and WebRTC support are required.

## Build and test

Use Linux x86-64, Node 24 with npm, Python 3.12 with venv and pip, gcc, Linux input headers and dpkg-deb. The first build downloads dependencies. For Mint, install build prerequisites with `sudo apt install build-essential linux-libc-dev python3-dev python3-venv dpkg-dev` and use a Node 24 installation.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r <(grep -v '^silero-vad' daemon/requirements.txt)
python3 -m pip install --no-deps silero-vad==6.3
npm ci
npx tsc --noEmit
python3 -m py_compile daemon/*.py
npm test
npm run build
./packaging/build-deb.sh
(cd dist && sha256sum -c SHA256SUMS)
```

Development uses two terminals in the project directory. Run `.venv/bin/python daemon/onda_daemon.py` and `npm start` after building. Stop any installed instance first. The packaging script extracts only the ONNX model from the Silero wheel so PyTorch is unnecessary. The launcher uses the packaged Python modules under /opt/onda/python. The service listens only on 127.0.0.1 port 8765 and authenticates clients with an HMAC challenge using a per-session secret in the user runtime directory. The sandboxed renderer has no Node integration. Preferences live in ~/.config/onda/settings.json unless XDG_CONFIG_HOME overrides that path.

### Verification and troubleshooting

Tests cover packet framing, parsing, gate timing, ONNX inference, authenticated socket sessions, settings persistence, gesture timing, classic discovery and audio rollback. Physical devices require separate validation. On a Mint test machine verify adapter discovery, pairing prompts, media and headset profiles, reconnection after power cycling, battery values against the manufacturer's app, ANC restoration after speech, output restoration on service shutdown, and pointer release after quitting. This project has no affiliation with the hardware vendors.

Check `systemctl --user status onda-daemon`, `journalctl --user -u onda-daemon -b`, `pactl info` and `wpctl status`. A missing adapter can indicate a disabled BlueZ service or blocked radio. Restart the service after resolving device or audio errors.

To remove, quit the UI, then run `systemctl --user disable --now onda-daemon` and `sudo apt purge onda`. Preferences remain in your home directory. If you added input membership solely for this app, remove it with `sudo gpasswd -d "$USER" input` and sign out.

## References and licensing

Original code uses the MIT license. Third-party components retain their own licenses. See /usr/share/doc/onda, /opt/onda/LICENSE, /opt/onda/LICENSES.chromium.html and Python package metadata. Protocol and filter references include [NT Link packet notes](https://github.com/ncr/omarchy-headphones/blob/main/PROTOCOL.md), [AAP packet notes](https://github.com/olegoonline/airpods-pro-linux), [PipeWire filter chains](https://docs.pipewire.org/page_module_filter_chain.html), [echo cancellation](https://pipewire.pages.freedesktop.org/pipewire/page_module_echo_cancel.html) and [Silero VAD](https://github.com/snakers4/silero-vad).

## Version 1.1.0

Onda opens on Bluetooth. Select an adapter if you have more than one, then use **Scan devices**. Try **Classic only** for headsets that appear twice or fail to pair. Click a device name to see trust, profile, codec and pairing options. The main panel shows connected headphones and their reported battery levels. Choose **Device controls** to adjust that headset. Use the top bar to switch between Bluetooth, the headphone studio, mouse gestures and audio settings. Space Grotesk is bundled for offline use under the SIL Open Font License.

## Version 1.0.1

The studio shows a still render when WebGL 2 is unavailable. On supported desktops, drag to rotate the 3D models. When multiple devices are connected, the device selector and Guard preference work independently. Under Mouse, choose **Preview wheel** to inspect shortcuts without executing them. Press Escape or Done to return.

The release workflow installs the candidate on an isolated Ubuntu 24.04 runner. It opens the packaged Electron app on X11, exercises the daemon over its authenticated socket, measures ten test tones through PipeWire, injects synthesized speech into a virtual input and tests a virtual pointer if the kernel exposes uinput. It then downloads the published assets and compares the installer with the tested package. The separate installed-release workflow can repeat this on a published version. These tests require a disposable VM. Do not run the installed tests on a personal audio session.

For UI regression testing, start the daemon with isolated XDG_CONFIG_HOME and XDG_RUNTIME_DIR directories, then run `ONDA_DESKTOP_TEST=1 npx electron tests/desktop.cjs` with those same environment variables. The test edits mouse and audio preferences. It saves screenshots to build/screens. With `ONDA_FLAT=1` and Electron's `--disable-webgl` flag it checks the static previews.
