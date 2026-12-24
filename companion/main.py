import json, os, re, struct, sys, threading, time, unicodedata
from pathlib import Path
from urllib.parse import urlsplit
from engine import combine, convert_recording, mismatch, pairs, save, Problem, tool, vacant
from PySide6.QtCore import QThread, Signal, QSettings, Qt, QStandardPaths, QTimer
from PySide6.QtWidgets import (QApplication,QFileDialog,QInputDialog,QLabel,
                               QMessageBox,QProgressBar,QPushButton,QVBoxLayout,QWidget)

NAME='com.vsd.downloader'
ROOT=Path(sys.executable if getattr(sys,'frozen',False) else __file__).resolve().parent
CONFIG=ROOT/(NAME+'.json')

def register():
    import winreg
    key='Software\\Google\\Chrome\\NativeMessagingHosts\\'+NAME
    ext,ok=QInputDialog.getText(None,'Video Stream Downloader','Dán ID tiện ích từ chrome://extensions/ (32 chữ cái).\nNhập REMOVE để gỡ đăng ký.')
    if not ok:
        return
    ext=ext.strip()
    if ext=='REMOVE':
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER,key)
        except FileNotFoundError:
            pass
        CONFIG.unlink(missing_ok=True)
        QMessageBox.information(None,'VSD','Đã gỡ đăng ký.')
        return
    if not re.fullmatch('[a-p]{32}',ext):
        QMessageBox.warning(None,'VSD','ID không hợp lệ.')
        return
    exe=Path(sys.executable) if getattr(sys,'frozen',False) else ROOT/'Companion.exe'
    if not exe.is_file():
        raise Problem('Thiếu Companion.exe')
    tool('ffmpeg');tool('ffprobe')
    config=dict(name=NAME,path=str(exe),type='stdio',description='Video Stream Downloader',
                allowed_origins=['chrome-extension://'+ext+'/'])
    CONFIG.write_text(json.dumps(config),encoding='utf8')
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER,key) as k:
        winreg.SetValueEx(k,'',0,winreg.REG_SZ,str(CONFIG))
    QMessageBox.information(None,'VSD','Đăng ký thành công. Mở tiện ích và chọn Kiểm tra Companion.')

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

def receive(f):
    n=struct.unpack('<I',f.read(4))[0]
    if not 0<n<=32768:
        raise ValueError()
    data=bytearray()
    while len(data)<n:
        b=f.read(n-len(data))
        if not b:
            raise ValueError()
        data.extend(b)
    m=json.loads(data)
    if m in ({'action':'ping'},{'action':'merge'}):
        return m
    if (not isinstance(m,dict) or not {'action','url','type','quality'}<=set(m)<={'action','url','type','quality','title','threads','naming','audio','container'} or
        not all(isinstance(v,str) for v in m.values()) or m['action']!='download' or
        m['type'] not in ('hls','dash') or len(m['quality'])>256 or len(m.get('title',''))>400 or
        m.get('threads','8') not in ('4','8','16') or m.get('naming','title') not in ('title','quality') or
        len(m.get('audio',''))>256 or m.get('container','mp4') not in ('mp4','mkv') or
        not re.fullmatch(r'https?://[!-~]{1,16376}',m['url']) or
        not urlsplit(m['url']).hostname or '@' in urlsplit(m['url']).netloc):
        raise ValueError()
    return m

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
            step=lambda p,text:self.progress.emit(p,f"{n}/{len(self.job['pairs'])} • {text}")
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
            self.begin(auto_destination(self.job['title']))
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
    lines=[]
    for video,audio,title in found[:15]:
        gap=mismatch(video,audio)
        lines.append(f'• {title}\n   {video.name} + {audio.name}'+(f'\n   ⚠ Lệch nhau khoảng {gap} giây. Kiểm tra có đúng cặp không.' if gap else ''))
    if len(found)>15:
        lines.append(f'… và {len(found)-15} cặp khác')
    text=f'Ghép {len(found)} cặp sau?\n'+'\n'.join(lines)+('\n\nBỏ qua:\n'+skipped if skipped else '')
    if QMessageBox.question(parent,'VSD',text)!=QMessageBox.Yes:
        return None
    # Used only for a picture that MP4 cannot hold. Nothing is re-encoded.
    return Window(dict(type='pair',pairs=found,mkv=True))

def main():
    app=QApplication([sys.argv[0]])
    if len(sys.argv)==1:
        try:
            choice,ok=QInputDialog.getItem(None,'Video Stream Downloader','Chức năng',
                ['Đăng ký hoặc gỡ Companion','MP4 từ bản ghi WebM','Ghép video + audio có sẵn'],0,False)
            if ok and choice.startswith('Ghép'):
                window=choose_pairs()
                if window:
                    window.show()
                    return app.exec()
            elif ok and choice.startswith('MP4'):
                source,_=QFileDialog.getOpenFileName(None,'Mở bản ghi WebM','','WebM (*.webm)')
                if source:
                    window=Window(dict(type='webm',source=Path(source)))
                    window.show()
                    return app.exec()
            elif ok:
                register()
        except Exception:
            QMessageBox.warning(None,'VSD','Kiểm tra quyền ghi thư mục và các tệp FFmpeg, FFprobe.')
        return 0
    if sys.argv[1] not in json.loads(CONFIG.read_text('utf8'))['allowed_origins']:
        return 1
    src,dst=streams()
    job=receive(src)
    tool('ffmpeg');tool('ffprobe')
    payload=json.dumps(dict(ok=True,progress=True,turbo=True,multi=True,**({'oneClick':True} if 'title' in job else {}))).encode()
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
        QTimer.singleShot(0,window.start_auto)
    else:
        window.show();window.raise_()
    return app.exec()

if __name__=='__main__':
    sys.exit(main())
