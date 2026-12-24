import io,os,sys,struct,json,tempfile,subprocess,unittest,time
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

    def test_protection_marker_report(self):
        # Mock media bytes, not a downloaded third-party stream. The guard must still stop.
        files={
            'https://fixture.invalid/playlist.m3u8':b'#EXTM3U\n#EXTINF:1,\na.ts\n#EXTINF:1,\nb.ts\n#EXT-X-ENDLIST',
            'https://fixture.invalid/a.ts':b'clear fixture',
            'https://fixture.invalid/b.ts':b'fixture pssh',
        }
        with tempfile.TemporaryDirectory() as folder:
            dest=Path(folder)/'blocked.mp4'
            events=[]
            with patch.object(e,'get',side_effect=lambda url,*args:files[url]),patch.object(e,'run') as run:
                with self.assertRaisesRegex(e.ProtectionMarker,'2/2'):
                    e.save(dict(type='hls',url='https://fixture.invalid/playlist.m3u8',quality='auto'),dest,lambda *_:None,lambda:False,events.append)
            self.assertFalse(dest.exists())
            run.assert_not_called()
            self.assertEqual(events[-1],dict(stage='segment',status=0,code='protection_marker',markers=['pssh'],part=2,totalParts=2,stream=1))

    def test_one_click(self):
        app=QApplication.instance() or QApplication([])
        movie='Đấu Phá Thương Khung Phần 5-6 Tập 219 Thuyết Minh'
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder)
            for height,width in [(720,1280),(1080,1920)]:
                subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i',f'color=s={width}x{height}:r=2:d=1','-f','lavfi','-i','anullsrc=d=1','-c:v','libx264','-preset','ultrafast','-threads','2','-c:a','aac','-f','hls','-hls_time','1',str(d/f'{height}.m3u8')],check=True)
            (d/'master.m3u8').write_text('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080\n1080.m3u8\n')
            def read(url,*args):
                return (d/Path(urlsplit(url).path).name).read_bytes()
            expected=d/(movie+'.mp4')
            expected.write_bytes(b'original')
            msg=dict(action='download',url='https://example.org/master.m3u8',type='hls',quality='auto',title=movie)
            b=json.dumps(msg).encode()
            self.assertEqual(main.receive(io.BytesIO(struct.pack('<I',len(b))+b)),msg)
            self.assertEqual(main.auto_destination(movie,d),d/(movie+' (1).mp4'))
            self.assertEqual(main.safe_title('CON'),'_CON')
            self.assertNotIn('/',main.safe_title('../../CON'))
            main_dest=main.auto_destination
            pipe=io.BytesIO()
            with patch.object(e,'get',side_effect=read),patch.object(main,'auto_destination',side_effect=lambda title:main_dest(title,d)),patch.object(main.QFileDialog,'getSaveFileName',side_effect=AssertionError('Unexpected save dialog')):
                w=main.Window(msg,pipe)
                w.show()
                w.start_auto()
                deadline=time.monotonic()+30
                while w.task.isRunning() and time.monotonic()<deadline:
                    app.processEvents();time.sleep(.025)
                self.assertTrue(w.task.wait(1000))
                for _ in range(5):app.processEvents()
            out=d/(movie+' (1).mp4')
            self.assertEqual(expected.read_bytes(),b'original')
            self.assertTrue(out.is_file())
            info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(out)]))
            self.assertEqual(info['streams'][0],dict(width=1920,height=1080))
            pipe.seek(0);events=[]
            while b:=pipe.read(4):events.append(json.loads(pipe.read(struct.unpack('<I',b)[0])))
            self.assertTrue(any(m.get('state')=='completed' for m in events))
            self.assertTrue(any(m.get('mediaQuality',{}).get('phase')=='verified' and m['mediaQuality']['height']==1080 for m in events))
            with patch.object(e,'get',side_effect=read):
                q=[];e.save(dict(msg,quality='0'),d/'manual.mp4',lambda *_:None,lambda:False,quality=q.append)
                self.assertEqual(q[-1]['height'],720)
            print('One-click: movie title preserved; existing file intact; 1080p selected; 720p manual verified; no save dialog')

    def test_separate_audio(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder)
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=s=1280x720:r=5:d=2','-an','-c:v','libx264','-preset','ultrafast','-threads','2','-f','hls',str(d/'video.m3u8')],check=True)
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','anullsrc=d=2','-vn','-c:a','aac','-f','hls',str(d/'audio.m3u8')],check=True)
            (d/'master.m3u8').write_text('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Default",DEFAULT=YES,URI="audio.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720,AUDIO="a"\nvideo.m3u8\n')
            def read(url,*args):
                return (d/Path(urlsplit(url).path).name).read_bytes()
            q=[]
            with patch.object(e,'get',side_effect=read):
                e.save(dict(type='hls',url='https://example.org/master.m3u8',quality='auto'),d/'Merged.mp4',lambda *_:None,lambda:False,quality=q.append)
            info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type,width,height','-of','json',str(d/'Merged.mp4')]))
            self.assertEqual({s['codec_type'] for s in info['streams']},{'audio','video'})
            self.assertEqual(q[-1],dict(phase='verified',width=1280,height=720,audio=True,audioMode='separate'))
            print('Separate HLS video and audio: verified MP4 has both tracks')

    def test_dash_quality(self):
        mpd=b'<MPD type="static"><Period duration="PT2S"><AdaptationSet mimeType="video/mp4"><SegmentTemplate media="$RepresentationID$-$Number$.m4s" initialization="$RepresentationID$-init.mp4" duration="1"/><Representation id="low" width="1280" height="720" bandwidth="3000000"/><Representation id="high" width="1920" height="1080" bandwidth="2000000"/></AdaptationSet><AdaptationSet mimeType="video/mp4"><Representation id="unsupported" height="2160"/></AdaptationSet></Period></MPD>'
        with patch.object(e,'get',return_value=mpd):
            events=[]
            result=e.dash('https://example.org/master.mpd','auto',events.append)
            self.assertEqual(events[0]['height'],1080)
            self.assertTrue(result[0][0].endswith('high-init.mp4'))
            self.assertTrue(e.dash('https://example.org/master.mpd','low')[0][0].endswith('low-init.mp4'))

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
