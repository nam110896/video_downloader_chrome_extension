#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [[ -z "${RUNTIME_CACHE:-}" ]]; then
  RUNTIME_CACHE="$tmp/download"
  mkdir -p "$RUNTIME_CACHE"
  (
    cd "$RUNTIME_CACHE"
    curl --retry 3 -fsSL https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip -o python.zip
    python -m pip download --platform win_amd64 --python-version 312 --only-binary=:all: PySide6-Essentials==6.8.3 defusedxml==0.7.1 imageio-ffmpeg==0.8.2
    npm pack --ignore-scripts @ffprobe-installer/win32-x64@5.1.0
  )
fi
mkdir -p "$tmp/input" "$tmp/app/Windows" release
while read -r hash name; do cp "$RUNTIME_CACHE/$name" "$tmp/input/"; done < scripts/runtime.sha256
(cd "$tmp/input" && sha256sum -c "$root/scripts/runtime.sha256")
cp -r extension companion tests README.md AUDIT.md package.json package-lock.json eslint.config.mjs "$tmp/app/"
cp -r Windows/licenses "$tmp/app/Windows/"
cd "$tmp/app"
python -m ziglang cc -target x86_64-windows-gnu -municode -Wl,--subsystem,windows -Os -s companion/launcher.c -lshell32 -luser32 -o Windows/Companion.exe
python companion/portable.py "$tmp/input"
for file in Companion.exe ffmpeg.exe ffprobe.exe python312.dll PySide6/plugins/platforms/qwindows.dll; do test -s "Windows/$file"; done
zip -q -r "$tmp/VideoStreamDownloader-1.3.0-Chrome.zip" extension README.md AUDIT.md
zip -q -1 -r "$tmp/VideoStreamDownloader-1.3.0-Full-Win64.zip" extension README.md AUDIT.md package.json package-lock.json eslint.config.mjs tests companion Windows -x '*__pycache__*' '*.pyc'
for file in "$tmp"/*.zip; do unzip -tq "$file"; done
cd "$root/release"
cp "$tmp"/*.zip .
cp ../releases/v1.3.0.md .
sha256sum VideoStreamDownloader-1.3.0-{Chrome,Full-Win64}.zip > SHA256SUMS.txt
