#!/bin/bash
# Makes the Screenwall app for the Mac in ~/Applications: a small AppleScript app with run-screenwall.sh inside.
# Make it again after moving this repo or Node, since the app keeps both their paths.
set -euo pipefail

MAC_FOLDER=$(cd "$(dirname "$0")" && pwd)
SCREENWALL_FOLDER=$(dirname "$MAC_FOLDER")
INSTALLED_APP="$HOME/Applications/Screenwall.app"
BUILD_FOLDER=$(mktemp -d)
APP="$BUILD_FOLDER/Screenwall.app"
trap 'rm -rf "$BUILD_FOLDER"' EXIT

main() {
  checkThatPageIsBuilt
  compileApp
  addHelper
  addIcon
  nameAndSignApp
  installApp
  echo "Made $INSTALLED_APP. Open it from Spotlight, or drag it to the Dock."
}

checkThatPageIsBuilt() {
  if [ ! -f "$SCREENWALL_FOLDER/dist/index.html" ]; then
    echo "Screenwall's page isn't built yet. Run \"npm run build\" first." >&2
    exit 1
  fi
}

# -s keeps the app open after it starts Screenwall, so that quitting it can stop Screenwall.
compileApp() {
  osacompile -s -o "$APP" "$MAC_FOLDER/Screenwall.applescript"
}

# The helper gets this Mac's paths, because an app doesn't get the PATH a terminal has.
addHelper() {
  local node helper
  node=$(command -v node) || { echo "Node isn't on the PATH." >&2; exit 1; }
  helper="$APP/Contents/Resources/run-screenwall.sh"
  sed -e "s|@NODE@|$node|" -e "s|@SCREENWALL_COMMAND@|$SCREENWALL_FOLDER/bin/screenwall.ts|" \
    "$MAC_FOLDER/run-screenwall.sh" >"$helper"
  chmod +x "$helper"
}

# Replaces the applet's own icon. Its asset catalog has to go too, or macOS keeps showing the old icon from it.
addIcon() {
  local drawing="$BUILD_FOLDER/icon.png"
  local iconset="$BUILD_FOLDER/Screenwall.iconset"
  swift "$MAC_FOLDER/draw-icon.swift" "$drawing"
  mkdir "$iconset"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$drawing" --out "$iconset/icon_${size}x${size}.png" >/dev/null
    sips -z $((size * 2)) $((size * 2)) "$drawing" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns -o "$APP/Contents/Resources/applet.icns" "$iconset"
  rm -f "$APP/Contents/Resources/Assets.car"
  plutil -remove CFBundleIconName "$APP/Contents/Info.plist" 2>/dev/null || true
}

nameAndSignApp() {
  plutil -replace CFBundleIdentifier -string dev.leo.screenwall "$APP/Contents/Info.plist"
  codesign --force --sign - "$APP"
}

installApp() {
  mkdir -p "$(dirname "$INSTALLED_APP")"
  rm -rf "$INSTALLED_APP"
  mv "$APP" "$INSTALLED_APP"
}

main
