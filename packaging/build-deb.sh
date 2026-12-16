#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 022
export SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH:-1797379200}
[[ $(uname -m) == x86_64 ]]
python3 -c 'import sys; assert sys.version_info[:2]==(3,12), "Build with Python 3.12"'
python3 -m py_compile daemon/*.py
npm run build
# Electron 42+ downloads its platform archive on first use.
node -e "require('electron')"
mkdir -p dist build
root=$(mktemp -d "$PWD/build/deb.XXXXXX")
trap 'rm -rf "$root"' EXIT
pkg="$root/opt/onda"
app="$pkg/resources/app"
doc="$root/usr/share/doc/onda"
mkdir -p "$pkg" "$doc" "$root/DEBIAN" "$root/usr/bin" "$pkg/daemon"
cp -a node_modules/electron/dist/. "$pkg/"
mv "$pkg/electron" "$pkg/onda"
chmod 4755 "$pkg/chrome-sandbox"
rm -f "$pkg/resources/default_app.asar"
mkdir -p "$app/build" "$app/packaging"
cp -r build/{electron,ui} "$app/build/"
cp package.json "$app/"
cp packaging/onda.png "$app/packaging/"
cp daemon/*.py "$pkg/daemon/"
cp LICENSE "$doc/copyright"
cp README.md packaging/install.sh "$doc/"
install -Dm644 packaging/onda.desktop "$root/usr/share/applications/onda.desktop"
install -Dm644 packaging/onda-autostart.desktop "$root/etc/xdg/autostart/onda.desktop"
install -Dm644 packaging/onda-daemon.service "$root/usr/lib/systemd/user/onda-daemon.service"
install -Dm644 packaging/99-onda-uinput.rules "$root/usr/lib/udev/rules.d/99-onda-uinput.rules"
install -Dm644 packaging/onda.png "$root/usr/share/icons/hicolor/256x256/apps/onda.png"
echo /etc/xdg/autostart/onda.desktop > "$root/DEBIAN/conffiles"
cat > "$root/usr/bin/onda" <<'LAUNCH'
#!/bin/sh
systemctl --user daemon-reload
systemctl --user start onda-daemon.service
exec /opt/onda/onda "$@"
LAUNCH
chmod 755 "$root/usr/bin/onda"
# Use Mint's evdev extension, ship wheels for the matching CPython ABI.
python3 -m pip install --disable-pip-version-check --no-compile --target "$pkg/python" --only-binary=:all: --no-deps \
  $(grep -vE '^(evdev|silero-vad)' daemon/requirements.txt) flatbuffers==25.2.10 protobuf==5.29.5 packaging==25.0
python3 -m pip install --disable-pip-version-check --no-compile --target "$root/model" --only-binary=:all: --no-deps "$(grep '^silero-vad' daemon/requirements.txt)"
cp "$root"/model/silero_vad/data/silero_vad_16k_op15.onnx "$pkg/daemon/"
cp "$root"/model/silero_vad-*.dist-info/licenses/LICENSE "$doc/Silero-LICENSE"
rm -rf "$root/model" "$pkg/python/bin"
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$pkg/python:$pkg/daemon" python3 -c 'from audio_guard import Voice; assert Voice().measure(bytes(1024))[0] == -90'
node - "$doc" <<'JS'
const fs=require('fs')
let text=''
for(const [dir,meta] of Object.entries(require('./package-lock.json').packages)){
 if(!dir||meta.dev||!fs.existsSync(dir))continue
 const file=fs.readdirSync(dir).find(n=>/^licen[sc]e(\.|$)/i.test(n))
 if(file) text+=dir+' '+meta.version+'\n'+fs.readFileSync(dir+'/'+file,'utf8')+'\n\n'
}
fs.writeFileSync(process.argv[2]+'/frontend-licenses',text)
JS
cat > "$root/DEBIAN/control" <<META
Package: onda
Version: 1.1.0
Architecture: amd64
Section: sound
Priority: optional
Maintainer: Onda contributors <266505502+colin515@users.noreply.github.com>
Installed-Size: $(du -sk "$root" | cut -f1)
Depends: python3.12, python3-evdev, bluez, pipewire, pipewire-pulse, wireplumber, libspa-0.2-modules, libspa-0.2-bluetooth, pulseaudio-utils, playerctl, xdotool, systemd, udev, libasound2t64, libatk-bridge2.0-0t64, libgtk-3-0t64, libnss3, libgbm1, libxss1, libxtst6, libnotify4, libgomp1, libdrm2, libxkbcommon0, libx11-xcb1
Recommends: libayatana-appindicator3-1
Description: Onda Bluetooth portal and desktop audio controls
 Bluetooth and headset settings, PipeWire audio processing, local voice
 detection and programmable mouse gestures for Linux Mint 22.
META
( cd "$root" && find opt usr etc -type f -print0 | sort -z | xargs -0 md5sum >DEBIAN/md5sums )
name=onda_1.1.0_amd64.deb
dpkg-deb --root-owner-group -Zxz -z4 --threads-max=3 --build "$root" "dist/$name"
[[ $(dpkg-deb -f "dist/$name" Package) == onda ]]
[[ $(dpkg-deb -f "dist/$name" Architecture) == amd64 ]]
( cd dist && sha256sum "$name" >SHA256SUMS && sha256sum -c SHA256SUMS )
