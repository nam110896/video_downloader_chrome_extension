import io,os,sys,struct,json,tempfile,subprocess,unittest
from pathlib import Path
from unittest.mock import patch,MagicMock
from urllib.parse import urlsplit
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'companion'))
os.environ['QT_QPA_PLATFORM']='offscreen'
import engine as e,main
from PySide6.QtWidgets import QApplication

class Tests(unittest.TestCase):
    def test_native(self):
        app=QApplication.instance() or QApplication([])
        msg=dict(action='download',url='https://example.org/master.m3u8',type='hls',quality='0')
        b=json.dumps(msg).encode()
        self.assertEqual(main.receive(io.BytesIO(struct.pack('<I',len(b))+b)),msg)
        with self.assertRaises(ValueError):
            main.receive(io.BytesIO(struct.pack('<I',40000)))
        w=main.Window(msg);w.show();app.processEvents();w.close()
        pipe=io.BytesIO(); w=main.Window(msg,pipe);w.publish("downloading",70);w.publish("merging",96);w.close();pipe.seek(0)
        for state in ["downloading","merging","cancelled"]:
            size=struct.unpack("<I",pipe.read(4))[0]
            self.assertEqual(json.loads(pipe.read(size))["state"],state)

    def test_errors(self):
        for url in ('http://127.0.0.1/a','http://[::1]/','file:///etc/hosts','https://10.0.0.1'):
            with self.assertRaises(e.Problem):
                e.target(url)
        with patch.object(e,'target',return_value=(urlsplit('https://example.org'),443,'8.8.8.8')),patch.object(e.http,'HTTPSConnection') as conn,patch.object(e.time,'sleep'):
            r=conn.return_value.getresponse.return_value
            for code in [401,403,404,302]:
                r.status=code
                with self.assertRaisesRegex(e.Problem,str(code)):
                    e.get('test')
            for error in (TimeoutError(),ConnectionError()):
                conn.return_value.request.side_effect=error
                with self.assertRaises(e.Problem):
                    e.get('test')
        with patch.object(e,'get',return_value=b'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128'):
            with self.assertRaises(e.Problem):
                e.hls('https://example.org','0')
        with patch.object(e,'get',return_value=b'<MPD><ContentProtection/></MPD>'):
            with self.assertRaises(e.Problem):
                e.dash('https://example.org','0')

    def test_live_diagnostic(self):
        events=[]
        with tempfile.TemporaryDirectory() as d:
            job=dict(type='hls',url='https://fixture.invalid/private.m3u8?token=secret',quality='0')
            with patch.object(e,'target',return_value=(urlsplit(job['url']),443,'8.8.8.8')),patch.object(e.http,'HTTPSConnection') as conn:
                response=conn.return_value.getresponse.return_value
                response.status=403
                with self.assertRaisesRegex(e.Problem,'HTTP 403'):
                    e.save(job,Path(d)/'new.mp4',lambda *a:None,lambda:False,events.append)
        self.assertEqual(events,[dict(stage='playlist',status=403,code='unknown')])
        self.assertNotIn('secret',str(events))

    def test_files(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder)
            def read(url,*args):
                return (d/Path(urlsplit(url).path).name).read_bytes()
            for kind,fmt,f in [('hls','hls','a.m3u8'),('dash','dash','a.mpd')]:
                # Synthetic silent color frames. Audio uses digital silence.
                subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=s=160x90:d=3','-f','lavfi','-i','anullsrc=d=3','-c:v','libx264','-g','25','-c:a','aac','-f',fmt,'-hls_time','1','-seg_duration','1',f],cwd=d,check=True)
                if kind=='hls':
                    (d/'master.m3u8').write_text('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200000\na.m3u8\n')
                    f='master.m3u8'
                job=dict(type=kind,url='https://example.org/'+f,quality='0')
                dest=d/('Phim thử '+kind+'.mp4')
                with patch.object(e,'get',side_effect=read):
                    with self.assertRaisesRegex(e.Problem,'Đã hủy'):
                        e.save(job,dest,lambda *a:None,lambda:True)
                    self.assertFalse(dest.exists())
                    e.save(job,dest,lambda *a:None,lambda:False)
                    info=json.loads(subprocess.check_output(['ffprobe','-loglevel','error','-of','json','-show_entries','stream=codec_type:format=duration',str(dest)]))
                    self.assertEqual({s['codec_type'] for s in info['streams']},{'audio','video'})
                    self.assertAlmostEqual(float(info['format']['duration']),3,delta=.15)
                    print(kind,info)
if __name__=='__main__':
    unittest.main()
