import io,os,shutil,socket,sys,struct,json,tempfile,threading,subprocess,unittest,time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch,MagicMock
from urllib.parse import urlsplit
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'companion'))
os.environ['QT_QPA_PLATFORM']='offscreen'
import engine as e,main
from PySide6.QtWidgets import QApplication

def box(kind,body=b'',size=None):
    return struct.pack('>I',8+len(body) if size is None else size)+kind+body

def sample(entry):
    stsd=box(b'stsd',struct.pack('>II',0,1)+entry)
    for kind in (b'stbl',b'minf',b'mdia',b'trak',b'moov'):
        stsd=box(kind,stsd)
    return box(b'ftyp',b'isom')+stsd

class Tests(unittest.TestCase):
    def tearDown(self):
        e.shared.clear();e.shared.limit=e.shared.ceiling;e.shared.working.clear()

    def test_tags(self):
        def load(tag):
            with patch.object(e,'get',return_value=f'#EXTM3U\n{tag}\na.ts\n#EXT-X-ENDLIST'.encode()):
                return e.hls('https://example.org/a.m3u8','0')
        self.assertEqual(load('#EXT-X-DISCONTINUITY-SEQUENCE:0'),[['https://example.org/a.ts']])
        for tag in ('DISCONTINUITY','BYTERANGE:10@0','GAP','PART:DURATION=1','PART-INF:PART-TARGET=1','PRELOAD-HINT:TYPE=PART'):
            with self.assertRaises(e.Problem,msg=tag):
                load('#EXT-X-'+tag)

    def test_protection(self):
        noise=b'..pssh..encv..enca..sinf'
        clear=[box(b'styp',b'msdh')+box(b'moof',box(b'mfhd',bytes(8)))+box(b'mdat',noise),
               sample(box(b'avc1',bytes(78)))+box(b'mdat',noise),
               box(b'ftyp')+struct.pack('>I4sQ',1,b'mdat',16+len(noise))+noise,
               box(b'mdat',noise,size=0),
               (b'G'+noise.ljust(187,b'.'))*3,b'ID3'+noise,b'\xff\xf1'+noise]
        for data in clear:
            self.assertFalse(e.protected(data),data[:40])
        locked=[box(b'moov',box(b'pssh')),box(b'moof',box(b'pssh')),box(b'pssh'),
                sample(box(b'encv',bytes(78))),sample(box(b'enca',bytes(28))),
                sample(box(b'avc1',bytes(78)+box(b'sinf'))),
                b'\0\0\0\0\0\0\0\0'+noise]
        for data in locked:
            self.assertTrue(e.protected(data),data[:40])
        for data in (box(b'moov',size=7),box(b'moov',size=99),box(b'moov',box(b'trak',size=2)),
                     struct.pack('>I4sQ',1,b'mdat',0),box(b'moof')+box(b'mdat',b'x',size=2**31)):
            with self.assertRaisesRegex(e.Problem,'hỏng'):
                e.protected(data)
        deep=b''
        for _ in range(50):
            deep=box(b'moov',deep)
        with self.assertRaises(e.Problem):
            e.protected(deep)

    def test_real_encryption(self):
        with tempfile.TemporaryDirectory() as folder:
            for name,extra in (('clear',[]),('cenc',['-encryption_scheme','cenc-aes-ctr','-encryption_key','00112233445566778899aabbccddeeff','-encryption_kid','00112233445566778899aabbccddeeff'])):
                f=Path(folder)/(name+'.mp4')
                subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=s=64x64:d=1','-c:v','libx264',*extra,str(f)],check=True)
                self.assertEqual(bool(e.protected(f.read_bytes())),name=='cenc')

    def test_addresses(self):
        def resolve(*ips):
            rows=[(socket.AF_INET6 if ':' in ip else socket.AF_INET,1,6,'',(ip,443)) for ip in ips]
            with patch.object(e.socket,'getaddrinfo',return_value=rows):
                return e.target('https://example.org/a')[2]
        self.assertEqual(resolve('2606:4700::1','2606:4700::2','2606:4700::3','8.8.8.8','8.8.8.8'),['2606:4700::1','8.8.8.8','2606:4700::2'])
        for bad in ('127.0.0.1','10.0.0.1','fe80::1','::1','2002:7f00:1::1'):
            with self.assertRaises(e.Problem,msg=bad):
                resolve('8.8.8.8',bad)

    def serve(self,reply):
        seen=[]
        class Handler(BaseHTTPRequestHandler):
            protocol_version='HTTP/1.1'
            def do_GET(self):
                seen.append((self.path,self.client_address[1],dict(self.headers)))
                reply(self)
            def log_message(self,*args):
                pass
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        server.daemon_threads=True
        server.handle_error=lambda *a:None  # Clients hang up on purpose in some tests.
        threading.Thread(target=server.serve_forever,daemon=True).start()
        self.addCleanup(server.server_close);self.addCleanup(server.shutdown)
        port=server.server_address[1]
        for name,value in (('check',lambda u:(urlsplit(u),port)),('target',lambda u:(urlsplit(u),port,['127.0.0.1']))):
            p=patch.object(e,name,side_effect=value);p.start();self.addCleanup(p.stop)
        p=patch.object(e.Pool,'pause');p.start();self.addCleanup(p.stop)
        return seen

    def test_reuse(self):
        def reply(h):
            body=h.path.encode()
            h.send_response(200)
            if h.path=='/chunked':
                h.send_header('Transfer-Encoding','chunked');h.end_headers()
                h.wfile.write(b'%x\r\n%s\r\n0\r\n\r\n'%(len(body),body))
                return
            h.send_header('Content-Length',str(len(body)));h.end_headers();h.wfile.write(body)
            if h.path=='/drop':
                h.close_connection=True  # Close without announcing it.
        seen=self.serve(reply)
        for path in ('/1','/chunked','/2','/drop','/3','/4'):
            self.assertEqual(e.get('http://example.org'+path),path.encode())
        ports=[p for _,p,_ in seen]
        self.assertEqual(len(set(ports[:4])),1)
        self.assertNotEqual(ports[3],ports[4]);self.assertEqual(ports[4],ports[5])
        with self.assertRaisesRegex(e.Problem,'quá lớn'):
            e.get('http://example.org/long',2)
        self.assertFalse(any(e.shared.idle.values()))

    def test_denied(self):
        def reply(h):
            h.send_response(int(h.path[1:]));h.send_header('Content-Length','0');h.end_headers()
        seen=self.serve(reply)
        for code in (401,403):
            with self.assertRaisesRegex(e.Refused,f'HTTP {code}.*Chưa xác định được nguyên nhân') as caught:
                e.get(f'http://example.org/{code}')
            self.assertEqual(caught.exception.code,f'ERR_HTTP_{code}')
        self.assertEqual([p for p,_,_ in seen],['/401','/403'])
        self.assertFalse({'cookie','referer','origin','authorization'}&{k.lower() for _,_,h in seen for k in h})
        # Its own name, not the name of a browser.
        self.assertEqual({h['User-Agent'] for _,_,h in seen},{'VideoStreamDownloader (Windows Companion)'})
        with self.assertRaises(e.Problem):
            e.get('http://example.org/503')
        self.assertEqual(len(seen),2+e.ATTEMPTS)

    def test_evidence(self):
        """A cause is named only when the server or the address states it."""
        headers={};body=[b'']
        def reply(h):
            h.send_response(int(urlsplit(h.path).path.split('/')[1]))
            for item in headers.items():h.send_header(*item)
            h.send_header('Content-Length',str(len(body[0])));h.end_headers();h.wfile.write(body[0])
        seen=self.serve(reply)
        def ask(path,data=b'',**more):
            headers.clear();headers.update({k.replace('_','-'):v for k,v in more.items()});body[0]=data
            seen.clear()
            with self.assertRaises(e.Refused) as caught:
                e.get('http://example.org/'+path)
            error=caught.exception
            self.assertNotIn('SECRET',str(error)+str(error.detail))
            return error.code,error.detail.get('reason'),error.detail,len(seen)
        self.assertEqual(ask('403/a')[:2],('ERR_HTTP_403',None))
        self.assertEqual(ask('403/a',b'<html>SECRET',Content_Type='text/html; charset=x')[2]['mime'],'text/html')
        self.assertEqual(ask('403/a',Content_Type='x/SECRET')[2]['mime'],'other')
        self.assertEqual(ask('403/a',cf_mitigated='challenge')[:2],('ERR_ACCESS_DENIED','challenge'))
        self.assertEqual(ask('401/a')[:2],('ERR_HTTP_401',None))
        self.assertEqual(ask('401/a',WWW_Authenticate='Basic')[:2],('ERR_ACCESS_DENIED','login'))
        self.assertEqual(ask('403/a',b'<Error><Code>AccessDenied</Code><Message>Request has expired</Message>')[0],'ERR_URL_EXPIRED')
        self.assertEqual(ask('410/a')[0],'ERR_UNKNOWN_HTTP_FAILURE')
        import base64
        jwt=lambda exp:'eyJhIjoxfQ.'+base64.urlsafe_b64encode(json.dumps(dict(exp=exp,s='SECRET')).encode()).decode().rstrip('=')+'.c2ln'
        now=int(time.time())
        for query,old in ((f'exp={now-9}',1),(f'exp={now+99}',0),(f'hdnts=st=1~exp={now-9}~acl=*',1),(f't={jwt(now-9)}',1),(f't={jwt(now+99)}',0),
                          ('t=eyJx.eyJ.x',0),('X-Amz-Date=20200101T000000Z&X-Amz-Expires=3600',1),
                          (time.strftime('X-Amz-Date=%Y%m%dT%H%M%SZ&X-Amz-Expires=3600',time.gmtime()),0),('id=1500000000',0)):
            self.assertEqual(ask('403/a?'+query)[0],'ERR_URL_EXPIRED' if old else 'ERR_HTTP_403',query)
        # Refusals are asked once. Only temporary errors are repeated, within limits.
        for status,times in ((401,1),(403,1),(404,1),(501,1),(429,e.ATTEMPTS),(503,e.ATTEMPTS)):
            self.assertEqual(ask(f'{status}/a')[3],times,status)
        e.Pool.pause.reset_mock();ask('503/a',Retry_After='45')
        self.assertEqual({c.args[0] for c in e.Pool.pause.call_args_list},{45})
        code,_,detail,times=ask('429/a',Retry_After='900')
        self.assertEqual((code,detail['wait'],times),('ERR_HTTP_429',900,1))
        self.assertEqual(e.retry_after('Wed, 21 Oct 2015 07:28:00 GMT'),0)
        self.assertGreater(e.retry_after('Fri, 01 Jan 2100 00:00:00 GMT'),1e9)
        self.assertEqual(e.retry_after('soon'),0)

    def test_urls(self):
        """The query is sent as given, and names are escaped as a browser does."""
        def reply(h):
            h.send_response(200);h.send_header('Content-Length','2');h.end_headers();h.wfile.write(b'ok')
        seen=self.serve(reply)
        base='http://example.org/a/b/list.m3u8?token=x%2By%3D%3D&e=1'
        for path,want in (('s.ts','/a/b/s.ts'),('../s.ts?sig=a%2Fb+c==&x=','/a/s.ts?sig=a%2Fb+c==&x='),('/r;p=1/s.ts','/r;p=1/s.ts'),
                          ('?n=2','/a/b/list.m3u8?n=2'),('Tập 1.ts?k=é','/a/b/T%E1%BA%ADp%201.ts?k=%C3%A9'),('http://example.org/z%20z.ts#f','/z%20z.ts')):
            url=e.join(base,path);self.assertTrue(url.isascii());e.get(url)
            self.assertEqual(seen[-1][0],want)
        e.get(base);self.assertEqual(seen[-1][0],'/a/b/list.m3u8?token=x%2By%3D%3D&e=1')

    def test_no_answer(self):
        self.serve(lambda h:None)
        for error,code,reason in ((TimeoutError(),'ERR_NETWORK_TIMEOUT','timeout'),(ConnectionError(),None,'network')):
            with patch.object(e,'connect',side_effect=error),self.assertRaises(e.Offline) as caught:
                e.get('http://example.org/a')
            self.assertEqual((caught.exception.code,caught.exception.detail),(code,dict(reason=reason,attempts=e.ATTEMPTS)))

    def media_server(self,folder,before=lambda h,name:False):
        def reply(h):
            name=Path(urlsplit(h.path).path).name
            if before(h,name):
                return
            body=(folder/name).read_bytes()
            h.send_response(200);h.send_header('Content-Length',str(len(body)));h.end_headers()
            h.wfile.write(body)
        return self.serve(reply)

    def make_hls(self,d,audio=False,seconds=20):
        # Many short segments. A tone keeps the audio samples distinct.
        common=['-f','hls','-hls_time','1','-hls_list_size','0']
        subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i',f'testsrc=s=160x90:r=5:d={seconds}','-c:v','libx264','-preset','ultrafast','-g','5',*common,str(d/'v.m3u8')],check=True)
        if not audio:
            return 'v.m3u8'
        subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i',f'sine=d={seconds}','-c:a','aac',*common,str(d/'a.m3u8')],check=True)
        (d/'m.m3u8').write_text('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="A",DEFAULT=YES,URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=160x90,AUDIO="a"\nv.m3u8\n')
        return 'm.m3u8'

    def job(self,name,**extra):
        return dict(type='hls',url='http://example.org/'+name+'?token=SECRET',quality='auto',**extra)

    def test_parallel(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d,audio=True)
            lock=threading.Lock();now=[0,0];kinds=set()
            def slow(h,name):
                if name.endswith('.ts'):
                    with lock:
                        now[0]+=1;now[1]=max(now)
                    # Later segments answer first, so order must come from the writer.
                    time.sleep(.09 if int(name[1:-3])%2==0 else .03)
                    with lock:
                        now[0]-=1
                return False
            seen=self.media_server(d,slow)
            merged=[];real=e.merge
            def check(paths,*args):
                streams=streams_seen[-1]
                for i,urls in enumerate(streams):
                    want=b''.join((d/Path(urlsplit(u).path).name).read_bytes() for u in urls)
                    merged.append(paths[i].read_bytes()==want)
                return real(paths,*args)
            streams_seen=[];load=e.hls
            def hls(*args):
                streams_seen.append(load(*args));return streams_seen[-1]
            stats=[];times={}
            for threads in ('4','16'):
                now[1]=0;begin=time.monotonic()
                with patch.object(e,'merge',side_effect=check),patch.object(e,'hls',hls):
                    dest=e.save(self.job(name,threads=threads),out/f'{threads}.mp4',lambda p,t,s=None:stats.append(s),lambda:False)
                times[threads]=time.monotonic()-begin
                self.assertTrue(dest.is_file())
                self.assertTrue(1<now[1]<=int(threads),now)
            self.assertEqual(merged,[True]*4)
            done=[s for s in stats if s]
            self.assertTrue(any(s['done']==s['total'] and s['speed']>0 for s in done))
            order=[p[1:2] for p,_,_ in seen if '.ts' in p][:8]
            self.assertEqual(set(order),{'v','a'})
            self.assertEqual([f.name for f in sorted(out.iterdir())],['16.mp4','4.mp4'])

    def test_slow_down(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d)
            failed=set();lock=threading.Lock()
            def busy(h,name):
                with lock:
                    first=name in ('v3.ts','v7.ts') and name not in failed
                    failed.add(name)
                if first:
                    h.send_response(429 if name=='v3.ts' else 503);h.send_header('Retry-After','7');h.send_header('Content-Length','0');h.end_headers()
                return first
            self.media_server(d,busy)
            pools=[];real=e.Pool.__init__
            def init(pool,*a):
                real(pool,*a);pools.append(pool)
            with patch.object(e.Pool,'__init__',init):
                e.save(self.job(name,threads='8'),out/'x.mp4',lambda *a:None,lambda:False)
            self.assertTrue((out/'x.mp4').is_file())
            self.assertEqual(pools[0].limit,4)
            self.assertIn(7,[c.args[0] for c in e.Pool.pause.call_args_list])
            pool=e.Pool(8);pool.slower();pool.slower();self.assertEqual(pool.limit,4)
            for _ in range(40*9):pool.faster()
            self.assertEqual(pool.limit,8)

    def test_resume(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d)
            deny=[True]
            def refuse(h,name):
                if name=='v12.ts' and deny[0]:
                    time.sleep(.2)
                    h.send_response(403);h.send_header('Content-Length','0');h.end_headers()
                    return True
                return False
            seen=self.media_server(d,refuse)
            with self.assertRaisesRegex(e.Refused,'HTTP 403'):
                e.save(self.job(name),out/'x.mp4',lambda *a:None,lambda:False)
            self.assertEqual(sum('v12.ts' in p for p,_,_ in seen),1)
            [part]=out.iterdir()
            self.assertRegex(part.name,e.Part.PATTERN)
            for f in part.iterdir():
                self.assertNotIn(b'SECRET',f.read_bytes());self.assertNotIn(b'example.org',f.read_bytes())
            self.assertEqual(json.loads((part/'state.json').read_text())[0][0],12)
            # Bytes written after the last checkpoint are dropped, not trusted.
            with (part/'0.bin').open('ab') as f:
                f.write(b'partial')
            deny[0]=False;seen.clear();stats=[]
            e.save(self.job(name),out/'x.mp4',lambda p,t,s=None:stats.append(s),lambda:False)
            again=[p for p,_,_ in seen if '.ts' in p]
            self.assertEqual(sorted(int(Path(urlsplit(p).path).stem[1:]) for p in again),list(range(12,20)))
            self.assertEqual(stats[0]['resumed'],12)
            self.assertEqual([f.name for f in out.iterdir()],['x.mp4'])
            info=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_packets','-show_entries','stream=nb_read_packets','-of','json',str(out/'x.mp4')]))
            self.assertEqual(info['streams'][0]['nb_read_packets'],'100')

    def test_cancel_and_pause(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d)
            hang=threading.Event();self.addCleanup(hang.set);stuck=[True]
            def wait(h,name):
                if name=='v5.ts' and stuck[0]:
                    hang.wait(20);return True
                return False
            seen=self.media_server(d,wait)
            stop=threading.Event();threading.Timer(1,stop.set).start()
            begin=time.monotonic()
            with self.assertRaisesRegex(e.Problem,'Đã hủy'):
                e.save(self.job(name),out/'x.mp4',lambda *a:None,stop.is_set)
            self.assertLess(time.monotonic()-begin,3)
            self.assertEqual(list(out.iterdir()),[])
            stuck[0]=False;seen.clear();rest=threading.Event();texts=[]
            def report(p,text,stats=None):
                texts.append(text)
                if stats and stats['paused']:
                    counts.append(len(seen))
            counts=[];rest.set();threading.Timer(1.5,rest.clear).start()
            e.save(self.job(name),out/'x.mp4',report,lambda:False,paused=rest.is_set)
            self.assertTrue(any('Đã tạm dừng' in t for t in texts))
            self.assertGreaterEqual(len(counts),2);self.assertEqual(set(counts),{1})
            self.assertTrue((out/'x.mp4').is_file())

    def test_leftovers(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);old=time.time()-2*e.Part.KEEP
            def make(name,files):
                p=d/name;p.mkdir()
                for f in files:
                    (p/f).write_bytes(b'x');os.utime(p/f,(old,old))
                os.utime(p,(old,old));return p
            mine=make('.vsd-'+'a'*24+'.part',['lock','state.json','0.bin'])
            foreign=make('.vsd-'+'b'*24+'.part',['lock','holiday.jpg'])
            other=make('.vsd-notes.part',['0.bin'])
            fresh=make('.vsd-'+'c'*24+'.part',['lock','0.bin']);os.utime(fresh/'0.bin')
            part=e.Part(d,[['https://example.org/a.ts']])
            self.assertFalse(mine.exists())
            self.assertTrue(foreign.exists() and other.exists() and fresh.exists())
            with self.assertRaisesRegex(e.Problem,'đang được tải'):
                e.Part(d,[['https://example.org/a.ts']])
            part.discard();self.assertFalse(part.folder.exists())

    def attempt(self,job,out,**extra):
        """Run save() and return (path or None, failure, last steps by name)."""
        steps={};order=[]
        def step(event):
            json.dumps(event);order.append((event['step'],event['status']));steps[event['step']]=event
        try:
            return e.save(job,out,lambda *a:None,lambda:False,steps=step,**extra),None,steps
        except Exception as error:
            self.assertEqual(order[-1][1],'failed')
            for text in ('SECRET','example.org','http'):
                self.assertNotIn(text,json.dumps([error.failure,steps]))
            return None,error.failure,steps

    def test_pipeline(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d,audio=True,seconds=3)
            self.media_server(d)
            q=[]
            path,_,steps=self.attempt(self.job(name),out/'full.mp4',quality=q.append)
            self.assertEqual(list(steps),['classify','parse','video','audio','download','inputs','mux','output'])
            self.assertEqual({s['status'] for s in steps.values()},{'ok'})
            self.assertEqual((steps['classify']['kind'],steps['audio']['mode']),('master','separate'))
            self.assertEqual({k:steps['output'][k] for k in ('container','videoCodec','audioCodec','height','streams')},
                             dict(container='mp4',videoCodec='h264',audioCodec='aac',height=90,streams=2))
            # A media playlist with only video, then one with only audio.
            path,_,steps=self.attempt(self.job('v.m3u8'),out/'video.mp4',quality=q.append)
            self.assertEqual((steps['classify']['kind'],q[-1]['audio']),('media',False));self.assertTrue(path.is_file())
            (out/'sound.m4a').write_bytes(b'keep')
            path,_,steps=self.attempt(self.job('a.m3u8'),out/'sound.mp4',quality=q.append)
            self.assertEqual((path.name,q[-1]['audioMode'],steps['output']['container']),('sound (1).m4a','only','m4a'))
            self.assertEqual((out/'sound.m4a').read_bytes(),b'keep')
            info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type','-of','json',str(path)]))
            self.assertEqual([s['codec_type'] for s in info['streams']],['audio'])
            # Real defect in 1.6.0: these bytes inside clear H.264 data stopped the video track only.
            subprocess.run(['ffmpeg','-loglevel','error','-i',str(d/'v.m3u8'),'-c','copy','-bsf:v','h264_metadata=sei_user_data=086f3693-b7b3-4f2c-9653-21492feee5b8+encv','-f','hls','-hls_time','1',str(d/'e.m3u8')],check=True)
            self.assertIn(b'encv',(d/'e0.ts').read_bytes())
            (d/'e_master.m3u8').write_text((d/name).read_text().replace('v.m3u8','e.m3u8'))
            self.assertTrue(self.attempt(self.job('e_master.m3u8'),out/'clear.mp4')[0].is_file())

    def test_failures(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d,audio=True,seconds=3)
            rule={}
            def before(h,name):
                if name not in rule:
                    return False
                status,body=rule[name]
                h.send_response(status);h.send_header('Content-Length',str(len(body)));h.end_headers();h.wfile.write(body)
                return True
            self.media_server(d,before)
            def fail(job=None,**rules):
                rule.clear();rule.update({k.replace('_','.'):v for k,v in rules.items()})
                # A part kept by the case before would be resumed and hide this failure.
                for old_part in out.glob('.vsd-*'):shutil.rmtree(old_part)
                path,failure,_=self.attempt(job or self.job(name),out/'x.mp4')
                self.assertIsNone(path);self.assertFalse((out/'x.mp4').exists())
                return failure
            old=dict(self.job(name));old['url']='http://example.org/expire/1500000000/m.m3u8?token=SECRET'
            new=dict(old,url=f'http://example.org/m.m3u8?Expires={int(time.time())+900}&token=SECRET')
            deny=(403,b'')
            cases=[
                (fail(m_m3u8=(404,b'')),dict(code='ERR_HTTP_404',stage='playlist',manifest='first',status=404)),
                (fail(m_m3u8=(200,b'<html>')),dict(code='ERR_MANIFEST_INVALID',stage='playlist',manifest='first',reason='web_page')),
                (fail(m_m3u8=(302,b'')),dict(code='ERR_REDIRECT_BLOCKED',stage='playlist',manifest='first',status=302,redirects=1)),
                (fail(m_m3u8=deny),dict(code='ERR_HTTP_403',stage='playlist',manifest='first',status=403,redirects=0)),
                (fail(v_m3u8=deny),dict(code='ERR_HTTP_403',stage='playlist',manifest='video',status=403)),
                (fail(a_m3u8=deny),dict(code='ERR_HTTP_403',stage='playlist',manifest='audio',status=403)),
                (fail(v1_ts=deny),dict(code='ERR_HTTP_403',stage='segment',status=403,track='video',part=2)),
                (fail(new,m_m3u8=deny),dict(code='ERR_HTTP_403',stage='playlist',status=403)),
                (fail(old,m_m3u8=deny),dict(code='ERR_URL_EXPIRED',stage='playlist',status=403)),
                (fail(dict(self.job(name),quality='9')),dict(code='ERR_QUALITY_NOT_FOUND',stage='playlist')),
                (fail(m_m3u8=(200,(d/name).read_bytes().replace(b'GROUP-ID="a"',b'GROUP-ID="b"'))),dict(code='ERR_AUDIO_NOT_FOUND',stage='playlist',track='audio')),
                (fail(v_m3u8=(200,(d/name).read_bytes())),dict(code='ERR_UNSUPPORTED_FORMAT',stage='playlist',reason='nested_master')),
                (fail(v_m3u8=(200,b'#EXTM3U\n#EXT-X-DISCONTINUITY\nv0.ts\n#EXT-X-ENDLIST')),dict(code='ERR_UNSUPPORTED_FORMAT',stage='playlist',reason='discontinuity')),
                (fail(v1_ts=(404,b'')),dict(code='ERR_HTTP_404',stage='segment',status=404,track='video',part=2)),
                (fail(a1_ts=(404,b'')),dict(code='ERR_HTTP_404',stage='segment',status=404,track='audio',part=2)),
                (fail(v1_ts=(503,b'')),dict(code='ERR_HTTP_5XX',stage='segment',status=503,track='video',part=2)),
                (fail(m_m3u8=(429,b'')),dict(code='ERR_HTTP_429',stage='playlist',status=429,attempts=e.ATTEMPTS)),
                (fail(m_m3u8=(200,b'#EXTM3U\nv.ts')),dict(code='ERR_UNSUPPORTED_FORMAT',stage='playlist',reason='live')),
                (fail(m_m3u8=(200,b'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1')),dict(code='ERR_MANIFEST_PARSE_FAILED',stage='playlist',manifest='first')),
                (fail(v0_ts=(200,b'#EXTM3U\n')),dict(code='ERR_VIDEO_DOWNLOAD',stage='segment',reason='not_media',track='video',part=1)),
            ]
            for got,want in cases:
                self.assertEqual({k:got.get(k) for k in want},want)
            shutil.rmtree(out);out.mkdir()
            # Swapped tracks and unreadable data are found before the merge.
            sound=(d/'a.m3u8').read_bytes()
            self.assertEqual(fail(v_m3u8=(200,sound)),dict(code='ERR_VIDEO_DOWNLOAD',stage='inputs',reason='no_video',track='video'))
            junk={k:(200,b'x'*5000) for k in ('a0_ts','a1_ts','a2_ts')}
            got=fail(**junk);self.assertEqual((got['code'],got['stage'],got['track']),('ERR_AUDIO_DOWNLOAD','inputs','audio'));self.assertNotEqual(got['exit'],0)
            real=e.inspect
            for i,code in enumerate(('ERR_VIDEO_DOWNLOAD','ERR_AUDIO_DOWNLOAD')):
                def vanish(paths,cancel):
                    paths[i].unlink();return real(paths,cancel)
                with patch.object(e,'inspect',vanish):
                    got=fail()
                self.assertEqual((got['code'],got['reason']),(code,'file_missing'))
            self.assertEqual(list(out.iterdir()),[])

    def test_output_checks(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d,audio=True,seconds=2);self.media_server(d)
            real=e.run
            def mux(change):
                def run(args,cancel,*code):
                    if '-map' not in args:
                        return real(args,cancel,*code)
                    return change(args,cancel,*code)
                with patch.object(e,'run',run):
                    path,failure,steps=self.attempt(self.job(name),out/'x.mp4')
                self.assertIsNone(path);self.assertEqual(list(out.iterdir()),[])
                return failure
            broken=mux(lambda args,*rest:real(args[:-1]+['-bsf:a','missing_filter',args[-1]],*rest))
            self.assertEqual((broken['code'],broken['stage']),('ERR_MUX_FAILED','merge'));self.assertNotEqual(broken['exit'],0)
            self.assertEqual(mux(lambda *a:b'')['code'],'ERR_OUTPUT_NOT_FOUND')
            self.assertEqual(mux(lambda args,*a:Path(args[-1]).write_bytes(b'x'*999))['code'],'ERR_OUTPUT_INVALID')
            self.assertEqual(mux(lambda args,*rest:real([*args[:-1],'-an',args[-1]],*rest))['code'],'ERR_OUTPUT_AUDIO_MISSING')
            self.assertEqual(mux(lambda args,*rest:real([*args[:-1],'-vn',args[-1]],*rest))['code'],'ERR_OUTPUT_VIDEO_MISSING')
            tiny=lambda args,*rest:real([*args[:-1],'-c:v','libx264','-vf','scale=80:44',args[-1]],*rest)
            self.assertEqual(mux(tiny)['reason'],'size_changed')
            with patch.object(e.shutil,'disk_usage',return_value=MagicMock(free=1)):
                self.assertEqual(self.attempt(self.job(name),out/'x.mp4')[1]['code'],'ERR_DISK_FULL')
            with patch.dict(e.MP4,video={'hevc'}):
                self.assertEqual(self.attempt(self.job(name),out/'x.mp4')[1],dict(code='ERR_CONTAINER_UNSUPPORTED',stage='inputs',track='video',codec='h264'))

    def test_failure_message(self):
        app=QApplication.instance() or QApplication([])
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d,audio=True,seconds=2);(d/'v1.ts').unlink()
            def gone(h,name):
                if (d/name).exists():
                    return False
                h.send_response(404);h.send_header('Content-Length','0');h.end_headers();return True
            self.media_server(d,gone)
            pipe=io.BytesIO();w=main.Window(dict(self.job(name),title='T'),pipe)
            w.begin(out/'T.mp4')
            self.assertTrue(w.task.wait(20000))
            for _ in range(9):app.processEvents()
            data=pipe.getvalue();sent=[]
            while data:
                n=struct.unpack('<I',data[:4])[0];sent.append(json.loads(data[4:4+n]));data=data[4+n:]
            last=[m for m in sent if m.get('state')][-1]
            self.assertEqual((last['state'],last['error']['code'],last['error']['status']),('failed','ERR_HTTP_404',404))
            self.assertIn(dict(step='download',status='failed',code='ERR_HTTP_404'),[m.get('step') for m in sent])
            self.assertNotIn('SECRET',str(sent));w.close()

    def test_drift(self):
        s=lambda start,length:dict(start_time=str(start),duration=str(length))
        self.assertEqual(e.drift(s(0,100),s(0.02,101)),0)
        self.assertEqual(e.drift(s(0,100),s(0,90)),10)
        self.assertEqual(e.drift(s(0,100),s(1.2,99)),1.2)
        self.assertEqual(e.drift({},s(0,1)),0)

    def test_options(self):
        def send(**extra):
            m=dict(action='download',url='https://example.org/a.m3u8',type='hls',quality='auto',title='T',**extra)
            b=json.dumps(m).encode();return main.receive(io.BytesIO(struct.pack('<I',len(b))+b))==m
        self.assertTrue(send() and send(threads='16',naming='quality'))
        for bad in (dict(threads='64'),dict(threads=8),dict(naming='../x'),dict(extra='1')):
            with self.assertRaises(ValueError):
                send(**bad)
        with tempfile.TemporaryDirectory() as folder:
            app=QApplication.instance() or QApplication([])
            d=Path(folder);name=self.make_hls(d,seconds=2);out=d/'out';out.mkdir();self.media_server(d)
            w=main.Window(dict(self.job(name,naming='quality'),title='Phim thử'))
            w.begin(main.auto_destination('Phim thử',out))
            self.assertTrue(w.task.wait(20000))
            for _ in range(5):app.processEvents()
            self.assertEqual([f.name for f in out.iterdir()],['Phim thử 90p.mp4'])
            self.assertEqual(w.task.dest.name,'Phim thử 90p.mp4')
            w.close()

    def test_fallback(self):
        seen=self.serve(lambda h:(h.send_response(200),h.send_header('Content-Length','2'),h.send_header('Connection','close'),h.end_headers(),h.wfile.write(b'ok')))
        port=e.target('http://example.org/')[1]
        real=socket.create_connection;tried=[]
        def dial(address,timeout=None):
            tried.append((address[0],timeout))
            if address[0]!='127.0.0.1':
                raise OSError('unreachable')
            return real(address,timeout)
        with patch.object(e,'target',side_effect=lambda u:(urlsplit(u),port,['2606:4700::1','127.0.0.1'])),patch.object(e.socket,'create_connection',side_effect=dial):
            self.assertEqual(e.get('http://example.org/a'),b'ok')
            self.assertEqual(e.get('http://example.org/b'),b'ok')
        self.assertEqual([ip for ip,_ in tried],['2606:4700::1','127.0.0.1','127.0.0.1'])
        self.assertEqual(tried[0][1],6);self.assertEqual(len(seen),2)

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
        with patch.object(e,'target',return_value=(urlsplit('https://example.org'),443,['8.8.8.8'])),patch.object(e.http,'HTTPSConnection') as conn,patch.object(e.Pool,'pause'):
            r=conn.return_value.getresponse.return_value
            for code in [401,403,404,302]:
                r.status=code
                with self.assertRaisesRegex(e.Problem,str(code)):
                    e.get('https://example.org/test')
            for error in (TimeoutError(),ConnectionError()):
                conn.return_value.request.side_effect=error
                with self.assertRaises(e.Problem):
                    e.get('https://example.org/test')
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
            with patch.object(e,'target',return_value=(urlsplit(job['url']),443,['8.8.8.8'])),patch.object(e.http,'HTTPSConnection') as conn:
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
            # With automatic merging off, only the picture is fetched.
            asked=[];q=[]
            with patch.object(e,'get',side_effect=lambda url,*a:asked.append(url) or read(url)):
                e.save(dict(type='hls',url='https://example.org/master.m3u8',quality='auto',audio='none'),d/'Only.mp4',lambda *_:None,lambda:False,quality=q.append)
            self.assertFalse(q[-1]['audio']);self.assertFalse([u for u in asked if 'audio' in u])
            print('Separate HLS video and audio: verified MP4 has both tracks')

    def test_dash_quality(self):
        mpd=b'<MPD type="static"><Period duration="PT2S"><AdaptationSet mimeType="video/mp4"><SegmentTemplate media="$RepresentationID$-$Number$.m4s" initialization="$RepresentationID$-init.mp4" duration="1"/><Representation id="low" width="1280" height="720" bandwidth="3000000"/><Representation id="high" width="1920" height="1080" bandwidth="2000000"/></AdaptationSet><AdaptationSet mimeType="video/mp4"><Representation id="unsupported" height="2160"/></AdaptationSet></Period></MPD>'
        with patch.object(e,'get',return_value=mpd):
            events=[]
            result=e.dash('https://example.org/master.mpd','auto',events.append)
            self.assertEqual(events[0]['height'],1080)
            self.assertTrue(result[0][0].endswith('high-init.mp4'))
            self.assertEqual(len(e.dash('https://example.org/master.mpd','auto',audio='none')),1)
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
    def ff(self,*args):
        subprocess.run(['ffmpeg','-y','-loglevel','error',*map(str,args)],check=True)

    def picture(self,path,size='160x90',seconds=2,codec=('libx264','-preset','ultrafast')):
        self.ff('-f','lavfi','-i',f'testsrc=s={size}:r=5:d={seconds}','-c:v',*codec,path)
        return path

    def tone(self,path,codec='aac',seconds=2,hz=440):
        self.ff('-f','lavfi','-i',f'sine=f={hz}:d={seconds}','-ar','48000','-c:a',codec,path)
        return path

    def pitch(self,path):
        """Main tone of a file in Hz, from its zero crossings. Tells the audio tracks apart."""
        raw=subprocess.check_output(['ffmpeg','-loglevel','error','-ss','0.5','-t','1','-i',str(path),'-ac','1','-ar','8000','-f','s16le','-'])
        s=struct.unpack(f'<{len(raw)//2}h',raw)
        return sum(a<0<=b for a,b in zip(s,s[1:]))*8000/len(s)

    def info(self,path):
        streams=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type,codec_name,height','-of','json',str(path)]))['streams']
        return {s['codec_type']:s for s in streams}

    def test_qualities_and_languages(self):
        """Every quality with every audio language, HLS and DASH."""
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir()
            hls=['-f','hls','-hls_time','1','-hls_list_size','0']
            for h,size in ((90,'160x90'),(180,'320x180')):
                self.picture(d/f'{h}.mp4',size)
                self.ff('-i',d/f'{h}.mp4','-c','copy',*hls,d/f'{h}.m3u8')
            for name,hz in (('vi-lo',300),('vi-hi',400),('en-hi',900)):
                self.tone(d/f'{name}.m4a',hz=hz);self.ff('-i',d/f'{name}.m4a','-c','copy',*hls,d/f'{name}.m3u8')
            def track(group,name,lang,uri,extra=''):
                return f'#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="{group}",NAME="{name}",LANGUAGE="{lang}"{extra},URI="{uri}.m3u8"\n'
            (d/'m.m3u8').write_text('#EXTM3U\n'+track('lo','Việt','vi','vi-lo',',DEFAULT=YES')+track('hi','Anh','en','en-hi')+track('hi','Việt','vi','vi-hi',',DEFAULT=YES')+
                '#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=160x90,AUDIO="lo"\n90.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=320x180,AUDIO="hi"\n180.m3u8\n')
            self.ff('-i',d/'90.mp4','-i',d/'180.mp4','-i',d/'vi-lo.m4a','-i',d/'vi-hi.m4a','-i',d/'en-hi.m4a',
                *[x for i in range(5) for x in ('-map',i)],'-c','copy','-metadata:s:a:0','language=vi','-metadata:s:a:1','language=vi','-metadata:s:a:2','language=en',
                '-adaptation_sets','id=0,streams=0,1 id=1,streams=2,3 id=2,streams=4','-seg_duration','1','-f','dash',d/'m.mpd')
            self.media_server(d)
            def get(quality,audio,kind='hls'):
                job=dict(self.job('m.mpd' if kind=='dash' else 'm.m3u8'),type=kind,quality=quality,audio=audio)
                path,failure,_=self.attempt(job,out/f'{kind}-{quality}-{audio}.mp4')
                return failure['code'] if failure else (self.info(path)['video']['height'],round(self.pitch(path),-2))
            self.assertEqual(get('auto','auto'),(180,400))
            self.assertEqual(get('0','auto'),(90,300))
            self.assertEqual(get('1','1'),(180,900))
            # The Vietnamese track of the other group stands for the same choice.
            self.assertEqual(get('0','2'),(90,300))
            self.assertEqual(get('0','1'),'ERR_AUDIO_INCOMPATIBLE')
            self.assertEqual(get('1','7'),'ERR_AUDIO_NOT_FOUND')
            self.assertEqual(get('1','auto','dash')[0],180)
            self.assertEqual(get('0','4','dash'),(90,900))
            self.assertIn(get('0','auto','dash')[1],(300,400))
            self.assertEqual(get('0','x','dash'),'ERR_AUDIO_NOT_FOUND')
            self.assertEqual(get('x','auto','dash'),'ERR_QUALITY_NOT_FOUND')

    def test_containers(self):
        """Audio that MP4 cannot hold becomes AAC. The picture is never re-encoded."""
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);calls=lambda *a:None
            clip=self.picture(d/'v.mp4');sound=self.tone(d/'a.ogg','libvorbis')
            before=[(p.read_bytes(),p.stat().st_mtime_ns) for p in (clip,sound)]
            q=[]
            done=e.combine(clip,sound,d/'Bài 1.mp4',calls,lambda:False,q.append)
            self.assertEqual((done.name,q[-1]['converted'],self.info(done)['audio']['codec_name']),('Bài 1.mp4',True,'aac'))
            packets=lambda p:subprocess.check_output(['ffmpeg','-loglevel','error','-i',str(p),'-map','0:v','-c','copy','-f','md5','-'])
            self.assertEqual(packets(clip),packets(done))
            old=self.picture(d/'v.webm',codec=('libvpx',))
            with self.assertRaises(e.Problem) as caught:
                e.combine(old,sound,d/'x.mp4',calls,lambda:False)
            self.assertEqual(caught.exception.failure['code'],'ERR_CONTAINER_UNSUPPORTED')
            q.clear();done=e.combine(old,sound,d/'x.mp4',calls,lambda:False,q.append,mkv=True)
            self.assertEqual((done.name,'converted' in q[-1]),('x.mkv',False))
            self.assertEqual({k:v['codec_name'] for k,v in self.info(done).items()},dict(video='vp8',audio='vorbis'))
            with self.assertRaises(e.Problem):
                e.combine(clip,sound,d/'Bài 1.mp4',calls,lambda:False)
            # Cancel while FFmpeg is joining the files.
            real=e.run
            def cancelled(args,cancel,*rest):
                # -re reads at playing speed, so the merge is still running when the user cancels.
                if '-map' in args:args=[args[0],*[x for a in args[1:] for x in (('-re','-i') if a=='-i' else (a,))]]
                return real(args,lambda:True,*rest) if '-map' in args else real(args,cancel,*rest)
            with patch.object(e,'run',side_effect=cancelled),self.assertRaisesRegex(e.Problem,'Đã hủy'):
                e.combine(clip,sound,d/'c.mp4',calls,lambda:False)
            self.assertFalse((d/'c.mp4').exists());self.assertEqual(list(d.glob('.vsd-*')),[])
            self.assertEqual(before,[(p.read_bytes(),p.stat().st_mtime_ns) for p in (clip,sound)])
            # A finished file that lost a track or changed size is refused.
            both=e.probe(d/'Bài 1.mp4',lambda:False)[0]
            for bad,code in ((clip,'ERR_OUTPUT_AUDIO_MISSING'),(self.tone(d/'only.m4a'),'ERR_OUTPUT_VIDEO_MISSING')):
                with self.assertRaises(e.Problem) as caught:
                    e.verify(bad,both,e.names(both),lambda:False)
                self.assertEqual(e.failure(caught.exception)['code'],code)

    def test_pairs(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder)
            clip=self.picture(d/'v.mp4');sound=self.tone(d/'a.m4a')
            def put(source,name):
                shutil.copy(source,d/name);return d/name
            v1,a1=put(clip,'Bài 1.video1080p.mp4'),put(sound,'Bài 1.audio.m4a')
            v2,a2=put(clip,'Bài 2.mp4'),put(sound,'bài 2.m4a')
            lone=put(clip,'Bài 3.mp4')
            twin=[put(clip,'Bài 4.mp4'),put(clip,'Bài 4.video720p.mp4'),put(sound,'Bài 4.m4a')]
            text=d/'ghi chú.mp4';text.write_text('không phải video')
            full=d/'đủ.mp4';self.ff('-i',clip,'-i',sound,'-c','copy',full)
            found,left=e.pairs([v1,a1,v2,a2,lone,*twin,text,full])
            self.assertEqual(sorted(found),sorted([(v1,a1,'Bài 1'),(v2,a2,'Bài 2')]))
            self.assertEqual({p for p,_ in left},{lone,*twin,text,full})
            # Two files picked together are the user's own choice, whatever their names.
            self.assertEqual(e.pairs([sound,clip])[0],[(clip,sound,'v')])
            self.assertEqual(e.pairs([clip,lone])[0],[])
            self.assertEqual(e.mismatch(clip,sound),0)
            self.assertEqual(e.mismatch(clip,self.tone(d/'long.m4a',seconds=12)),10)
            # The same steps through the window.
            app=QApplication.instance() or QApplication([])
            target=d/'xong';target.mkdir()
            box=main.QMessageBox
            with patch.object(main.QFileDialog,'getOpenFileNames',return_value=([str(p) for p in (v1,a1,v2,a2)],'')), \
                 patch.object(main.QFileDialog,'getExistingDirectory',return_value=str(target)),patch.object(box,'question',return_value=box.Yes) as ask, \
                 patch.object(main,'auto_destination',side_effect=lambda title,where:where/(title+'.mp4')):
                w=main.choose_pairs();self.assertIn('Ghép 2 cặp',ask.call_args[0][2])
                w.button.click()
                end=time.monotonic()+30
                while w.task.isRunning() and time.monotonic()<end:
                    app.processEvents();time.sleep(.02)
                for _ in range(5):app.processEvents()
            self.assertEqual(sorted(p.name for p in target.iterdir()),['Bài 1.mp4','Bài 2.mp4'])
            self.assertTrue(all({'video','audio'}<=set(self.info(p)) for p in target.iterdir()))
            self.assertIn('Tệp gốc vẫn được giữ',w.label.text());w.close()

    def test_join(self):
        """The two files of one Google Drive video, sent by the extension."""
        def read(m):
            b=json.dumps(m).encode();return main.receive(io.BytesIO(struct.pack('<I',len(b))+b))
        app=QApplication.instance() or QApplication([])
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder)
            video=self.picture(d/'Bài 1.video1080p.mp4');audio=self.tone(d/'Bài 1.audio.m4a')
            good=dict(action='join',video=str(video),audio=str(audio),title='Bài 1')
            (d/'sub').mkdir();other=shutil.copy(audio,d/'sub'/'x.m4a');note=d/'a.txt';note.write_text('x')
            for bad in (dict(video='v.mp4'),dict(video=str(d/'none.mp4')),dict(audio=str(other)),dict(audio=str(note)),dict(audio=str(video)),
                        dict(video='//server/share/v.mp4'),dict(title=''),dict(title=3),dict(url='x')):
                with self.assertRaises(ValueError,msg=bad):
                    read({**good,**bad})
            for text,done in (('Bài 1',True),('Hỏng',False)):
                if not done:
                    audio.write_bytes(b'broken')
                pipe=io.BytesIO();w=main.Window(read(dict(good,title=text)),pipe);w.start_auto()
                end=time.monotonic()+30
                while w.task.isRunning() and time.monotonic()<end:
                    app.processEvents();time.sleep(.02)
                for _ in range(5):app.processEvents()
                pipe.seek(0);events=[]
                while b:=pipe.read(4):events.append(json.loads(pipe.read(struct.unpack('<I',b)[0])))
                self.assertEqual(events[-1]['state'],'completed' if done else 'failed')
                self.assertEqual((d/(text+'.mp4')).is_file(),done)
                # The Companion never removes the files it was given.
                self.assertTrue(video.is_file() and audio.is_file())
            self.assertEqual({'video','audio'},set(self.info(d/'Bài 1.mp4')))

    def test_new_messages(self):
        def read(m):
            b=json.dumps(m).encode();return main.receive(io.BytesIO(struct.pack('<I',len(b))+b))
        base=dict(action='download',url='https://example.org/a.m3u8',type='hls',quality='0')
        self.assertEqual(read(dict(action='merge')),dict(action='merge'))
        self.assertEqual(read(dict(base,audio='2',container='mkv'))['container'],'mkv')
        for bad in (dict(action='merge',path='C:/x'),dict(base,container='exe'),dict(base,audio='a'*257),dict(base,audio=3),dict(base,file='x')):
            with self.assertRaises(Exception,msg=bad):
                read(bad)

    def test_setup(self):
        """Fixed ID, one-button registration and removal."""
        import base64,hashlib
        manifest=json.loads((Path(__file__).resolve().parents[1]/'extension/manifest.json').read_text('utf8'))
        digest=hashlib.sha256(base64.b64decode(manifest['key'])).hexdigest()[:32]
        self.assertEqual(main.ORIGIN,'chrome-extension://'+''.join(chr(97+int(c,16)) for c in digest)+'/')
        store={}
        class Key:
            def __init__(self,name):self.name=name
            def __enter__(self):return self
            def __exit__(self,*a):pass
        def opened(root,name):
            if name not in store:raise FileNotFoundError()
            return Key(name)
        def delete(root,name):
            if store.pop(name,None) is None:raise FileNotFoundError()
        fake=MagicMock(OpenKey=opened,CreateKey=lambda r,n:Key(n),DeleteKey=delete,
            SetValueEx=lambda k,n,z,t,v:store.__setitem__(k.name,v),QueryValueEx=lambda k,n:(store[k.name],1))
        app=QApplication.instance() or QApplication([])
        with tempfile.TemporaryDirectory() as folder, patch.dict(sys.modules,winreg=fake):
            d=Path(folder)
            with patch.object(main,'ROOT',d),patch.object(main,'CONFIG',d/'host.json'),patch.object(main,'tool'):
                w=main.Home()
                self.assertIn('Chưa kết nối',w.state.text())
                with patch.object(main.QMessageBox,'warning') as warn:
                    w.main.click()
                self.assertIn('Companion.exe',warn.call_args[0][2]);self.assertEqual(store,{})
                (d/'Companion.exe').touch()
                # Opening the program connects it, without a click.
                w.begin()
                self.assertIn('Đã kết nối',w.state.text())
                with patch.object(main,'connect') as again:
                    w.begin();again.assert_not_called()
                self.assertEqual(json.loads((d/'host.json').read_text('utf8'))['allowed_origins'],[main.ORIGIN])
                w.folder.click();self.assertEqual(app.clipboard().text(),str(d.parent/'extension'))
                # A moved folder counts as not connected.
                with patch.object(main,'CONFIG',d/'moved.json'):self.assertFalse(main.connected())
                w.remove.click()
                self.assertFalse(main.connected() or (d/'host.json').exists());w.close()

    def test_popup_controls(self):
        """Pause, resume and cancel arrive through the pipe that Chrome keeps open."""
        app=QApplication.instance() or QApplication([])
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);out=d/'out';out.mkdir();name=self.make_hls(d,seconds=20)
            self.media_server(d,lambda h,n:time.sleep(.15) if n.endswith('.ts') else None)
            r,w=os.pipe();src=os.fdopen(r,'rb',buffering=0)
            def send(m):
                b=json.dumps(m).encode();os.write(w,struct.pack('<I',len(b))+b)
            def until(test):
                end=time.monotonic()+15
                while not test():
                    self.assertLess(time.monotonic(),end);app.processEvents();time.sleep(.01)
            pipe=io.BytesIO()
            with patch.object(main,'auto_destination',side_effect=lambda title,*a:out/(title+'.mp4')):
                win=main.Window(dict(self.job(name),title='Phim',threads='4'),pipe)
                thread=threading.Thread(target=main.listen,args=(src,win),daemon=True);thread.start()
                win.start_auto()
                until(win.hold.isEnabled)
                send(dict(action='pause'));until(win.task.paused.is_set)
                send(dict(action='pause',extra=1));send(dict(action='erase'));send(dict(action='resume'))
                until(lambda:not win.task.paused.is_set())
                send(dict(action='cancel'));until(lambda:not win.task.isRunning())
                for _ in range(5):app.processEvents()
            os.close(w);thread.join(5);self.assertFalse(thread.is_alive());src.close()
            self.assertIn(b'"state": "cancelled"',pipe.getvalue())
            self.assertEqual(list(out.glob('*.mp4')),[])

    def test_pair_details(self):
        """The confirmation shows FFprobe facts and doubts a pair with two languages."""
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder);clip=self.picture(d/'Phim.mp4','1280x720');sound=self.tone(d/'Phim.m4a')
            v,a=d/'Hình.mp4',d/'Tiếng.m4a'
            self.ff('-i',clip,'-c','copy','-metadata:s:v:0','language=vie',v);self.ff('-i',sound,'-c','copy','-metadata:s:a:0','language=eng',a)
            self.assertEqual(e.facts(v),('1280×720 · 5 FPS · H264 · 00:02 · vie','vie'))
            self.assertEqual(e.facts(sound)[1],'')
            app=QApplication.instance() or QApplication([]);box=main.QMessageBox
            for files,default,warned in (((v,a),box.No,True),((clip,sound),box.Yes,False)):
                with patch.object(main.QFileDialog,'getOpenFileNames',return_value=([str(p) for p in files],'')),patch.object(box,'question',return_value=box.No) as ask:
                    self.assertIsNone(main.choose_pairs())
                self.assertEqual(ask.call_args[0][4],default)
                self.assertEqual('⚠' in ask.call_args[0][2],warned)
                self.assertIn('1280×720',ask.call_args[0][2])

    def test_versions(self):
        root=Path(__file__).resolve().parents[1]
        for f in ('extension/manifest.json','package.json'):
            self.assertEqual(json.loads((root/f).read_text('utf8'))['version'],main.VERSION)

    def test_unconfirmed_protection(self):
        """Both stop. Only a mark inside a real MP4 structure is called protected."""
        for data,code in ((box(b'moov',box(b'pssh')),'ERR_DRM_PROTECTED'),(b'\0'*8+b'..encv..','ERR_PROTECTION_UNCONFIRMED')):
            with tempfile.TemporaryDirectory() as folder:
                d=Path(folder);out=d/'out';out.mkdir();(d/'a.m4s').write_bytes(data)
                (d/'a.m3u8').write_text('#EXTM3U\na.m4s\n#EXT-X-ENDLIST');self.media_server(d)
                path,failure,_=self.attempt(self.job('a.m3u8'),out/'x.mp4')
                self.assertIsNone(path);self.assertEqual(failure['code'],code);self.assertFalse((out/'x.mp4').exists())

if __name__=='__main__':
    unittest.main()
