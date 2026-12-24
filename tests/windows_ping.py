"""Use only the temporary extracted package on a Windows CI runner."""
import json, struct, subprocess, tempfile, zipfile
from pathlib import Path

with tempfile.TemporaryDirectory() as d:
    with zipfile.ZipFile('release/VideoStreamDownloader-1.8.0-Full-Win64.zip') as z:
        z.extractall(d)
    path=Path(d)/'Windows'
    origin='chrome-extension://'+'a'*32+'/'
    (path/'com.vsd.downloader.json').write_text(json.dumps({'allowed_origins':[origin]}))
    for name in ('ffmpeg.exe','ffprobe.exe'):
        subprocess.run([path/name,'-version'],check=True,stdout=subprocess.DEVNULL)
    msg=b'{"action":"ping"}'
    result=subprocess.run([path/'Companion.exe',origin,'--parent-window=0'],
        input=struct.pack('<I',len(msg))+msg,capture_output=True,timeout=40)
    assert result.returncode==0, (result.returncode,result.stderr)
    length=struct.unpack('<I',result.stdout[:4])[0]
    assert length==len(result.stdout)-4
    assert json.loads(result.stdout[4:])==dict(ok=True,progress=True,turbo=True,multi=True)
    print('Win64 portable host, native ping, FFmpeg and FFprobe OK')
