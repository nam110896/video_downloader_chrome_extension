"""Optional PyInstaller Windows build. Run on Windows with Python 3.12."""
import os,subprocess,sys
from pathlib import Path
if os.name!='nt':
    raise SystemExit('Build this edition on Windows.')
os.chdir(Path(__file__).parent)
args=[sys.executable,'-m','PyInstaller','--clean','--noconfirm','--onedir','--windowed','--name','Companion']
for name in ('ffmpeg.exe','ffprobe.exe'):
    f=Path('../Windows')/name
    if not f.is_file():
        raise SystemExit('Missing '+name)
    args+=['--add-binary',str(f)+';.']
subprocess.run(args+['main.py'],check=True)
