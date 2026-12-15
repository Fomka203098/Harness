#!/bin/bash
set -eu
root="$(cd -- "$(dirname -- "$0")" && pwd -P)"
cd "$root"
if [ ! -x node_modules/electron/dist/electron ]; then
  npm ci --no-audit --no-fund
  node_modules/.bin/electron --version
fi
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p outputs "$apps"
cat > outputs/harness.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=Harness
Comment=Локальные проекты и чаты с ИИ
Exec="$root/node_modules/electron/dist/electron" --class=Harness --name=Harness "$root"
Path=$root
Icon=$root/src/icon.png
Terminal=false
StartupWMClass=Harness
Categories=Development;
DESKTOP
chmod +x outputs/harness.desktop
install -m 755 outputs/harness.desktop "$apps/harness.desktop"
if command -v update-desktop-database >/dev/null; then update-desktop-database "$apps"; fi
