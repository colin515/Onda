#!/usr/bin/env bash
set -euo pipefail
if (( EUID == 0 )); then echo 'Run as your normal desktop user. sudo is used for apt.' >&2; exit 1; fi
[[ $(dpkg --print-architecture) == amd64 ]] || { echo 'Onda requires amd64.' >&2; exit 1; }
source /etc/os-release
[[ ${UBUNTU_CODENAME:-} == noble || ${VERSION_CODENAME:-} == noble ]] || { echo 'This build targets Mint 22.x or Ubuntu 24.04.' >&2; exit 1; }
name=onda_1.0.1_amd64.deb
dir=$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [[ -f "$PWD/$name" ]]; then
  file="$PWD/$name"
elif [[ -f "$dir/../dist/$name" ]]; then
  file="$dir/../dist/$name"
elif [[ -f "$dir/$name" ]]; then
  file="$dir/$name"
else
  cd "$tmp"
  base=https://github.com/colin515/Onda/releases/download/v1.0.1
  if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
    gh release download v1.0.1 -R colin515/Onda -p "$name" -p SHA256SUMS
  else
    for item in "$name" SHA256SUMS; do curl --proto '=https' --proto-redir '=https' -fsSL "$base/$item" -o "$item"; done
  fi
  sha256sum -c SHA256SUMS
  file="$tmp/$name"
fi
[[ $(dpkg-deb -f "$file" Package) == onda && $(dpkg-deb -f "$file" Version) == 1.0.1 ]]
sudo apt install -y "$file"
systemctl --user daemon-reload
systemctl --user enable --now onda-daemon.service
systemctl --user restart onda-daemon.service
if [[ ${1:-} == --enable-mouse ]]; then
  sudo usermod -aG input "$(id -un)"
  sudo modprobe uinput
  sudo udevadm control --reload-rules
  sudo udevadm trigger --subsystem-match=misc --sysname-match=uinput
  echo 'Sign out and back in to activate mouse access.'
fi
echo 'Onda installed. Open it from the application menu.'
