"""Extract the portable runtime next to the compiled launcher."""
from pathlib import Path
import zipfile,tarfile,sys,shutil,re
src=Path(sys.argv[1])
dest=Path(__file__).resolve().parent.parent/'Windows'
dest.mkdir(exist_ok=True)
for pat in ['python.zip','PySide6*.whl','shiboken6*.whl','defusedxml*.whl','imageio_ffmpeg*.whl']:
    with zipfile.ZipFile(next(src.glob(pat))) as z:
        for n in z.namelist():
            if pat.startswith('imageio') and n.endswith('.exe'):
                (dest/'ffmpeg.exe').write_bytes(z.read(n))
            elif pat.startswith('PySide6') and not re.match(r'PySide6/(__.*\.py|Qt6(Core|Gui|Widgets)\.dll|Qt(Core|Gui|Widgets)\.pyd|plugins/platforms/qwindows\.dll|pyside6.abi3.dll|msvcp.*dll|vcruntime.*dll)$',n) and '.dist-info/' not in n:
                continue
            elif not n.endswith('.exe'):
                z.extract(n,dest)
with tarfile.open(next(src.glob('ffprobe*.tgz'))) as t:
    (dest/'ffprobe.exe').write_bytes(t.extractfile('package/ffprobe.exe').read())
for n in ['engine.py','main.py']:
    shutil.copy(Path(__file__).with_name(n),dest)
for dll in (dest/'PySide6').glob('msvcp*.dll'):
    shutil.copy(dll,dest)
