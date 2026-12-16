#!/usr/bin/env bash
# Run in the disposable CI VM with its own X11 display and audio session.
set -euo pipefail
export PYTHONPATH=/opt/onda/python
export XDG_CONFIG_HOME="$XDG_RUNTIME_DIR/config"
mkdir -p "$XDG_CONFIG_HOME"
if [[ -e /opt/onda/resources/app/packaging/theme.py ]]; then
  for appearance in Adwaita Adwaita:dark; do
    GTK_THEME="$appearance" /usr/bin/python3 -IB /opt/onda/resources/app/packaging/theme.py --once |
      /usr/bin/python3 -c 'import json,sys; p=json.load(sys.stdin); assert all(k in p for k in ("bg","accent","text","font")); print("PASS GTK",p)'
  done
fi
pipewire >pw.log 2>&1 &
wireplumber >wp.log 2>&1 &
pipewire-pulse >pulse.log 2>&1 &
trap 'tail -n 40 daemon.log ui.log pw.log wp.log || true; jobs -pr | xargs -r kill || true' EXIT
for i in {1..25}; do pactl info >/dev/null 2>&1 && break; sleep .2; done
pactl load-module module-null-sink sink_name=studio
pactl load-module module-null-sink sink_name=voice
sleep 1
pactl set-default-sink studio
pactl set-default-source voice.monitor
pactl list short sinks
/usr/bin/python3.12 "${ONDA_SERVICE:-/opt/onda/daemon/onda_daemon.py}" >daemon.log 2>&1 &
daemon=$!
sleep 1
/opt/onda/onda --enable-logging >ui.log 2>&1 &
ui=$!
for i in {1..30}; do xdotool search --onlyvisible --name '^Onda$' >/dev/null && break; sleep .4; done
xdotool search --onlyvisible --name '^Onda$' getwindowgeometry
kill -0 "$ui"
echo "PASS packaged app opened on X11"
timeout 120 /usr/bin/python3.12 -u tests/installed.py
if grep -qE 'TypeError:|Uncaught Error|ReferenceError:' ui.log; then exit 1; fi
kill -TERM "$daemon"
wait "$daemon"
test "$(pactl get-default-sink)" = studio
echo "PASS clean service shutdown and output restored"
