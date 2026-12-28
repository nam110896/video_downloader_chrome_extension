#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json, hashlib

root=Path(".")
version=json.loads((root/"extension/manifest.json").read_text(encoding="utf-8"))["version"]
out=root/"release"
out.mkdir(exist_ok=True)
package=out/f"VideoStreamDownloader-{version}-Chrome-Only.zip"
with ZipFile(package,"w",compression=ZIP_DEFLATED) as z:
    for p in sorted((root/"extension").rglob("*")):
        if p.is_file(): z.write(p,p.as_posix())
    for name in ["HUONG-DAN.txt","TEST-REPORT.md"]: z.write(name,name)
with ZipFile(package) as z:
    assert z.testzip() is None
    manifest=json.loads(z.read("extension/manifest.json"))
    assert manifest["version"]==version
    assert "nativeMessaging" not in manifest["permissions"]
    assert all(not n.lower().endswith((".exe",".dll",".py",".wasm")) for n in z.namelist())
(out/"SHA256SUMS.txt").write_text(hashlib.sha256(package.read_bytes()).hexdigest()+"  "+package.name+"\n")
(out/f"v{version}.md").write_bytes((root/"releases"/f"v{version}.md").read_bytes())
print(package)
PY
