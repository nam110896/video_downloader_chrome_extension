"""Download finite, clear streams. FFmpeg sees local binary media only."""
import http.client as http
import base64, calendar, errno, hashlib, ipaddress, itertools, json, math, os, re, shutil, socket, subprocess, sys, tempfile, threading, time
from collections import deque
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from contextvars import ContextVar, copy_context
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit
from defusedxml import ElementTree as ET

class Problem(Exception):
    """An expected failure. code and detail hold fixed identifiers and numbers only."""
    def __init__(self,msg='',code=None,**detail):
        super().__init__(msg)
        self.code=code
        self.detail=detail

class ProtectionMarker(Problem):
    """A conservative byte-pattern guard, not a confirmed DRM diagnosis."""
    pass

class Refused(Problem):
    """The server answered with a final HTTP error."""

class Offline(Problem):
    """No answer after every retry. The finished part stays on disk for a later resume."""

class Busy(OSError):
    """A temporary HTTP error. Wait, then retry with fewer parallel requests."""
    def __init__(self,seconds=0,refused=None):
        super().__init__('busy')
        self.seconds=seconds
        self.refused=refused  # What to report when no attempt is left.

def require(ok, msg='Định dạng chưa hỗ trợ',code=None,**detail):
    if not ok:
        raise Problem(msg,code,**detail)

# The real name of this program. Never the name of a browser.
HEADERS={'User-Agent':'VideoStreamDownloader (Windows Companion)','Accept':'*/*'}
# Say what the server answered, and a cause only when the server confirmed it.
SAYS={'ERR_HTTP_401':'Máy chủ trả về HTTP 401. Chưa xác định được nguyên nhân cụ thể.',
      'ERR_HTTP_403':'Máy chủ từ chối truy cập (HTTP 403). Chưa xác định được nguyên nhân cụ thể.',
      'ERR_HTTP_404':'Máy chủ không tìm thấy nguồn (HTTP 404). Tải lại trang, phát video rồi quét lại.',
      'ERR_HTTP_429':'Máy chủ báo quá nhiều yêu cầu (HTTP 429). Đợi một lúc rồi thử lại.',
      'ERR_HTTP_5XX':'Máy chủ của nguồn đang lỗi (HTTP {}). Hãy thử lại sau.',
      'ERR_UNKNOWN_HTTP_FAILURE':'Máy chủ trả về mã không mong đợi (HTTP {}).',
      'ERR_REDIRECT_BLOCKED':'HTTP {}. Máy chủ chuyển hướng sang địa chỉ khác. Companion không đi theo để bảo vệ máy.',
      'ERR_URL_EXPIRED':'Liên kết đã hết hạn (HTTP {}). Phát lại video để lấy nguồn mới rồi thử lại.',
      'ERR_ACCESS_DENIED':'Máy chủ xác nhận nguồn này bị giới hạn truy cập (HTTP {}) nên không tải được bằng cách được hỗ trợ.'}
TEMPORARY={429,500,502,503,504,520,521,522,523,524}
PATIENCE=60          # longest wait that a server may ask for, in seconds
MIMES={'application/vnd.apple.mpegurl','application/x-mpegurl','audio/mpegurl','audio/x-mpegurl','application/dash+xml',
       'video/mp2t','video/mp4','audio/mp4','application/octet-stream','application/xml','text/xml','application/json','text/html','text/plain'}

def http_code(status):
    if status>=500:
        return 'ERR_HTTP_5XX'
    return f'ERR_HTTP_{status}' if status in (401,403,404,429) else 'ERR_UNKNOWN_HTTP_FAILURE'

def expired(url):
    """Whether the address itself states an expiry time that has passed."""
    u=urlsplit(url);text=u.path+'?'+u.query;ends=[]
    m=re.search(r'[/?&=~](?:expires?|exp)[=/](\d{10})(?=[/&~?]|$)',text,re.I)
    if m:
        ends.append(int(m[1]))
    start=re.search(r'[?&]X-Amz-Date=(\d{8}T\d{6})Z(?=&|$)',text);length=re.search(r'[?&]X-Amz-Expires=(\d{1,7})(?=&|$)',text)
    try:
        if start and length:
            ends.append(calendar.timegm(time.strptime(start[1],'%Y%m%dT%H%M%S'))+int(length[1]))
        # Only the time is read from a token. It is not checked, kept or sent anywhere.
        for token in re.findall(r'eyJ[\w-]*\.([\w-]{2,8192})\.[\w-]+',text):
            end=json.loads(base64.urlsafe_b64decode(token+'='*(-len(token)%4))).get('exp')
            if type(end) is int:
                ends.append(end)
    except (ValueError,AttributeError):
        pass
    return bool(ends) and min(ends)<time.time()

def retry_after(value):
    """Seconds from a Retry-After header: a number or a date."""
    value=str(value or '').strip()
    if re.fullmatch(r'\d{1,9}',value):
        return int(value)
    try:
        return max(0,math.ceil(parsedate_to_datetime(value).timestamp()-time.time()))
    except (ValueError,TypeError,OverflowError):
        return 0

def refusal(r,url,ms):
    """Turn an HTTP error into a fixed code, from what the server said."""
    status=r.status
    mime=str(r.getheader('Content-Type') or '').split(';')[0].strip().lower()
    facts=dict(status=status,mime=mime if mime in MIMES else 'other' if mime else 'missing',redirects=int(300<=status<400),requestMs=ms)
    code='ERR_REDIRECT_BLOCKED' if 300<=status<400 else http_code(status)
    if status in (401,403,410):
        try:
            text=r.read(4096)
        except (OSError,http.HTTPException):
            text=b''
        if expired(url) or b'<Code>ExpiredToken</Code>' in text or b'<Message>Request has expired</Message>' in text:
            code='ERR_URL_EXPIRED'
        elif r.getheader('cf-mitigated')=='challenge':
            code='ERR_ACCESS_DENIED';facts['reason']='challenge'
        elif status==401 and isinstance(r.getheader('WWW-Authenticate'),str):
            code='ERR_ACCESS_DENIED';facts['reason']='login'
    return Refused(SAYS[code].format(status),code,**facts)

def check(url):
    u=urlsplit(url)
    require(len(url)<=16384 and url.isascii() and not re.search(r'[\s\\\x00-\x1f]',url)
            and u.scheme in ('https','http') and u.hostname and not u.username
            and '@' not in u.netloc and '%' not in u.hostname
            and u.port in (None,80,443),'URL không hợp lệ')
    return u,u.port or (443 if u.scheme=='https' else 80)

def target(url):
    """Resolve a URL to at most three checked addresses, alternating IPv6 and IPv4."""
    u,port=check(url)
    ips=[ipaddress.ip_address(a[4][0]) for a in socket.getaddrinfo(u.hostname,port,type=socket.SOCK_STREAM)]
    require(ips and all(i.is_global and not i.is_multicast and not i.is_reserved and
            (i.version==4 or (i.ipv4_mapped is None and i.sixtofour is None and i.teredo is None))
            for i in ips),'Chặn địa chỉ nội bộ hoặc đặc biệt')
    ips=list(dict.fromkeys(ips))
    first=ips[0].version
    same=[i for i in ips if i.version==first];other=[i for i in ips if i.version!=first]
    mixed=[i for pair in itertools.zip_longest(same,other) for i in pair if i]
    return u,port,[str(i) for i in mixed[:3]]

SEGMENT=64*1024**2   # largest accepted segment
BUFFER=96*1024**2    # finished segments waiting for an earlier one
ATTEMPTS=4

class Pool:
    """Connections and the adaptive request limit of one download."""
    def __init__(self,ceiling=8):
        self.lock=threading.Lock()
        self.stop=threading.Event()
        self.idle={}     # (scheme, host, port) -> open connections
        self.working={}  # (scheme, host, port) -> address that last connected
        self.active=set()
        self.ceiling=self.limit=ceiling
        self.streak=0
        self.cut=-math.inf

    def take(self,key):
        with self.lock:
            free=self.idle.get(key)
            c=free.pop() if free else None
            if c:
                self.active.add(c)
            return c

    def track(self,c):
        with self.lock:
            self.active.add(c)

    def give(self,key,c,keep):
        with self.lock:
            self.active.discard(c)
            if keep and not self.stop.is_set():
                self.idle.setdefault(key,[]).append(c)
                return
        c.close()

    def clear(self):
        with self.lock:
            free=[c for group in self.idle.values() for c in group]
            self.idle.clear()
        for c in free:
            c.close()

    def abort(self):
        """Wake blocked readers so that cancelling does not wait for a timeout."""
        self.stop.set()
        with self.lock:
            busy=list(self.active)
        for c in busy:
            try:
                c.sock.shutdown(socket.SHUT_RDWR)
            except (OSError,AttributeError):
                pass
        self.clear()

    def pause(self,seconds):
        self.stop.wait(seconds)

    def slower(self):
        with self.lock:
            self.streak=0
            # Parallel requests often fail together. Count them as one signal.
            if time.monotonic()-self.cut>=3:
                self.cut=time.monotonic()
                self.limit=max(1,self.limit//2)

    def faster(self):
        with self.lock:
            self.streak+=1
            if self.streak>=40 and self.limit<self.ceiling:
                self.limit+=1
                self.streak=0

shared=Pool()
_pool=ContextVar('pool',default=shared)
_diagnostics=ContextVar('diagnostics',default=None)
_stage=ContextVar('stage',default='playlist')
_steps=ContextVar('steps',default=None)
_manifest=ContextVar('manifest',default='first')  # which playlist is being read

class Steps:
    """Report pipeline steps. Callers pass only fixed words, codec names and numbers."""
    def __init__(self,send):
        self.send=send;self.name=None

    def begin(self,name,**meta):
        self.name=name
        self.send(dict(step=name,status='started',**meta))

    def end(self,**meta):
        self.send(dict(step=self.name,status='ok',**meta));self.name=None

def begin(name,**meta):
    if _steps.get():
        _steps.get().begin(name,**meta)

def end(**meta):
    if _steps.get():
        _steps.get().end(**meta)

def diagnostic(stage=None,status=0,code='unknown',**evidence):
    callback=_diagnostics.get()
    if callback:
        callback(dict(stage=stage or _stage.get(),status=status,code=code,**evidence))

def connect(url,key,pool):
    u,port,ips=target(url)
    ips.sort(key=lambda ip:ip!=pool.working.get(key))
    cls=http.HTTPSConnection if u.scheme=='https' else http.HTTPConnection
    for n,ip in enumerate(ips):
        # Do not wait long on an unreachable address while another one remains.
        c=cls(u.hostname,port,timeout=18 if n==len(ips)-1 else 6)
        # Pin the checked address, preserving the original TLS hostname.
        c._create_connection=lambda *a,ip=ip,limit=c.timeout,**kw:socket.create_connection((ip,port),timeout=limit)
        try:
            c.connect()
            c.sock.settimeout(18)
            pool.working[key]=ip
            pool.track(c)
            return c
        except OSError:
            c.close()
            if n==len(ips)-1:
                raise

def fetch(c,url,u,key,limit,pool):
    """Read one response. Keep the connection only after a complete body."""
    keep=False
    try:
        require(not pool.stop.is_set(),'Đã hủy')
        began=time.monotonic()
        c.request('GET',(u.path or '/')+('?' +u.query if u.query else ''),headers=HEADERS)
        r=c.getresponse()
        ms=int((time.monotonic()-began)*1000)
        diagnostic(status=r.status,code='ok' if r.status==200 else 'unknown')
        if r.status!=200:
            error=refusal(r,url,ms)
            if r.status not in TEMPORARY:
                raise error
            wait=retry_after(r.getheader('Retry-After'))
            if wait:
                error.detail['wait']=wait
            if wait>PATIENCE:
                raise error  # Coming back earlier would ignore the server.
            raise Busy(wait,error)
        b=r.read(limit+1)
        require(0<len(b)<=limit,'Tệp rỗng hoặc quá lớn')
        if r.getheader('Content-Length') and int(r.getheader('Content-Length'))!=len(b):
            raise OSError()
        keep=r.isclosed() and not r.will_close
        return b
    finally:
        pool.give(key,c,keep)

def get(url,limit=4*1024**2):
    pool=_pool.get()
    u,port=check(url)
    key=(u.scheme,u.hostname,port)
    c=pool.take(key)
    tries=0
    if c:
        try:
            b=fetch(c,url,u,key,limit,pool)
            pool.faster()
            return b
        except Busy as e:
            tries=1
            pool.slower()
            pool.pause(e.seconds or 1)
        except (OSError,http.HTTPException):
            pass  # The server may have closed an idle connection. Start fresh.
    for attempt in range(ATTEMPTS):
        require(not pool.stop.is_set(),'Đã hủy')
        try:
            b=fetch(connect(url,key,pool),url,u,key,limit,pool)
            pool.faster()
            return b
        except (OSError,http.HTTPException) as e:
            require(not pool.stop.is_set(),'Đã hủy')
            pool.slower()
            if attempt==ATTEMPTS-1:
                tries+=ATTEMPTS
                if isinstance(e,Busy):
                    e.refused.detail['attempts']=tries
                    raise e.refused
                diagnostic(code='network')
                late=isinstance(e,TimeoutError)
                raise Offline('Mất kết nối hoặc hết thời gian chờ','ERR_NETWORK_TIMEOUT' if late else None,
                              reason='timeout' if late else 'network',attempts=tries)
            pool.pause(getattr(e,'seconds',0) or attempt+1)

def join(base,path):
    """Resolve an address in a playlist as a browser does. Existing escapes and the query stay as they are."""
    return re.sub(r'[^!-~]+',lambda m:quote(m[0]),urljoin(base,path))

def playlist(url,role='first'):
    _manifest.set(role)
    data=get(url)
    try:
        text=data.decode('utf-8-sig').strip()
    except UnicodeDecodeError:
        text=''
    require(text.startswith('#EXTM3U'),'Máy chủ không trả về playlist HLS','ERR_MANIFEST_INVALID',**({'reason':'web_page'} if text.startswith('<') else {}))
    require(not re.search(r'^#EXT-X-(?:SESSION-)?KEY:(?!METHOD=NONE(?:,|$))',text,re.M|re.I),'HLS mã hóa')
    tag=re.search(r'^#EXT-X-(BYTERANGE|DISCONTINUITY|GAP|PART|PART-INF|PRELOAD-HINT)(?=:|\s|$)',text,re.M)
    require(not tag,'HLS chia byte, ngắt quãng hoặc LL-HLS chưa hỗ trợ','ERR_UNSUPPORTED_FORMAT',reason=tag and tag[1].lower())
    return [s.strip() for s in text.splitlines() if s.strip()]

def attr(line,name):
    m=re.search(r'(?:[:,])'+name+r'=(?:"([^"]*)"|([^,]*))',line)
    return (m[1] or m[2]) if m else None

def media(url,lines):
    require(not any(l.startswith('#EXT-X-STREAM-INF:') for l in lines),'Playlist con lại là master','ERR_UNSUPPORTED_FORMAT',reason='nested_master')
    require('#EXT-X-ENDLIST' in lines,'Chỉ tải HLS đã kết thúc','ERR_UNSUPPORTED_FORMAT',reason='live')
    files=[]
    for line in lines:
        if line.startswith('#EXT-X-MAP:'):
            require(not files and 'BYTERANGE' not in line)
            files.append(join(url,attr(line,'URI')))
        elif not line.startswith('#'):
            files.append(join(url,line))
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

def pick_audio(choices,wanted,lines):
    """Audio rendition inside the group of the chosen video. Never one from another group."""
    if wanted=='auto':
        return max(choices,key=lambda l:(attr(l,'DEFAULT')=='YES',attr(l,'AUTOSELECT')=='YES'))
    every=[l for l in lines if l.startswith('#EXT-X-MEDIA:') and attr(l,'TYPE')=='AUDIO']
    require(wanted.isdigit() and int(wanted)<len(every),'Không còn track âm thanh đã chọn','ERR_AUDIO_NOT_FOUND',track='audio')
    # Each quality can have its own group, so look for the same name and language there.
    same=[l for l in choices if all(attr(l,k)==attr(every[int(wanted)],k) for k in ('NAME','LANGUAGE'))]
    require(same,'Track âm thanh đã chọn không thuộc chất lượng này','ERR_AUDIO_INCOMPATIBLE',track='audio')
    return same[0]

def hls(url,q,quality=lambda _:None,audio='auto'):
    begin('classify')
    lines=playlist(url)
    variants=[i for i,l in enumerate(lines) if l.startswith('#EXT-X-STREAM-INF:')]
    end(kind='master' if variants else 'media')
    if not variants:
        begin('parse')
        require(q in ('0','auto'),'Không xác định được chất lượng','ERR_QUALITY_NOT_FOUND')
        quality(dict(phase='advertised',width=0,height=0,audioMode='unknown'))
        files=media(url,lines)
        end(parts=len(files))
        return [files]
    begin('parse');end(variants=len(variants))
    begin('video')
    if q=='auto':
        idx=max(variants,key=lambda i:rank(hls_quality(lines[i])))
    else:
        require(q.isdigit() and int(q)<len(variants),'Không xác định được chất lượng','ERR_QUALITY_NOT_FOUND')
        idx=variants[int(q)]
    require(idx+1<len(lines) and not lines[idx+1].startswith('#'),'Playlist thiếu URL video')
    video=join(url,lines[idx+1])
    streams=[media(video,playlist(video,'video'))]
    size=hls_quality(lines[idx])
    end(width=size['width'],height=size['height'],parts=len(streams[0]))
    begin('audio')
    group=attr(lines[idx],'AUDIO')
    choices=[l for l in lines if l.startswith('#EXT-X-MEDIA:') and attr(l,'TYPE')=='AUDIO' and group and attr(l,'GROUP-ID')==group]
    if audio=='none':group='';choices=[];audio='auto'
    if group:require(choices,'Không tìm thấy nhóm âm thanh được khai báo','ERR_AUDIO_NOT_FOUND',track='audio')
    require(choices or audio=='auto','Chất lượng này không có track âm thanh riêng','ERR_AUDIO_INCOMPATIBLE',track='audio')
    if choices:
        track=pick_audio(choices,audio,lines)
        if attr(track,'URI'):
            sound=join(url,attr(track,'URI'))
            streams.append(media(sound,playlist(sound,'audio')))
    separate=len(streams)>1
    end(mode='separate' if separate else 'unknown',parts=len(streams[1]) if separate else 0)
    quality(dict(phase='advertised',audioMode='separate' if separate else 'unknown',**size))
    return streams

def dash(url,q,quality=lambda _:None,audio='auto'):
    begin('classify')
    data=get(url)
    try:
        root=ET.fromstring(data)
    except ET.ParseError:
        raise Problem('Máy chủ không trả về manifest DASH','ERR_MANIFEST_INVALID')
    end(kind='dash');begin('parse')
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
    end(variants=len(videos));begin('video')
    require(len(videos)==1,'Không xác định được chất lượng','ERR_QUALITY_NOT_FOUND')
    valid_audio=[(a,r) for a,r in audios if supported(a,r)]
    require(not audios or valid_audio,'Không hỗ trợ track âm thanh DASH','ERR_UNSUPPORTED_FORMAT',track='audio')
    if audio=='none':valid_audio=[]
    elif audio!='auto':
        valid_audio=[(a,r) for a,r in valid_audio if r.get('id')==audio]
        require(valid_audio,'Không còn track âm thanh đã chọn','ERR_AUDIO_NOT_FOUND',track='audio')
    elif valid_audio:
        # Stay in one AdaptationSet: another one can be a different language.
        kind=lambda pair:inherited(*pair,'mimeType').split('/')[-1]
        home=next((p for p in valid_audio if kind(p)==kind(videos[0])),valid_audio[0])[0]
        valid_audio=[max((p for p in valid_audio if p[0] is home),key=lambda p:number(inherited(*p,'bandwidth')))]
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
            return join(base,path)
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
        if len(streams)==1:
            size=dimensions(a,r)
            end(width=size['width'],height=size['height'],parts=len(files));begin('audio')
    separate=len(streams)>1
    end(mode='separate' if separate else 'unknown',parts=len(streams[1]) if separate else 0)
    return streams

PARENTS={b'moov',b'trak',b'mdia',b'minf',b'stbl',b'moof',b'traf'}
LOCKED={b'encv',b'enca',b'enct',b'encs',b'encm'}

def boxes(data,pos,end):
    while end-pos>=8:
        size=int.from_bytes(data[pos:pos+4],'big');head=8
        if size==1:
            size=int.from_bytes(data[pos+8:pos+16],'big');head=16
        elif size==0:
            size=end-pos
        require(head<=size<=end-pos,'Đoạn MP4 bị hỏng')
        yield data[pos+4:pos+8],pos+head,pos+size
        pos+=size

def locked(data,pos,end,depth=0):
    require(depth<=8,'Đoạn MP4 bị hỏng')
    for kind,a,b in boxes(data,pos,end):
        found=[]
        if kind==b'pssh':
            found=['pssh']
        elif kind==b'stsd':
            # Skip version, flags and entry count. Sample entries are short, so
            # searching one for its protection box is safe.
            for k,x,y in boxes(data,a+8,b):
                if k in LOCKED or b'sinf' in data[x:y]:
                    found=[k.decode('ascii') if k in LOCKED else 'sinf']
                    break
        elif kind in PARENTS:
            found=locked(data,a,b,depth+1)
        if found:
            return found
    return []

TOP={b'ftyp',b'styp',b'moov',b'moof',b'mdat',b'sidx',b'ssix',b'emsg',b'prft',b'pssh',b'free',b'skip',b'wide',b'uuid',b'meta'}

def protected(data):
    """Return DRM signs found in the MP4 structure, never in compressed samples."""
    if data[:1]==b'G' and data[188:189] in (b'',b'G') and len(data)>=188:
        return []  # MPEG-TS. HLS encryption is rejected through EXT-X-KEY.
    if data[:3]==b'ID3' or (data[:1]==b'\xff' and data[1:2] and data[1]&0xf0==0xf0):
        return []  # AAC, optionally preceded by ID3.
    if data[4:8] in TOP:
        return locked(data,0,len(data))
    # Unknown container: keep the conservative search.
    return [k.decode('ascii') for k in (b'pssh',b'encv',b'enca') if k in data[:1048576]]

def tool(name):
    exe=Path(getattr(sys,'_MEIPASS',Path(__file__).parent))/(name+'.exe')
    path=str(exe) if exe.exists() else (shutil.which(name) if os.name!='nt' else None)
    require(path,'Thiếu '+name,'ERR_FFMPEG_FAILED',reason='tool_missing')
    return path

# FFmpeg messages can quote paths, so only these fixed reasons leave this module.
REASONS=(('No space left','no_space'),('Permission denied','permission'),
         ('matches no streams','no_stream'),('Invalid data found','invalid_data'),
         ('moov atom not found','invalid_data'),('codec not currently supported','unsupported_codec'),
         ('incorrect codec parameters','unsupported_codec'))

def run(args,cancel,code='ERR_FFMPEG_FAILED'):
    try:
        p=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                           creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except OSError:
        raise Problem('Không chạy được FFmpeg hoặc FFprobe.','ERR_FFMPEG_FAILED',reason='tool_missing')
    with p:
        while True:
            try:
                out,err=p.communicate(timeout=.25)
                break
            except subprocess.TimeoutExpired:
                if cancel():
                    p.kill();p.wait()
                    raise Problem('Đã hủy')
    if p.returncode:
        text=err.decode('utf8','replace')
        reason=next((name for part,name in REASONS if part in text),'other')
        # Windows reports a negative FFmpeg code as an unsigned number.
        status=p.returncode-2**32 if p.returncode>=2**31 else p.returncode
        raise Problem('FFmpeg không đọc hoặc ghép được dữ liệu.',
                      'ERR_DISK_FULL' if reason=='no_space' else code,exit=status,reason=reason)
    return out

def hold(f):
    """Lock an open file for this process. Raises OSError when it is taken."""
    if os.name=='nt':
        import msvcrt
        msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
    else:
        import fcntl
        fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)

class Part:
    """Unfinished tracks next to the target file, kept for a later resume.

    The folder name is a digest of the segment list, so data is reused only for
    exactly the same source and quality. No address is written to disk.
    """
    PATTERN=re.compile(r'\.vsd-[0-9a-f]{24}\.part')
    FILES={'lock','state.json','state.tmp','0.bin','1.bin','result.mp4','result.mkv'}
    KEEP=24*3600

    def __init__(self,parent,streams):
        digest=hashlib.sha256(json.dumps(streams).encode()).hexdigest()[:24]
        self.folder=parent/f'.vsd-{digest}.part'
        self.prune(parent)
        self.folder.mkdir(exist_ok=True)
        self.lock=(self.folder/'lock').open('ab')
        try:
            hold(self.lock)
        except OSError:
            self.lock.close()
            raise Problem('Nguồn này đang được tải','ERR_BUSY')
        for name in ('result.mp4','result.mkv'):
            (self.folder/name).unlink(missing_ok=True)
        try:
            saved=json.loads((self.folder/'state.json').read_text('utf8'))
            require(len(saved)==len(streams))
            self.tracks=[[int(n),int(size)] for n,size in saved]
            for i,(n,size) in enumerate(self.tracks):
                require(0<=n<=len(streams[i]) and 0<=size<=self.path(i).stat().st_size)
        except (OSError,ValueError,TypeError,Problem):
            self.tracks=[[0,0] for _ in streams]
        self.files=[]
        for i,(_,size) in enumerate(self.tracks):
            f=self.path(i).open('ab')
            f.truncate(size)
            self.files.append(f)
        self.saved=time.monotonic()

    def path(self,i):
        return self.folder/f'{i}.bin'

    def append(self,i,b):
        self.files[i].write(b)
        self.tracks[i][0]+=1
        self.tracks[i][1]+=len(b)
        if time.monotonic()-self.saved>=5:
            self.checkpoint()

    def checkpoint(self):
        for f in self.files:
            f.flush()
            os.fsync(f.fileno())
        temp=self.folder/'state.tmp'
        temp.write_text(json.dumps(self.tracks),'utf8')
        os.replace(temp,self.folder/'state.json')
        self.saved=time.monotonic()

    def finish(self):
        for f in self.files:
            f.close()

    def keep(self):
        try:
            self.checkpoint()
        finally:
            self.finish()
            self.lock.close()

    def discard(self):
        self.finish()
        self.lock.close()
        shutil.rmtree(self.folder,ignore_errors=True)

    @classmethod
    def prune(cls,parent):
        """Remove our own leftovers after a day, and nothing else."""
        for folder in parent.glob('.vsd-*.part'):
            try:
                if (not cls.PATTERN.fullmatch(folder.name) or folder.is_symlink() or not folder.is_dir()
                        or {f.name for f in folder.iterdir()}-cls.FILES):
                    continue
                newest=max((f.stat().st_mtime for f in folder.iterdir()),default=folder.stat().st_mtime)
                if time.time()-newest<cls.KEEP:
                    continue
                with (folder/'lock').open('ab') as f:
                    hold(f)
                shutil.rmtree(folder,ignore_errors=True)
            except OSError:
                continue

class Meter:
    """Download rate over the last few seconds."""
    def __init__(self):
        self.reset()

    def reset(self):
        self.points=deque([(time.monotonic(),0)]);self.total=0

    def add(self,n):
        self.total+=n
        self.points.append((time.monotonic(),self.total))

    def rate(self):
        now=time.monotonic()
        while len(self.points)>2 and now-self.points[1][0]>6:
            self.points.popleft()
        start,size=self.points[0]
        return (self.total-size)/max(.25,now-start)

def transfer(streams,begin,pool,cancel,paused,arrived,write,tick):
    """Fetch segments in parallel. Each track is written strictly in order."""
    ahead=list(begin);head=list(begin);ready={};jobs={};held=biggest=0
    workers=ThreadPoolExecutor(pool.ceiling,thread_name_prefix='segment')
    try:
        while any(head[i]<len(s) for i,s in enumerate(streams)):
            require(not cancel(),'Đã hủy')
            # Fewer requests at once when segments are large, to bound memory.
            slots=min(pool.limit,max(1,2*BUFFER//max(1,biggest)))
            while len(jobs)<slots and held<BUFFER and not paused():
                waiting=[i for i,s in enumerate(streams) if ahead[i]<len(s)]
                if not waiting:
                    break
                i=min(waiting,key=lambda i:ahead[i]/len(streams[i]))
                job=workers.submit(copy_context().run,get,streams[i][ahead[i]],SEGMENT)
                jobs[job]=(i,ahead[i]);ahead[i]+=1
            if jobs:
                finished=wait(jobs,timeout=.25,return_when=FIRST_COMPLETED)[0]
            else:
                finished=();time.sleep(.1)
            error=None
            for job in finished:
                at=jobs.pop(job)
                if job.exception():
                    if not error:
                        error=job.exception()
                        error.at=at
                    continue
                b=ready[at]=job.result()
                held+=len(b);biggest=max(biggest,len(b));arrived(len(b))
            for i in range(len(streams)):
                while (i,head[i]) in ready:
                    b=ready.pop((i,head[i]));held-=len(b)
                    write(i,head[i],b);head[i]+=1
            if error:
                raise error
            tick()
    finally:
        pool.abort()
        workers.shutdown(wait=False,cancel_futures=True)

def failure(exc):
    """Describe a failure with fixed words and numbers. Never an address or exception text."""
    stage=_stage.get();detail=dict(getattr(exc,'detail',{}))
    at=getattr(exc,'at',None)
    if at:
        detail.update(track='audio' if at[0] else 'video',part=at[1]+1)
    track=detail.get('track','video')
    lost='ERR_AUDIO_DOWNLOAD' if track=='audio' else 'ERR_VIDEO_DOWNLOAD'
    code=getattr(exc,'code',None)
    if str(exc)=='Đã hủy':
        code='ERR_CANCELLED'
    elif isinstance(exc,ProtectionMarker):
        code=code or 'ERR_DRM_PROTECTED'
    elif code:
        pass
    elif any(k in str(exc) for k in ('mã hóa','bảo vệ')):
        code='ERR_DRM_PROTECTED'
    elif isinstance(exc,OSError) and exc.errno==errno.ENOSPC:
        code='ERR_DISK_FULL'
    elif isinstance(exc,(Refused,Offline)):
        code='ERR_MANIFEST_FETCH' if stage=='playlist' else lost
    elif isinstance(exc,OSError):
        code='ERR_FILE_WRITE'
    else:
        code={'playlist':'ERR_MANIFEST_PARSE_FAILED','segment':lost,'inputs':lost,'merge':'ERR_MUX_FAILED'}.get(stage,'ERR_OUTPUT_INVALID')
    if stage=='playlist' and (isinstance(exc,(Refused,Offline)) or code.startswith('ERR_MANIFEST')):
        detail['manifest']=_manifest.get()
    return dict(code=code,stage=stage,**detail)

def save(job,dest,report,cancel,observe=None,quality=lambda _:None,paused=lambda:False,rename=None,steps=None):
    """Download, merge and verify. Returns the path of the finished file."""
    pool=Pool(int(job.get('threads','8')))
    tokens=[(_diagnostics,_diagnostics.set(observe)),(_stage,_stage.set('playlist')),(_pool,_pool.set(pool)),
            (_steps,_steps.set(Steps(steps) if steps else None)),(_manifest,_manifest.set('first'))]
    try:
        return _save(job,dest,report,cancel,quality,paused,rename,pool)
    except Exception as exc:
        # Map known internal errors to fixed codes. Never send exception strings.
        msg=str(exc)
        exc.failure=failure(exc)
        code=exc.failure['code']
        if _steps.get():
            steps(dict(step=_steps.get().name or 'output',status='cancelled' if msg=='Đã hủy' else 'failed',code=code))
        if isinstance(exc,(Refused,Offline)):
            pass # the exact status or network failure was already emitted
        elif msg=='Đã hủy':
            diagnostic(code='cancelled')
        elif isinstance(exc,ProtectionMarker):
            pass # already reported as a suspected marker with bounded evidence
        elif any(k in msg for k in ('mã hóa','bảo vệ')):
            diagnostic('format',code='protected')
        elif code=='ERR_DISK_FULL':
            diagnostic(code='storage')
        elif _stage.get() in ('inputs','merge','verify'):
            diagnostic(code='merge')
        elif isinstance(exc,(ValueError,IndexError,KeyError,ET.ParseError)) or (_stage.get()=='playlist' and isinstance(exc,Problem)):
            diagnostic('format',code='format')
        else:
            diagnostic(code='unknown')
        raise
    finally:
        pool.abort()
        for var,token in tokens:
            var.reset(token)

def _save(job,dest,report,cancel,quality,paused,rename,pool):
    tool('ffmpeg'),tool('ffprobe')
    require(not dest.exists() and dest.suffix.lower()=='.mp4','Chọn tên MP4 mới')
    advertised=[]
    def declare(event):
        advertised.append(event);quality(event)
    streams={'hls':hls,'dash':dash}[job['type']](job['url'],job['quality'],declare,job.get('audio','auto'))
    diagnostic('format',code='ok')
    _stage.set('segment')
    begin('download',parts=sum(map(len,streams)))
    part=Part(dest.parent,streams)
    try:
        download(streams,part,report,cancel,paused,pool)
        part.finish()
        end(bytes=sum(size for _,size in part.tracks))
        dest=merge([part.path(i) for i in range(len(streams))],part.folder,dest,report,cancel,quality,rename,job.get('container')=='mkv',advertised[-1] if advertised else {})
    except (Refused,Offline):
        part.keep()
        raise
    except BaseException:
        part.discard()
        raise
    part.discard()
    report(100,'Hoàn tất')
    return dest

def is_media(b):
    """A playlist or an error page is not a media segment."""
    return not b.startswith((b'#EXTM3U',b'<'))

def download(streams,part,report,cancel,paused,pool):
    total=sum(map(len,streams));resumed=sum(n for n,_ in part.tracks)
    meter=Meter();shown=-math.inf;resting=False

    def write(i,n,b):
        track='audio' if i else 'video'
        require(is_media(b),'Đoạn tải về không phải media',reason='not_media',track=track,part=n+1)
        markers=protected(b)
        if markers:
            index=sum(map(len,streams[:i]))+n+1
            diagnostic(code='protection_marker',markers=markers,part=index,totalParts=total,stream=i+1)
            raise ProtectionMarker(f'Nghi ngờ dấu hiệu bảo vệ ở phần {index}/{total} (chưa xác nhận DRM). Xuất báo cáo TXT để kiểm tra.',
                                   # Bytes that look like a mark in an unknown container prove nothing.
                                   None if b[4:8] in TOP else 'ERR_PROTECTION_UNCONFIRMED',track=track,part=n+1)
        size=sum(s for _,s in part.tracks)+len(b)
        require(shutil.disk_usage(part.folder).free>size+len(b)+32*1024**2,'Thiếu dung lượng','ERR_DISK_FULL')
        part.append(i,b)

    def tick():
        nonlocal shown,resting
        now=time.monotonic();done=sum(n for n,_ in part.tracks);size=sum(s for _,s in part.tracks)
        if paused()!=resting:
            resting=paused();meter.reset()
        elif done<total and now-shown<.5:
            return
        shown=now;speed=0 if resting else meter.rate()
        left=sum((len(s)-n)*(b/n if n else size/max(1,done)) for s,(n,b) in zip(streams,part.tracks))
        eta=math.ceil(left/speed) if speed>1024 and done else None
        text=[f'{done}/{total}',f'{size/1048576:.1f} MB']
        if resting:
            text.append('Đã tạm dừng')
        else:
            text+=[f'{speed/1048576:.1f} MB/s',f'{pool.limit} luồng']
            if eta is not None:
                text.append(f'còn ~{eta//60:02d}:{eta%60:02d}')
        report(int(95*done/total),' • '.join(text),dict(speed=int(speed),eta=eta,done=done,total=total,threads=pool.limit,paused=resting,resumed=resumed,
             tracks=[[n,len(s)] for s,(n,_) in zip(streams,part.tracks)]))

    transfer(streams,[n for n,_ in part.tracks],pool,cancel,paused,meter.add,write,tick)

LOCAL=['-protocol_whitelist','file','-format_whitelist','mov,mpegts,aac,mp3,ac3,eac3,ogg,flac,wav,matroska,webm']
FIELDS='stream=codec_type,codec_name,width,height,r_frame_rate,start_time,duration:stream_disposition=attached_pic:stream_tags=language:format=duration'
# Codecs that FFmpeg can copy into MP4 without transcoding.
MP4={'video':{'h264','hevc','av1','vp9','mpeg4','mpeg2video','mpeg1video'},
     'audio':{'aac','mp3','mp2','ac3','eac3','opus','flac','alac','dts'}}

def probe(path,cancel):
    """First stream of each kind, and the duration in seconds."""
    info=json.loads(run([tool('ffprobe'),'-v','error',*LOCAL,'-show_entries',FIELDS,'-of','json',str(path)],cancel))
    # Cover art in a music file is not a video track.
    kinds={s['codec_type']:s for s in reversed(info.get('streams',[]))
           if s.get('codec_name') and s.get('codec_type') and not s.get('disposition',{}).get('attached_pic')}
    try:
        seconds=float(info['format']['duration'])
    except (KeyError,ValueError):
        seconds=0
    return kinds,seconds

def inspect(paths,cancel):
    """Check the tracks before merging. Returns the stream to use for each kind."""
    chosen={}
    for i,path in enumerate(paths):
        track='audio' if i else 'video'
        lost='ERR_AUDIO_DOWNLOAD' if i else 'ERR_VIDEO_DOWNLOAD'
        require(path.is_file() and path.stat().st_size,'Thiếu tệp '+('âm thanh' if i else 'video'),lost,reason='file_missing',track=track)
        try:
            kinds,_=probe(path,cancel)
        except Problem as e:
            if e.detail.get('reason')=='tool_missing' or str(e)=='Đã hủy':
                raise
            raise Problem('Dữ liệu không đọc được',lost,track=track,**e.detail)
        if len(paths)>1:
            require(track in kinds,'Track không đúng loại',lost,reason='no_'+track,track=track)
            chosen[track]=kinds[track]
        else:
            require('video' in kinds or 'audio' in kinds,'Dữ liệu không có hình hoặc tiếng',lost,reason='no_video',track=track)
            chosen={k:v for k,v in kinds.items() if k in MP4}
    return chosen

def names(kinds):
    return {k+'Codec':kinds[k]['codec_name'] for k in MP4 if k in kinds}

def vacant(path):
    """The same path, or a numbered one when it is taken."""
    for i in range(10000):
        p=path.with_name(path.stem+(f' ({i})' if i else '')+path.suffix)
        if not p.exists() and not p.is_symlink():
            return p
    raise Problem('Quá nhiều tệp trùng tên','ERR_FILE_WRITE')

def mux(paths,source,out,cancel):
    """Join the tracks without touching the picture. Returns the expected codecs."""
    args=[tool('ffmpeg'),'-v','error','-nostdin','-n']
    for path in paths:
        args+=[*LOCAL,'-i',str(path)]
    expected=names(source)
    if 'video' in source:
        args+=['-map','0:v:0','-c:v','copy']
    if 'audio' in source:
        args+=['-map',f'{len(paths)-1}:a:0']
        if source['audio']['codec_name'] in MP4['audio'] or out.suffix=='.mkv':
            args+=['-c:a','copy']
        else:
            args+=['-c:a','aac','-b:a','192k'];expected['audioCodec']='aac'
    if out.suffix=='.mp4':
        args+=['-movflags','+faststart']
    run(args+[str(out)],cancel,'ERR_MUX_FAILED')
    return expected

def verify(out,source,expected,cancel):
    require(out.is_file() and out.stat().st_size,'Không tìm thấy tệp sau khi ghép','ERR_OUTPUT_NOT_FOUND')
    try:
        kinds,seconds=probe(out,cancel)
    except Problem as e:
        if str(e)=='Đã hủy' or e.detail.get('reason')=='tool_missing':
            raise
        raise Problem('Tệp sau khi ghép không hợp lệ','ERR_OUTPUT_INVALID',**e.detail)
    require('audio' not in source or 'audio' in kinds,'Tệp sau khi ghép không có tiếng','ERR_OUTPUT_AUDIO_MISSING')
    require('video' not in source or 'video' in kinds,'Tệp sau khi ghép không có hình','ERR_OUTPUT_VIDEO_MISSING')
    require(names(kinds)==expected,'Codec thay đổi sau khi ghép','ERR_OUTPUT_INVALID',reason='codec_changed')
    require(seconds>0,'Tệp không có thời lượng','ERR_OUTPUT_INVALID',reason='no_duration')
    if 'video' in kinds:
        size=[tuple(number(k['video'].get(d)) for d in ('width','height')) for k in (source,kinds)]
        require(all(size[1]),'Tệp không có kích thước hình','ERR_OUTPUT_INVALID',reason='no_size')
        require(size[0]==size[1],'Độ phân giải thay đổi sau khi ghép','ERR_OUTPUT_INVALID',reason='size_changed')
    return kinds,seconds

def merge(paths,work,dest,report,cancel,quality,rename=None,mkv=False,advertised={}):
    """Merge one or two local files in the work folder, verify, then publish without overwriting."""
    separate=len(paths)>1
    _stage.set('inputs');begin('inputs')
    report(95,'Đang kiểm tra dữ liệu')
    source=inspect(paths,cancel)
    suffix='.mp4'
    if 'video' in source and source['video']['codec_name'] not in MP4['video']:
        name=source['video']['codec_name']
        require(mkv,'Hình '+name+' không lưu được trong MP4 nếu không mã hóa lại','ERR_CONTAINER_UNSUPPORTED',track='video',codec=name)
        suffix='.mkv'
    end(**names(source))
    _stage.set('merge');begin('mux')
    diagnostic(code='started')
    report(96,'Đang ghép MP4')
    out=work/('result'+suffix)
    expected=mux(paths,source,out,cancel)
    end(exit=0)
    _stage.set('verify');begin('output')
    report(98,'Đang kiểm tra MP4')
    kinds,seconds=verify(out,source,expected,cancel)
    require(not cancel(),'Đã hủy')
    video=kinds.get('video',{});width,height=number(video.get('width')),number(video.get('height'))
    result=dict(phase='verified',width=width,height=height,audio='audio' in kinds,
                audioMode='only' if not video else 'separate' if separate else 'single')
    gap=drift(video,kinds['audio']) if separate else 0
    if gap:
        result['drift']=gap
    if expected!=names(source):
        result['converted']=True
    if height and advertised.get('height') and advertised['height']!=height:
        result['declared']=advertised['height']
    if rename:
        dest=rename(height)
    final='.m4a' if not video else suffix
    if dest.suffix.lower()!=final:
        dest=vacant(dest.with_suffix(final))
    if os.name=='nt':
        out.rename(dest)
    else:
        os.link(out,dest)
    require(dest.is_file() and dest.stat().st_size,'Không tìm thấy tệp đã lưu','ERR_OUTPUT_NOT_FOUND')
    quality(result)
    diagnostic('verify',code='ok')
    end(container=final[1:],width=width,height=height,seconds=round(seconds),streams=len(kinds),**names(kinds))
    return dest

# File names written by common Drive tools: "Bài 1.video1080p.mp4" with "Bài 1.audio.m4a".
TRACK=re.compile(r'(.+?)\.(?:(audio)|video(?:\d+p\d*)?)\.(?:mp4|webm|mkv|mov|m4v|m4a|weba|aac|mp3|opus|ogg)',re.I)

def pairs(paths,cancel=lambda:False):
    """Pair files the user picked. Returns ([(video, audio, title)], [(path, reason)]).

    Two files are a pair the user confirmed. With more files, the name has to
    match exactly. Anything ambiguous is returned as a leftover, never guessed.
    """
    kinds={}
    left=[]
    for path in dict.fromkeys(paths):
        try:
            kinds[path]=probe(path,cancel)[0]
        except Problem as e:
            if str(e)=='Đã hủy' or e.detail.get('reason')=='tool_missing':
                raise
            left.append((path,'không đọc được'))
    for path in [p for p,k in kinds.items() if {'video','audio'}<=set(k)]:
        left.append((path,'đã có đủ hình và tiếng, không cần ghép'));del kinds[path]
    def title(path):
        m=TRACK.fullmatch(path.name)
        return m[1] if m else path.stem
    groups={}
    for path in kinds:
        groups.setdefault('' if len(paths)==2 else title(path).casefold(),[]).append(path)
    found=[]
    for group in groups.values():
        videos=[p for p in group if 'video' in kinds[p]];audios=[p for p in group if 'audio' in kinds[p]]
        if len(videos)==len(audios)==1:
            found.append((videos[0],audios[0],title(videos[0])))
        else:
            why='thiếu tệp tiếng cùng tên' if not audios else 'thiếu tệp hình cùng tên' if not videos else 'có nhiều tệp cùng tên, hãy chọn riêng từng cặp'
            left+=[(p,why) for p in group]
    return found,left

def facts(path,cancel=lambda:False):
    """What FFprobe says about a file: (short text, language or '')."""
    kinds,seconds=probe(path,cancel)
    video,audio=kinds.get('video'),kinds.get('audio');text=[]
    if video:
        text.append(f"{video.get('width')}×{video.get('height')}")
        top,_,low=video.get('r_frame_rate','0/1').partition('/')
        rate=number(top)/(number(low) or 1)
        if 0<rate<=240:
            text.append(f'{rate:g} FPS' if rate==int(rate) else f'{rate:.2f} FPS')
    text+=[s['codec_name'].upper() for s in (video,audio) if s]
    language=next((l for s in (audio,video) if s and (l:=s.get('tags',{}).get('language','')) not in ('','und')),'')
    text.append(f'{int(seconds)//60:02d}:{int(seconds)%60:02d}')
    return ' · '.join(text+([language] if language else [])),language

def mismatch(video,audio,cancel=lambda:False):
    """Seconds by which two files differ in length, or 0 when that is acceptable."""
    a,b=(probe(p,cancel)[1] for p in (video,audio))
    return round(abs(a-b)) if a and b and abs(a-b)>max(3,.01*max(a,b)) else 0

def combine(video,audio,dest,report,cancel,quality=lambda _:None,mkv=False):
    """Merge two local files. The originals are only read."""
    require(not dest.exists(),'Chọn tên tệp mới','ERR_FILE_WRITE')
    need=video.stat().st_size+audio.stat().st_size+32*1024**2
    require(shutil.disk_usage(dest.parent).free>need,'Thiếu dung lượng','ERR_DISK_FULL')
    token=_stage.set('inputs')
    try:
        # Next to the target, so that publishing is a rename on the same disk.
        with tempfile.TemporaryDirectory(prefix='.vsd-merge-',dir=dest.parent) as work:
            return merge([video,audio],Path(work),dest,report,cancel,quality,mkv=mkv)
    except Exception as exc:
        exc.failure=failure(exc)
        raise
    finally:
        _stage.reset(token)

def drift(video,audio):
    """Seconds by which separate tracks disagree, or 0 when they fit."""
    try:
        a,b=[(float(s.get('start_time',0)),float(s['duration'])) for s in (video,audio)]
    except (KeyError,ValueError):
        return 0
    start=abs(a[0]-b[0]);end=abs(sum(a)-sum(b))
    return round(max(start,end),1) if start>.5 or end>3 else 0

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
