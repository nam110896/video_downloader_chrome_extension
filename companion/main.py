import json, os, re, struct, sys, threading, time, unicodedata
from pathlib import Path
from urllib.parse import urlsplit
from engine import combine, convert_recording, facts, mismatch, pairs, save, Problem, tool, vacant
from PySide6.QtCore import QThread, Signal, QSettings, Qt, QStandardPaths, QTimer
from PySide6.QtWidgets import (QApplication,QFileDialog,QLabel,
                               QMessageBox,QProgressBar,QPushButton,QVBoxLayout,QWidget)

NAME='com.vsd.downloader'
VERSION='1.12.1'
ROOT=Path(sys.executable if getattr(sys,'frozen',False) else __file__).resolve().parent
CONFIG=ROOT/(NAME+'.json')
# Fixed by "key" in extension/manifest.json, so nobody has to copy it.
ORIGIN='chrome-extension://cbblclpbkjhklelfkfdakfafeghojgll/'

KEY='Software\\Google\\Chrome\\NativeMessagingHosts\\'+NAME

def connected():
    """True when Chrome would start this copy of the Companion for the extension."""
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,KEY) as k:
            path=winreg.QueryValueEx(k,'')[0]
        config=json.loads(Path(path).read_text('utf8'))
        return Path(path)==CONFIG and ORIGIN in config['allowed_origins'] and Path(config['path'])==launcher()
    except (OSError,ValueError,KeyError,TypeError):
        return False

def launcher():
    return Path(sys.executable) if getattr(sys,'frozen',False) else ROOT/'Companion.exe'

def connect():
    import winreg
    if not launcher().is_file():
        raise Problem('Thiếu Companion.exe. Hãy giải nén lại toàn bộ tệp ZIP.')
    tool('ffmpeg');tool('ffprobe')
    config=dict(name=NAME,path=str(launcher()),type='stdio',description='Video Stream Downloader',allowed_origins=[ORIGIN])
    CONFIG.write_text(json.dumps(config),encoding='utf8')
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER,KEY) as k:
        winreg.SetValueEx(k,'',0,winreg.REG_SZ,str(CONFIG))

def disconnect():
    import winreg
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER,KEY)
    except FileNotFoundError:
        pass
    CONFIG.unlink(missing_ok=True)

def streams():
    if os.name=='nt':
        import ctypes,msvcrt
        get=ctypes.windll.kernel32.GetStdHandle
        get.restype=ctypes.c_void_p
        def pipe(n,mode,flags):
            fd=msvcrt.open_osfhandle(get(n),os.O_BINARY|flags)
            return os.fdopen(fd,mode,buffering=0)
        return pipe(-10,'rb',os.O_RDONLY),pipe(-11,'wb',os.O_WRONLY)
    return sys.stdin.buffer,sys.stdout.buffer

def read_message(f):
    n=struct.unpack('<I',f.read(4))[0]
    if not 0<n<=32768:
        raise ValueError()
    data=bytearray()
    while len(data)<n:
        b=f.read(n-len(data))
        if not b:
            raise ValueError()
        data.extend(b)
    return json.loads(data)

def local_pair(m):
    """Two files that the extension has just saved in one folder."""
    if set(m)!={'action','video','audio','title'} or not all(isinstance(v,str) and 0<len(v)<=4096 for v in m.values()) or len(m['title'])>400:
        raise ValueError()
    video,audio=Path(m['video']),Path(m['audio'])
    if (video==audio or video.parent!=audio.parent or video.suffix.lower() not in ('.mp4','.webm') or
        audio.suffix.lower() not in ('.m4a','.weba') or
        any(not p.is_absolute() or str(p).startswith(('\\\\','//')) or p.is_symlink() or not p.is_file() for p in (video,audio))):
        raise ValueError()
    # A picture that MP4 cannot hold is stored as MKV. Nothing is re-encoded.
    return dict(action='join',type='pair',title=m['title'],folder=video.parent,mkv=True,pairs=[(video,audio,m['title'])])

def receive(f):
    m=read_message(f)
    if m in ({'action':'ping'},{'action':'merge'}):
        return m
    if isinstance(m,dict) and m.get('action')=='join':
        return local_pair(m)
    if (not isinstance(m,dict) or not {'action','url','type','quality'}<=set(m)<={'action','url','type','quality','title','threads','naming','audio','container'} or
        not all(isinstance(v,str) for v in m.values()) or m['action']!='download' or
        m['type'] not in ('hls','dash') or len(m['quality'])>256 or len(m.get('title',''))>400 or
        m.get('threads','8') not in ('4','8','16') or m.get('naming','title') not in ('title','quality') or
        len(m.get('audio',''))>256 or m.get('container','mp4') not in ('mp4','mkv') or
        not re.fullmatch(r'https?://[!-~]{1,16376}',m['url']) or
        not urlsplit(m['url']).hostname or '@' in urlsplit(m['url']).netloc):
        raise ValueError()
    return m

def listen(f,window):
    """Pause, resume and cancel from the popup. Ends when Chrome closes the pipe."""
    try:
        while True:
            m=read_message(f)
            if m in [{'action':a} for a in ('pause','resume','cancel')]:
                window.command.emit(m['action'])
    except (OSError,ValueError,struct.error,RuntimeError):
        pass

def safe_title(title):
    value=unicodedata.normalize('NFC',title)
    value=re.sub(r'[\x00-\x1f\x7f\\/:*?"<>|]', ' ', value)
    value=re.sub(r'\s+', ' ',value).strip(' .')
    value=re.sub(r'\.(mp4|webm|mov|m4v)$','',value,flags=re.I).strip(' .')
    # Bound UTF-16 length too, so astral Unicode is safe on Windows.
    value=value.encode('utf-16-le')[:200].decode('utf-16-le',errors='ignore').rstrip(' .') or 'Video'
    if re.match(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)',value,re.I):
        value='_'+value
    return value

def auto_destination(title,folder=None,suffix=''):
    # Qt resolves the Windows Downloads known folder, including redirected folders.
    location=folder if folder is not None else QStandardPaths.writableLocation(QStandardPaths.DownloadLocation)
    if not location:
        raise Problem('Không xác định được thư mục Downloads')
    folder=Path(location)
    folder.mkdir(parents=True,exist_ok=True)
    return vacant(folder/(safe_title(title)+suffix+'.mp4'))

# Task states that the engine announces through its progress text.
PHASES={'Đang phân tích':'analyzing','Đang kiểm tra dữ liệu':'verifying','Đang ghép MP4':'merging','Đang kiểm tra MP4':'verifying_output'}
UNKNOWN=dict(code='ERR_FILE_WRITE',stage='download')

class Task(QThread):
    stats=None
    progress=Signal(int,str)
    diagnostic=Signal(dict)
    quality=Signal(dict)
    step=Signal(dict)
    failure=None
    def __init__(self,parent=None):
        super().__init__(parent)
        self.paused=threading.Event()

    def report(self,p,text,stats=None):
        self.stats=stats
        self.progress.emit(p,text)

    def with_quality(self,height):
        # The real height is known only after FFprobe has read the finished file.
        return auto_destination(self.job['title'],self.dest.parent,f' {height}p' if height else '')

    def merge_all(self):
        done=0
        for n,(video,audio,title) in enumerate(self.job['pairs'],1):
            self.job['current']=title
            step=self.progress.emit if 'title' in self.job else lambda p,text:self.progress.emit(p,f"{n}/{len(self.job['pairs'])} • {text}")
            self.dest=combine(video,audio,auto_destination(title,self.job['folder']),step,self.isInterruptionRequested,self.quality.emit,self.job['mkv'])
            done+=1;self.job['done']=done
        self.progress.emit(100,'Hoàn tất')

    def run(self):
        self.result='Hoàn tất';self.failure=None
        try:
            if self.job['type']=='pair':
                self.merge_all()
            elif self.job["type"]=="webm":
                convert_recording(self.job["source"],self.dest,self.progress.emit,self.isInterruptionRequested)
            else:
                rename=self.with_quality if 'title' in self.job and self.job.get('naming')=='quality' else None
                self.dest=save(self.job,self.dest,self.report,self.isInterruptionRequested,self.diagnostic.emit,self.quality.emit,self.paused.is_set,rename,self.step.emit)
        except Problem as e:
            self.result=str(e);self.failure=getattr(e,'failure',None)
        except Exception as e:
            self.failure=getattr(e,'failure',None)
            self.result='Lỗi nguồn hoặc ghi tệp. Hãy kiểm tra quyền ghi và phát lại video.'

class Window(QWidget):
    command=Signal(str)
    def __init__(self,job,dst=None):
        super().__init__()
        self.job=job
        self.auto='title' in job
        self.dst=dst
        self.last_sent=None
        self.last_time=0
        self.settings=QSettings('VSD','Downloads')
        self.setWindowTitle('Video Stream Downloader')
        self.resize(480,220)
        box=QVBoxLayout(self)
        self.info=QLabel()
        self.info.setTextFormat(Qt.PlainText)
        self.info.setText(safe_title(job['title']) if self.auto else f"Ghép {len(job['pairs'])} cặp video + audio" if job['type']=='pair' else job['source'].name if job['type']=='webm' else job['type'].upper()+' • '+urlsplit(job['url']).hostname+' • ID '+job['quality'])
        self.bar=QProgressBar()
        self.label=QLabel('Chuẩn bị tải vào Downloads' if self.auto else 'Chờ chọn nơi lưu')
        self.button=QPushButton('Hủy' if self.auto else 'Chọn nơi lưu và tải')
        if self.auto:self.button.setEnabled(False)
        if job['type']=='webm':
            self.button.setText('Chọn MP4 mới và chuyển đổi')
        if job['type']=='pair':
            self.button.setText('Ghép')
        self.hold=QPushButton('Tạm dừng')
        self.hold.setEnabled(False)
        self.hold.setVisible(job['type'] in ('hls','dash'))
        self.hold.clicked.connect(self.toggle)
        self.history=QPushButton('Lịch sử Companion')
        for w in [self.info,self.bar,self.label,self.hold,self.button,self.history]:
            box.addWidget(w)
        self.history.clicked.connect(lambda:QMessageBox.information(self,'Lịch sử',self.settings.value('history','Chưa có tác vụ')))
        self.button.clicked.connect(self.click)
        self.task=Task(self)
        self.task.job=job
        self.task.progress.connect(self.update_status)
        self.task.diagnostic.connect(self.publish_diagnostic)
        self.task.quality.connect(self.publish_quality)
        self.task.step.connect(lambda event:self.send(step=event))
        self.task.finished.connect(self.finished)
        self.command.connect(self.obey)

    def obey(self,action):
        if action=='cancel':
            if self.task.isRunning() and not self.task.isInterruptionRequested():
                self.click()
        elif self.hold.isEnabled() and self.task.paused.is_set()!=(action=='pause'):
            self.toggle()

    def publish_quality(self,event):
        if event.get('height'):
            self.info.setText(safe_title(self.job['title'])+' • '+str(event['height'])+'p' if self.auto else str(event['height'])+'p')
        self.send(mediaQuality=event)

    def send(self,**message):
        if self.dst is None:
            return
        data=json.dumps(message).encode()
        try:
            self.dst.write(struct.pack('<I',len(data))+data)
            self.dst.flush()
        except (OSError,ValueError):
            self.dst=None

    def start_auto(self):
        try:
            title,folder=self.job['title'],self.job.get('folder')
            self.begin(auto_destination(title,folder) if folder else auto_destination(title))
        except (OSError,Problem):
            self.publish_diagnostic(dict(stage='download',status=0,code='storage'))
            self.publish('failed',error=UNKNOWN)
            self.close()

    def publish_diagnostic(self,event):
        self.send(diagnostic=event)

    def toggle(self):
        resting=not self.task.paused.is_set()
        self.task.paused.set() if resting else self.task.paused.clear()
        self.hold.setText('Tiếp tục' if resting else 'Tạm dừng')

    def publish(self,state,p=0,stats=None,error=None):
        if self.dst is None:
            return
        now=time.monotonic()
        if self.last_sent==state and now-self.last_time<0.75:
            return
        self.last_sent=state
        self.last_time=now
        self.send(state=state,progress=p,**({'stats':stats} if stats else {}),**({'error':error} if error else {}))

    def update_status(self,p,t):
        self.bar.setValue(p);self.label.setText(t)
        if p<100:
            state=PHASES.get(t,'merging' if p>=96 else 'downloading')
            self.hold.setEnabled(state=='downloading' and p<95 and self.task.isRunning())
            self.publish(state,p,self.task.stats if state=='downloading' else None)

    def click(self):
        if self.task.isRunning():
            self.task.requestInterruption()
            self.button.setEnabled(False)
            self.label.setText('Đang hủy…')
            return
        if self.job['type']=='pair':
            folder=QFileDialog.getExistingDirectory(self,'Chọn thư mục lưu tệp đã ghép',str(self.job['pairs'][0][0].parent))
            if folder:
                self.job['folder']=Path(folder)
                # Finished pairs are not merged again on a retry.
                self.job['pairs']=self.job['pairs'][self.job.pop('done',0):]
                self.begin(self.job['folder']/'MP4')
            return
        name,_=QFileDialog.getSaveFileName(self,'Lưu thành tệp mới',str(Path(self.settings.value('folder',str(Path.home())))/'Video.mp4'),'MP4 (*.mp4)')
        if not name:
            return
        self.begin(Path(name))

    def begin(self,name):
        self.publish('queued')
        self.task.paused.clear();self.hold.setText('Tạm dừng')
        self.task.dest=Path(name)
        self.button.setEnabled(True)
        self.settings.setValue('folder',str(self.task.dest.parent))
        self.button.setText('Hủy')
        self.update_status(0,'Đang phân tích')
        self.task.start()

    def finished(self):
        result=self.task.result
        self.hold.setEnabled(False)
        if result=='Hoàn tất':
            self.publish('completed',100)
        else:
            if result=='Đã hủy':
                self.publish('cancelled')
            else:
                self.publish('failed',error=self.task.failure or UNKNOWN)
        if self.job['type']=='pair' and result!='Hoàn tất':
            result=f"{self.job.get('current','')}: {result} (đã ghép {self.job.get('done',0)}/{len(self.job['pairs'])} cặp)"
        self.label.setText(result+(' • Tệp gốc vẫn được giữ.' if self.job['type']=='pair' else ' • Đóng cửa sổ để tải nguồn khác.'))
        self.label.setWordWrap(True)
        self.button.setEnabled(True)
        self.button.setText('Chọn tệp khác' if result=='Hoàn tất' else 'Thử lại')
        if self.job['type']=='pair' and result=='Hoàn tất':
            self.button.setVisible(False)
        row=time.strftime('%Y-%m-%d %H:%M')+' • '+self.task.dest.name+' • '+result
        self.settings.setValue('history','\n'.join([row]+self.settings.value('history','').splitlines()[:19]))
        if self.auto:
            self.button.setEnabled(False)
            QTimer.singleShot(0,self.close)

    def closeEvent(self,event):
        if self.task.isRunning():
            self.task.requestInterruption()
            event.ignore()
            self.label.setText('Đang hủy…')
        else:
            if self.last_sent not in ('completed','failed','cancelled'):
                self.publish('cancelled')
            event.accept()

class Home(QWidget):
    """Shown when the user opens Companion.exe. Setup is one button."""
    def __init__(self):
        super().__init__()
        self.child=None
        self.setWindowTitle('Video Stream Downloader')
        self.setMinimumWidth(440)
        self.setStyleSheet("""
            QWidget{font-family:'Segoe UI';font-size:10pt}
            QLabel#title{font-size:15pt;font-weight:600}
            QPushButton{padding:9px 14px;border:1px solid #9fb4c2;border-radius:8px;text-align:left}
            QPushButton:hover{border-color:#007361}
            QPushButton#main{background:#007361;color:white;border:none;font-size:12pt;font-weight:600;text-align:center;padding:13px}
            QPushButton#main:hover{background:#005f50}
            QPushButton:focus{border:2px solid #419bf3}""")
        box=QVBoxLayout(self);box.setContentsMargins(22,20,22,20);box.setSpacing(10)
        def text(value,name=''):
            label=QLabel(value);label.setWordWrap(True);label.setObjectName(name);box.addWidget(label);return label
        def button(value,action,name=''):
            b=QPushButton(value);b.setObjectName(name);b.clicked.connect(lambda:self.act(action));box.addWidget(b);return b
        text('Video Stream Downloader','title')
        self.state=text('')
        self.main=button('',self.link,'main')
        self.note=text('')
        box.addSpacing(8)
        text('Chưa thêm tiện ích vào Chrome? Mở trang tiện ích, bật Chế độ dành cho nhà phát triển, bấm Tải tiện ích đã giải nén rồi dán đường dẫn thư mục.')
        self.page=button('Sao chép địa chỉ trang tiện ích',lambda:self.copy('chrome://extensions','Dán vào thanh địa chỉ của Chrome.'))
        self.folder=button('Sao chép đường dẫn thư mục extension',lambda:self.copy(str(ROOT.parent/'extension'),'Dán vào ô chọn thư mục của Chrome.'))
        box.addSpacing(8)
        text('Công cụ')
        self.pair=button('Ghép video + audio có sẵn',lambda:self.open(choose_pairs(self)))
        self.webm=button('Đổi bản ghi màn hình WebM sang MP4',lambda:self.open(choose_recording(self)))
        self.remove=button('Gỡ kết nối với Chrome',self.unlink)
        self.refresh()

    def refresh(self):
        on=connected()
        self.state.setText('● Đã kết nối với Chrome' if on else '○ Chưa kết nối với Chrome')
        self.main.setText('Kết nối lại' if on else 'Kết nối với Chrome')
        self.remove.setVisible(on)

    def act(self,action):
        try:
            action()
        except Problem as e:
            QMessageBox.warning(self,'VSD',str(e))
        except Exception:
            QMessageBox.warning(self,'VSD','Không thực hiện được. Kiểm tra quyền ghi thư mục và giải nén lại toàn bộ tệp ZIP.')

    def begin(self):
        """Opening the Companion is enough. A copy in another folder takes over."""
        if not connected():
            self.act(self.link)

    def link(self):
        connect();self.refresh()
        self.note.setText('Xong. Quay lại Chrome, mở video rồi bấm biểu tượng tiện ích. Đừng di chuyển thư mục này. Nếu đã di chuyển, chỉ cần mở lại Companion.exe.')

    def unlink(self):
        disconnect();self.refresh();self.note.setText('Đã gỡ kết nối.')

    def copy(self,value,hint):
        QApplication.clipboard().setText(value);self.note.setText('Đã sao chép. '+hint)

    def open(self,window):
        if window:
            self.child=window
            window.show();self.close()

def choose_recording(parent=None):
    source,_=QFileDialog.getOpenFileName(parent,'Mở bản ghi WebM','','WebM (*.webm)')
    return Window(dict(type='webm',source=Path(source))) if source else None

def choose_pairs(parent=None):
    """Let the user pick local files, confirm the pairs and return a window, or None."""
    names,_=QFileDialog.getOpenFileNames(parent,'Chọn tệp hình và tệp tiếng (chọn cả hai cùng lúc)','','Video và âm thanh (*.mp4 *.m4v *.mov *.mkv *.webm *.m4a *.weba *.aac *.mp3 *.opus *.ogg *.flac *.wav)')
    if not names:
        return None
    found,left=pairs([Path(n) for n in names])
    skipped='\n'.join(f'• {p.name}: {why}' for p,why in left[:15])
    if not found:
        QMessageBox.warning(parent,'VSD','Chưa tìm thấy cặp nào để ghép.\n'+(skipped or 'Hãy chọn một tệp hình và một tệp tiếng.'))
        return None
    lines=[];doubt=False
    for video,audio,title in found[:15]:
        gap=mismatch(video,audio);(picture,a),(sound,b)=facts(video),facts(audio)
        lines.append(f'• {title}\n   Hình: {video.name} ({picture})\n   Tiếng: {audio.name} ({sound})')
        if gap:
            lines.append(f'   ⚠ Lệch nhau khoảng {gap} giây. Kiểm tra có đúng cặp không.')
        if a and b and a!=b:
            lines.append(f'   ⚠ Tệp hình ghi ngôn ngữ {a}, tệp tiếng ghi {b}.')
        doubt=doubt or bool(gap) or bool(a and b and a!=b)
    if len(found)>15:
        lines.append(f'… và {len(found)-15} cặp khác')
    text=f'Ghép {len(found)} cặp sau?\n'+'\n'.join(lines)+('\n\nBỏ qua:\n'+skipped if skipped else '')
    if QMessageBox.question(parent,'VSD',text,QMessageBox.Yes|QMessageBox.No,QMessageBox.No if doubt else QMessageBox.Yes)!=QMessageBox.Yes:
        return None
    # Used only for a picture that MP4 cannot hold. Nothing is re-encoded.
    return Window(dict(type='pair',pairs=found,mkv=True))

def main():
    app=QApplication([sys.argv[0]])
    if len(sys.argv)==1:
        home=Home();home.show();QTimer.singleShot(0,home.begin)
        return app.exec()
    if sys.argv[1:]==['--connect']:
        connect()
        return 0
    if sys.argv[1] not in json.loads(CONFIG.read_text('utf8'))['allowed_origins']:
        return 1
    src,dst=streams()
    job=receive(src)
    tool('ffmpeg');tool('ffprobe')
    payload=json.dumps(dict(ok=True,progress=True,turbo=True,multi=True,control=True,videoOnly=True,join=True,version=VERSION,**({'oneClick':True} if 'title' in job else {}))).encode()
    dst.write(struct.pack('<I',len(payload))+payload);dst.flush()
    if job['action']=='ping':
        return 0
    if job['action']=='merge':
        try:
            window=choose_pairs()
        except (OSError,Problem) as e:
            QMessageBox.warning(None,'VSD',str(e) if isinstance(e,Problem) else 'Không đọc được tệp đã chọn.')
            return 1
        if window:
            window.show();window.raise_()
            return app.exec()
        return 0
    window=Window(job,dst)
    if window.auto:
        window.showMinimized()
        threading.Thread(target=listen,args=(src,window),daemon=True).start()
        QTimer.singleShot(0,window.start_auto)
    else:
        window.show();window.raise_()
    return app.exec()

if __name__=='__main__':
    sys.exit(main())
