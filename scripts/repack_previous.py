"""Build Full Win64 by reusing a user-provided VSD runtime ZIP.
No network or dependency install; the existing launcher loads updated Python.
Usage: python scripts/repack_previous.py /path/to/VideoStreamDownloader-1.11.1-Full-Win64.zip
"""
from pathlib import Path, PurePosixPath
import json, shutil, sys, zipfile, hashlib

ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / "extension/manifest.json").read_text())["version"]
OUT = ROOT / "release"
NEEDED = {
    "Windows/Companion.exe", "Windows/python312.dll", "Windows/python312.zip",
    "Windows/python312._pth", "Windows/ffmpeg.exe", "Windows/ffprobe.exe",
    "Windows/PySide6/plugins/platforms/qwindows.dll", "Windows/defusedxml/__init__.py",
}
UPDATED = {"Windows/main.py", "Windows/engine.py"}
source = Path(sys.argv[1]).resolve()
OUT.mkdir(exist_ok=True)
full = OUT / f"VideoStreamDownloader-{VERSION}-Full-Win64.zip"
chrome = OUT / f"VideoStreamDownloader-{VERSION}-Chrome.zip"
assert source not in {full, chrome}, "Input must be the prior package, not the output."
def common(z):
    for p in sorted((ROOT / "extension").rglob("*")):
        if p.is_file():
            z.write(p, p.relative_to(ROOT).as_posix())
    for name in ("README.md", "HUONG-DAN.txt", "TEST-REPORT.md"):
        z.write(ROOT / name, name)
    z.write(ROOT / "releases" / f"v{VERSION}.md", f"v{VERSION}.md")
with zipfile.ZipFile(source) as old:
    assert old.testzip() is None, "Input ZIP failed integrity check"
    assert NEEDED <= set(old.namelist()), "Input is missing runtime"
    with zipfile.ZipFile(full, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=3) as z:
        for info in old.infolist():
            name = info.filename
            parts = PurePosixPath(name).parts
            if not parts or parts[0] != "Windows" or info.is_dir() or name in UPDATED:
                continue
            if ".." in parts or "\\" in name or name.endswith(".pyc") or "__pycache__" in parts:
                raise ValueError("Unexpected path in runtime ZIP")
            if name.endswith("/com.vsd.downloader.json"):
                continue  # Never include a machine-specific native-messaging registration.
            with old.open(info) as src, z.open(name, "w") as dst:
                shutil.copyfileobj(src, dst)
        for name in UPDATED:
            z.write(ROOT / "companion" / Path(name).name, name)
        common(z)
with zipfile.ZipFile(chrome, "w", compression=zipfile.ZIP_DEFLATED) as z:
    common(z)
for p in (full, chrome):
    with zipfile.ZipFile(p) as z:
        assert z.testzip() is None, p
        assert json.loads(z.read("extension/manifest.json"))["version"] == VERSION
        if p == full:
            assert NEEDED <= set(z.namelist())
            assert z.read("Windows/main.py") == (ROOT / "companion/main.py").read_bytes()
            assert z.read("Windows/engine.py") == (ROOT / "companion/engine.py").read_bytes()
    with p.open("rb") as f:
        print(hashlib.file_digest(f, "sha256").hexdigest(), p.name, p.stat().st_size)
