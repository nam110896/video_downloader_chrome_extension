"""Use only the temporary extracted package on a Windows CI runner."""
import json, struct, subprocess, tempfile, winreg, zipfile
from pathlib import Path

with tempfile.TemporaryDirectory() as d:
    with zipfile.ZipFile('release/VideoStreamDownloader-1.13.0-Full-Win64.zip') as z:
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
    assert json.loads(result.stdout[4:])==dict(ok=True,progress=True,turbo=True,multi=True,control=True,videoOnly=True,join=True,version='1.13.0')
    # One-button setup, without a window.
    subprocess.run([path/'Companion.exe','--connect'],check=True,timeout=40)
    key='Software\\Google\\Chrome\\NativeMessagingHosts\\com.vsd.downloader'
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key) as k:
        config=json.loads(Path(winreg.QueryValueEx(k,'')[0]).read_text('utf8'))
    winreg.DeleteKey(winreg.HKEY_CURRENT_USER,key)
    assert Path(config['path']).samefile(path/'Companion.exe'),config
    origin,=config['allowed_origins']
    # The pipe stays open, as in Chrome. A failed task must still end the process.
    msg=json.dumps(dict(action='download',url='https://example.invalid/a.m3u8',type='hls',quality='auto',title='Test')).encode()
    p=subprocess.Popen([path/'Companion.exe',origin,'--parent-window=0'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
    try:
        p.stdin.write(struct.pack('<I',len(msg))+msg);p.stdin.flush()
        assert p.wait(60)==0,p.returncode
        assert b'"state": "failed"' in p.stdout.read()
    finally:
        p.kill();p.stdin.close()
    print('Win64 portable host, setup, native ping, failed task, FFmpeg and FFprobe OK')
