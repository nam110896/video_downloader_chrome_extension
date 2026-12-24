"""Download finite, clear streams. FFmpeg sees local binary media only."""
import http.client as http
import ipaddress, json, math, os, re, shutil, socket, subprocess, sys, tempfile, time
from contextvars import ContextVar
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from defusedxml import ElementTree as ET

class Problem(Exception):
    pass

class ProtectionMarker(Problem):
    """A conservative byte-pattern guard, not a confirmed DRM diagnosis."""
    pass

def require(ok, msg='Định dạng chưa hỗ trợ'):
    if not ok:
        raise Problem(msg)

def target(url):
    u=urlsplit(url)
    require(len(url)<=16384 and url.isascii() and not re.search(r'[\s\\\x00-\x1f]',url)
            and u.scheme in ('https','http') and u.hostname and not u.username
            and '@' not in u.netloc and '%' not in u.hostname
            and u.port in (None,80,443),'URL không hợp lệ')
    port=u.port or (443 if u.scheme=='https' else 80)
    ips=[ipaddress.ip_address(a[4][0]) for a in socket.getaddrinfo(u.hostname,port,type=socket.SOCK_STREAM)]
    require(ips and all(i.is_global and not i.is_multicast and not i.is_reserved and
            (i.version==4 or (i.ipv4_mapped is None and i.sixtofour is None and i.teredo is None))
            for i in ips),'Chặn địa chỉ nội bộ hoặc đặc biệt')
    return u,port,str(ips[0])

_diagnostics=ContextVar('diagnostics',default=None)
_stage=ContextVar('stage',default='playlist')

def diagnostic(stage=None,status=0,code='unknown',**evidence):
    callback=_diagnostics.get()
    if callback:
        callback(dict(stage=stage or _stage.get(),status=status,code=code,**evidence))

def get(url,limit=4*1024**2):
    for attempt in range(3):
        try:
            u,port,ip=target(url)
            cls=http.HTTPSConnection if u.scheme=='https' else http.HTTPConnection
            c=cls(u.hostname,port,timeout=18)
            # Pin the checked address, preserving the original TLS hostname.
            c._create_connection=lambda *a,**kw:socket.create_connection((ip,port),timeout=18)
            try:
                c.request('GET',(u.path or '/')+('?' +u.query if u.query else ''))
                r=c.getresponse()
                diagnostic(status=r.status,code="ok" if r.status==200 else "unknown")
                if r.status>=500:
                    raise OSError()
                require(r.status==200,f'HTTP {r.status}. Hãy phát lại để cập nhật nguồn.')
                b=r.read(limit+1)
                require(0<len(b)<=limit,'Tệp rỗng hoặc quá lớn')
                if r.getheader('Content-Length') and int(r.getheader('Content-Length'))!=len(b):
                    raise OSError()
                return b
            finally:
                c.close()
        except (OSError,http.HTTPException):
            if attempt==2:
                diagnostic(code='network')
                raise Problem('Mất kết nối hoặc hết thời gian chờ')
            time.sleep(attempt+1)

def playlist(url):
    text=get(url).decode('utf-8-sig').strip()
    require(text.startswith('#EXTM3U'),'HLS không hợp lệ')
    require(not re.search(r'^#EXT-X-(?:SESSION-)?KEY:(?!METHOD=NONE(?:,|$))',text,re.M|re.I),'HLS mã hóa')
    require(not re.search(r'^#EXT-X-(?:BYTERANGE|DISCONTINUITY|GAP|PART):?',text,re.M),'HLS chia byte, ngắt quãng hoặc LL-HLS chưa hỗ trợ')
    return [s.strip() for s in text.splitlines() if s.strip()]

def attr(line,name):
    m=re.search(r'(?:[:,])'+name+r'=(?:"([^"]*)"|([^,]*))',line)
    return (m[1] or m[2]) if m else None

def media(url,lines):
    require('#EXT-X-ENDLIST' in lines,'Chỉ tải HLS đã kết thúc')
    files=[]
    for line in lines:
        if line.startswith('#EXT-X-MAP:'):
            require(not files and 'BYTERANGE' not in line)
            files.append(urljoin(url,attr(line,'URI')))
        elif not line.startswith('#'):
            files.append(urljoin(url,line))
    require(0<len(files)<=30000)
    return files

def number(value):
    try:
        n=int(value or 0)
        return n if 0<n<=2**53 else 0
    except (ValueError,TypeError):
        return 0

def hls_quality(line):
    dim=re.fullmatch(r'(\d+)x(\d+)',attr(line,'RESOLUTION') or '')
    return dict(width=number(dim[1]) if dim else 0,height=number(dim[2]) if dim else 0,
                bandwidth=number(attr(line,'AVERAGE-BANDWIDTH') or attr(line,'BANDWIDTH')))

def rank(q):
    return q['height'],q['bandwidth']

def hls(url,q,quality=lambda _:None):
    lines=playlist(url)
    variants=[i for i,l in enumerate(lines) if l.startswith('#EXT-X-STREAM-INF:')]
    if not variants:
        require(q in ('0','auto'),'Không xác định được chất lượng')
        quality(dict(phase='advertised',width=0,height=0,audioMode='unknown'))
        return [media(url,lines)]
    if q=='auto':
        idx=max(variants,key=lambda i:rank(hls_quality(lines[i])))
    else:
        require(q.isdigit() and int(q)<len(variants),'Không xác định được chất lượng')
        idx=variants[int(q)]
    require(idx+1<len(lines) and not lines[idx+1].startswith('#'),'Playlist thiếu URL video')
    video=urljoin(url,lines[idx+1])
    streams=[media(video,playlist(video))]
    group=attr(lines[idx],'AUDIO')
    choices=[l for l in lines if l.startswith('#EXT-X-MEDIA:') and attr(l,'TYPE')=='AUDIO' and group and attr(l,'GROUP-ID')==group]
    if group:require(choices,'Không tìm thấy nhóm âm thanh được khai báo')
    if choices:
        track=max(choices,key=lambda l:(attr(l,'DEFAULT')=='YES',attr(l,'AUTOSELECT')=='YES'))
        if attr(track,'URI'):
            audio=urljoin(url,attr(track,'URI'))
            streams.append(media(audio,playlist(audio)))
    quality(dict(phase='advertised',audioMode='separate' if len(streams)>1 else 'unknown',**hls_quality(lines[idx])))
    return streams

def dash(url,q,quality=lambda _:None):
    root=ET.fromstring(get(url))
    for e in root.iter():
        e.tag=e.tag.split('}')[-1]
        require(e.tag!='ContentProtection','DASH được bảo vệ')
    require(root.tag=='MPD' and root.get('type','static')=='static' and len(root.findall('Period'))==1,'Cần DASH tĩnh, một Period')
    period=root.find('Period')
    videos=[]; audios=[]
    def inherited(a,r,k):return r.get(k) or a.get(k) or ''
    def dimensions(a,r):return dict(width=number(inherited(a,r,'width')),height=number(inherited(a,r,'height')),bandwidth=number(inherited(a,r,'bandwidth')))
    def supported(a,r):
        keys=set()
        for node in (root,period,a,r):
            t=node.find('SegmentTemplate')
            if t is not None:keys.update(t.attrib)
        return {'media','initialization'}<=keys
    for a in period.findall('AdaptationSet'):
        for r in a.findall('Representation'):
            kind=inherited(a,r,'contentType') or inherited(a,r,'mimeType').split('/')[0]
            if kind=='audio':
                audios.append((a,r))
            elif (kind=='video' or inherited(a,r,'height')) and (q=='auto' or r.get('id','')==q) and supported(a,r):
                videos.append((a,r))
    if q=='auto' and videos:
        videos=[max(videos,key=lambda pair:rank(dimensions(*pair)))]
    require(len(videos)==1,'Không xác định được chất lượng')
    valid_audio=[(a,r) for a,r in audios if supported(a,r)]
    require(not audios or valid_audio,'Không hỗ trợ track âm thanh DASH')
    quality(dict(phase='advertised',audioMode='separate' if valid_audio else 'unknown',**dimensions(*videos[0])))
    streams=[]
    for a,r in videos+valid_audio[:1]:
        base=url
        template={}; timeline=None
        for node in [root,period,a,r]:
            if node.findtext('BaseURL'):
                base=urljoin(base,node.findtext('BaseURL').strip())
            t=node.find('SegmentTemplate')
            if t is not None:
                template.update(t.attrib)
                if t.find('SegmentTimeline') is not None:
                    timeline=t.find('SegmentTimeline')
        require('media' in template and 'initialization' in template,'Cần DASH SegmentTemplate với initialization')
        num=int(template.get('startNumber','1'))
        def resolve(pattern,stamp):
            def sub(m):
                val={'RepresentationID':r.get('id'),'Bandwidth':r.get('bandwidth'),'Time':stamp,'Number':num}[m[1]]
                require(val is not None)
                return str(val).zfill(int(m[2] or 0))
            path=re.sub(r'\$(RepresentationID|Bandwidth|Time|Number)(?:%0(\d{1,2})d)?\$',sub,pattern)
            require('$' not in path)
            return urljoin(base,path)
        files=[resolve(template['initialization'],0)]
        if timeline is not None:
            spans=[(s.get('t'),int(s.get('d')),int(s.get('r',0))+1) for s in timeline.findall('S')]
        else:
            match=re.fullmatch(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?',period.get('duration') or root.get('mediaPresentationDuration',''))
            require(match)
            seconds=sum(float(x or 0)*scale for x,scale in zip(match.groups(),[3600,60,1]))
            dur=int(template['duration'])
            spans=[(0,dur,math.ceil(seconds*int(template.get('timescale',1))/dur))]
        stamp=0
        for start,dur,count in spans:
            require(0<count<=30000 and len(files)+count<=30001 and dur>0)
            if start is not None:
                stamp=int(start)
            for _ in range(count):
                files.append(resolve(template['media'],stamp))
                stamp+=dur
                num+=1
        require(len(files)>1)
        streams.append(files)
    return streams

def tool(name):
    exe=Path(getattr(sys,'_MEIPASS',Path(__file__).parent))/(name+'.exe')
    path=str(exe) if exe.exists() else (shutil.which(name) if os.name!='nt' else None)
    require(path,'Thiếu '+name)
    return path

def run(args,cancel):
    with subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)) as p:
        while True:
            try:
                out=p.communicate(timeout=.25)[0]
                break
            except subprocess.TimeoutExpired:
                if cancel():
                    p.kill();p.wait()
                    raise Problem('Đã hủy')
        require(p.returncode==0,'Không thể ghép hoặc đọc MP4. Kiểm tra codec và dung lượng.')
        return out

def save(job,dest,report,cancel,observe=None,quality=lambda _:None):
    token=_diagnostics.set(observe)
    st=_stage.set('playlist')
    try:
        return _save(job,dest,report,cancel,quality)
    except Exception as exc:
        # Map known internal errors to fixed codes. Never send exception strings.
        msg=str(exc)
        if re.match(r'^HTTP \d{3}',msg):
            pass # exact HTTP status was already emitted
        elif msg=='Đã hủy':
            diagnostic(code='cancelled')
        elif isinstance(exc,ProtectionMarker):
            pass # already reported as a suspected marker with bounded evidence
        elif any(k in msg for k in ('mã hóa','bảo vệ')):
            diagnostic('format',code='protected')
        elif 'dung lượng' in msg:
            diagnostic(code='storage')
        elif _stage.get()=='merge':
            diagnostic(code='merge')
        elif isinstance(exc,(ValueError,IndexError,KeyError,ET.ParseError)) or (_stage.get()=='playlist' and isinstance(exc,Problem) and 'kết nối' not in msg):
            diagnostic('format',code='format')
        else:
            diagnostic(code='unknown')
        raise
    finally:
        _stage.reset(st)
        _diagnostics.reset(token)

def _save(job,dest,report,cancel,quality):
    ff,probe=tool('ffmpeg'),tool('ffprobe')
    require(not dest.exists() and dest.suffix.lower()=='.mp4','Chọn tên MP4 mới')
    streams={'hls':hls,'dash':dash}[job['type']](job['url'],job['quality'],quality)
    diagnostic('format',code='ok')
    _stage.set('segment')
    total=sum(map(len,streams));done=size=0
    begin=time.monotonic()
    with tempfile.TemporaryDirectory(dir=dest.parent) as folder:
        temp=Path(folder)
        args=[ff,'-v','error','-nostdin','-n']
        for i,stream in enumerate(streams):
            path=temp/f'{i}.bin'
            with path.open('wb') as f:
                for url in stream:
                    require(not cancel(),'Đã hủy')
                    b=get(url,64*1024**2)
                    markers=[k.decode('ascii') for k in (b'pssh',b'encv',b'enca') if k in b[:1048576]]
                    if markers:
                        diagnostic(code='protection_marker',markers=markers,part=done+1,totalParts=total,stream=i+1)
                        raise ProtectionMarker(f'Nghi ngờ dấu hiệu bảo vệ ở phần {done+1}/{total} (chưa xác nhận DRM). Xuất báo cáo TXT để kiểm tra.')
                    size+=len(b)
                    require(shutil.disk_usage(temp).free>size+len(b)+32*1024**2,'Thiếu dung lượng')
                    f.write(b);done+=1
                    elapsed=time.monotonic()-begin
                    report(int(95*done/total),f'{done}/{total} • {size/1048576:.1f} MB • {size/1048576/max(.01,elapsed):.1f} MB/s • còn ~{elapsed*(total-done)/done:.0f}s')
            args+=['-protocol_whitelist','file','-format_whitelist','mov,mpegts,aac,matroska,webm','-i',str(path)]
        _stage.set('merge')
        diagnostic(code='started')
        report(96,'Đang ghép MP4')
        out=temp/'result.mp4'
        run(args+['-map','0:v:0','-map','1:a:0' if len(streams)>1 else '0:a:0?','-c','copy','-movflags','+faststart',str(out)],cancel)
        info=json.loads(run([probe,'-v','error','-show_entries','stream=codec_type,codec_name,width,height:format=duration','-of','json',str(out)],cancel))
        kinds={s['codec_type'] for s in info['streams'] if s.get('codec_name')}
        require('video' in kinds and (len(streams)==1 or 'audio' in kinds) and float(info['format']['duration'])>0,'MP4 không hợp lệ')
        require(not cancel(),'Đã hủy')
        if os.name=='nt':
            out.rename(dest)
        else:
            os.link(out,dest)
        video=next(s for s in info['streams'] if s.get('codec_type')=='video')
        quality(dict(phase='verified',width=number(video.get('width')),height=number(video.get('height')),audio='audio' in kinds,audioMode='separate' if len(streams)>1 else 'single'))
        diagnostic('verify',code='ok')
        report(100,'Hoàn tất')

def convert_recording(source,dest,report,cancel):
    """Transcode a local WebM chosen in the desktop UI only."""
    require(source.is_file() and source.suffix.lower()=='.webm','Chọn bản ghi WebM')
    require(not dest.exists() and dest.suffix.lower()=='.mp4','Chọn tên MP4 mới')
    report(96,'Đang chuyển WebM sang MP4')
    with tempfile.TemporaryDirectory(dir=dest.parent) as folder:
        out=Path(folder)/'recording.mp4'
        run([tool('ffmpeg'),'-v','error','-nostdin','-n','-protocol_whitelist','file',
             '-f','matroska','-i',str(source),'-map','0:v:0','-map','0:a:0',
             '-fps_mode','vfr','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',
             '-c:a','aac','-b:a','160k','-movflags','+faststart',str(out)],cancel)
        data=json.loads(run([tool('ffprobe'),'-v','error','-show_entries',
            'stream=codec_name:format=duration','-of','json',str(out)],cancel))
        require({s['codec_name'] for s in data['streams']}=={'h264','aac'}
                and float(data['format']['duration'])>0,'MP4 không hợp lệ')
        require(not cancel(),'Đã hủy')
        if os.name=='nt':
            out.rename(dest)
        else:
            os.link(out,dest)
        report(100,'Hoàn tất')
