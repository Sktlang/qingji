"""Win32 frame and notification icon for the app's own browser window.

This module only hosts a window belonging to the dedicated process started
for this session. No hooks, global shortcuts, access to other windows, or
changes to the user's Explorer settings. Never hide without a working icon.
"""
import os
import sys
import threading
import time
import hashlib
import ctypes as c
from ctypes import wintypes as w
from pathlib import Path

P=c.c_void_p
UINT=w.UINT
INT=c.c_int
LP=c.c_ssize_t
WP=c.c_size_t
WNDPROC=c.WINFUNCTYPE(LP,P,UINT,WP,LP) if sys.platform=='win32' else None
WM_TRAY=0x8001
WM_ACTIVATE_APP=0x8002
WM_FINISH=0x8003
WM_REFRESH=0x8004
WM_PARK=0x8005
CMD_OPEN,CMD_STOP,CMD_EXIT=101,102,103
STATE={'idle':'设备已关闭','wait':'等候入镜','recording':'录像与识别中','listening':'识别中',
       'paused':'已暂停','saving':'正在保存','away':'已离开画面 · 已暂停','stall':'画面中断 · 已暂停'}
CLOSE_MODES=('tray','exit')

def window_class(folder=None):
    root=os.path.normcase(os.path.abspath(str(folder or Path(os.environ['LOCALAPPDATA'])/'QingJiCBIT')))
    return 'QingJi.Isle.'+hashlib.sha256(root.encode('utf8')).hexdigest()[:20]

def function(dll,sym,returns,*args):
    f=getattr(dll,sym)
    f.restype=returns;f.argtypes=args
    return f

def activate_existing():
    u=c.WinDLL('user32',use_last_error=True)
    old=function(u,'FindWindowW',P,w.LPCWSTR,w.LPCWSTR)(window_class(),None)
    if not old:return False
    pid=w.DWORD()
    u.GetWindowThreadProcessId(P(old),c.byref(pid))
    if pid.value:u.AllowSetForegroundWindow(pid)
    return bool(u.PostMessageW(P(old),WM_ACTIVATE_APP,0,0))

class WindowClass(c.Structure):
    _fields_=[('style',UINT),('proc',P),('ce',INT),('we',INT),('module',P),('icon',P),
              ('cursor',P),('brush',P),('menu',w.LPCWSTR),('name',w.LPCWSTR)]
class Notify(c.Structure):
    _fields_=[('size',w.DWORD),('hwnd',P),('id',UINT),('flags',UINT),('message',UINT),
              ('icon',P),('tip',c.c_wchar*128),('state',w.DWORD),('mask',w.DWORD),
              ('info',c.c_wchar*256),('timeout',UINT),('title',c.c_wchar*64),
              ('infoFlags',w.DWORD),('guid',c.c_ubyte*16),('balloon',P)]

class Tray:
    def __init__(self,window,folder=None,*,close_mode='tray'):
        if close_mode not in CLOSE_MODES:raise ValueError('Unknown close mode')
        self.close_mode=close_mode
        self.window=window
        self.name=window_class(folder)
        self.hwnd=self.child=self.icon=None
        self.ready=threading.Event()
        self.stop_event=threading.Event()
        self.lock=threading.Lock()
        self.state='idle';self.message='';self.hidden=False;self.present=False
        self.seq=0;self.exiting=False;self.notice_at=0
        self.problem=''
        self.embedded=False
        self.u=c.WinDLL('user32',use_last_error=True)
        self.sh=c.WinDLL('shell32',use_last_error=True)
        u=self.u
        self.post=function(u,'PostMessageW',w.BOOL,P,UINT,WP,LP)
        self.show=function(u,'ShowWindow',w.BOOL,P,INT)
        self.is_min=function(u,'IsIconic',w.BOOL,P)
        self.valid=function(u,'IsWindow',w.BOOL,P)
        self.fg=function(u,'SetForegroundWindow',w.BOOL,P)
        self.default=function(u,'DefWindowProcW',LP,P,UINT,WP,LP)
        self.setpos=function(u,'SetWindowPos',w.BOOL,P,P,INT,INT,INT,INT,UINT)
        self.rect=function(u,'GetClientRect',w.BOOL,P,P)
        self.bounds=function(u,'GetWindowRect',w.BOOL,P,P)
        self.set_parent=function(u,'SetParent',P,P,P)
        self.style=function(u,'GetWindowLongW',w.LONG,P,INT)
        self.setstyle=function(u,'SetWindowLongW',w.LONG,P,INT,w.LONG)
        self.destroy=function(u,'DestroyWindow',w.BOOL,P)
        self.notify=function(self.sh,'Shell_NotifyIconW',w.BOOL,UINT,P)
        self.focus=function(u,'SetFocus',P,P)
        self.thread=threading.Thread(target=self._main,name='Isle-tray',daemon=True)

    def start(self):
        self.thread.start()
        return self
    def close(self):
        self.stop_event.set()
        if self.hwnd:self.post(self.hwnd,WM_FINISH,0,0)
        if self.thread.is_alive():self.thread.join(4)
    def restore(self):
        if self.hwnd and self.embedded:
            return self.post(self.hwnd,WM_ACTIVATE_APP,0,0)
        self.window.restore()
    def minimized(self):
        return bool(self.is_min(self.hwnd)) if self.embedded else self.window.minimized()
    def command(self,cmd):
        if not self.embedded or self.exiting:return
        if cmd==CMD_OPEN:
            self._restore()
        elif cmd in (CMD_STOP,CMD_EXIT):
            with self.lock:
                if self.exiting:return
                self.seq+=1
                self.message='quit' if cmd==CMD_EXIT else 'stop'
                self.exiting=cmd==CMD_EXIT
            if self.exiting:self.notice_at=time.monotonic()
    def poll(self,obj):
        if not self.embedded:return {'enabled':False}
        if not obj or set(obj)!={'state','ack'} or obj['state'] not in STATE or type(obj['ack'])!=int:raise ValueError()
        with self.lock:
            if self.state!=obj['state']:
                self.state=obj['state'];self.post(self.hwnd,WM_REFRESH,0,0)
            if self.message=='stop' and obj['ack']==self.seq:self.message=''
            return {'enabled':True,'hidden':self.hidden,'command':self.message,'seq':self.seq}
    def finish(self,seq):
        with self.lock:
            if not self.exiting or seq!=self.seq:raise ValueError()
        self.post(self.hwnd,WM_FINISH,0,0)

    def _notify(self,action,balloon=False):
        info=Notify();info.size=c.sizeof(info);info.hwnd=self.hwnd;info.id=1
        info.flags=7;info.message=WM_TRAY;info.icon=self.icon
        info.tip='轻记 · '+STATE[self.state]+'　右键查看选项'
        if balloon:
            info.flags|=16;info.title='轻记已收起到系统托盘';info.infoFlags=0x11
            info.info=STATE[self.state]+'。点击图标返回，右键可停止识别或彻底退出。'
        return bool(self.notify(action,c.byref(info)))

    def _restore(self):
        if not self.hwnd:return
        self.hidden=False
        self.show(self.hwnd,9 if self.is_min(self.hwnd) else 5)
        self.fg(self.hwnd)
        if self.embedded:self.focus(self.child)

    def _hide(self):
        if self.exiting or not self.embedded:return
        if not self.present or not self._notify(1,True):
            # Explorer may have gone down. Keep the app accessible.
            self.present=self._notify(0,True)
            if not self.present:
                self._restore();return
        self.hidden=True;self.show(self.hwnd,0)

    def _menu(self):
        u=self.u
        create=function(u,'CreatePopupMenu',P)
        add=function(u,'AppendMenuW',w.BOOL,P,UINT,WP,w.LPCWSTR)
        track=function(u,'TrackPopupMenu',UINT,P,UINT,INT,INT,INT,P,P)
        free=function(u,'DestroyMenu',w.BOOL,P)
        menu=create()
        if not menu:return
        try:
            add(menu,1,0,'轻记  ·  '+STATE[self.state])
            add(menu,0x800,0,None)
            add(menu,0,CMD_OPEN,'打开轻记')
            add(menu,1 if self.state in ('saving','idle') else 0,CMD_STOP,'停止识别并保存')
            add(menu,0x800,0,None)
            add(menu,0,CMD_EXIT,'彻底退出')
            pt=w.POINT()
            u.GetCursorPos(c.byref(pt));self.fg(self.hwnd)
            selected=track(menu,0x102,pt.x,pt.y,0,self.hwnd,None)
            self.post(self.hwnd,0,0,0)
            if selected:self.command(selected)
        finally:free(menu)

    def _fit(self):
        if not self.embedded or self.is_min(self.hwnd) or not self.window.owned(self.child):return
        r=w.RECT()
        if not self.rect(self.hwnd,c.byref(r)) or r.right<=0 or r.bottom<=0:return
        x,y,b=self.trim
        self.setpos(self.child,None,-x,-y,r.right+2*x,r.bottom+y+b,0x0014|0x0020|0x4000)
    def _proc(self,h,msg,wp,lp):
        try:
            if msg==WM_TRAY:
                if lp in (0x202,0x203,0x405):self._restore()
                elif lp in (0x205,0x7b):self._menu()
                return 0
            if msg==self.restart:
                self.present=self._notify(0)
                if not self.present:self._restore()
                return 0
            if msg==WM_ACTIVATE_APP:self._restore();return 0
            if msg==WM_REFRESH:
                self.u.SetWindowTextW(P(h),'轻记 · '+STATE[self.state]+' · 抽动觉察助手')
                if self.present and not self._notify(1):
                    self.present=self._notify(0)
                    if not self.present:self._restore()
                return 0
            if msg==0x10 and self.close_mode=='exit':
                # WM_CLOSE must use the same recorder flush and acknowledgement
                # as the tray's Quit command. Never destroy an active browser here.
                self.command(CMD_EXIT);return 0
            if msg in (0x10,WM_PARK):
                self._hide();return 0
            if msg==0x111 and (wp&65535) in (CMD_OPEN,CMD_STOP,CMD_EXIT):
                self.command(wp&65535);return 0
            if msg==WM_FINISH:
                self.stop_event.set();return 0
            if msg==0x11:return 1
            if msg==0x16 and wp:self.stop_event.set();return 0
            if msg==5:self._fit();return 0
            if msg==7 and self.embedded:self.focus(self.child);return 0
            if msg==0x24:
                limits=c.cast(lp,c.POINTER(w.POINT))
                limits[3].x=385;limits[3].y=445;return 0
            if msg==0x2e0:
                r=c.cast(lp,c.POINTER(w.RECT)).contents
                self.setpos(h,None,r.left,r.top,r.right-r.left,r.bottom-r.top,0x14);return 0
        except Exception as exc:self.problem=repr(exc)
        return self.default(h,msg,wp,lp)

    def _main(self):
        try:self._run()
        except Exception as exc:self.problem=repr(exc)
        finally:
            self.ready.set()
            if self.present:
                self._notify(2);self.present=False
            if self.child and self.window.owned(self.child) and self.embedded:
                # Detach before destroying the frame, so a browser never dies
                # halfway through a recorder flush.
                self.embedded=False
                self.set_parent(self.child,None)
                self.setstyle(self.child,-16,self.oldstyle)
                if self.exiting or self.stop_event.is_set():self.post(self.child,0x10,0,0)
                else:self.show(self.child,5)
            if self.hwnd:self.destroy(self.hwnd);self.hwnd=None
            if self.icon:self.u.DestroyIcon(P(self.icon))
            if hasattr(self,'module'):self.u.UnregisterClassW(self.name,P(self.module))

    def _run(self):
        u=self.u
        if self.window.desktop and not u.SetThreadDesktop(P(self.window.desktop)):raise c.WinError(c.get_last_error())
        if hasattr(u,'SetThreadDpiAwarenessContext'):u.SetThreadDpiAwarenessContext(P(-4))
        for _ in range(200):
            if self.stop_event.wait(.1):return
            self.window.minimized()
            if self.window.matches:break
        candidates=[h for h in self.window.matches if self.window.owned(h)]
        if not candidates:return
        def size(h):
            r=w.RECT();self.bounds(h,c.byref(r));return (r.right-r.left)*(r.bottom-r.top)
        self.child=max(candidates,key=size)
        if size(self.child)<75000:return
        self.module=function(c.windll.kernel32,'GetModuleHandleW',P,w.LPCWSTR)(None)
        self.restart=u.RegisterWindowMessageW('TaskbarCreated')
        self.callback=WNDPROC(self._proc)
        location=Path(__file__).resolve().parent/'tools'/'isle.ico'
        self.icon=function(u,'LoadImageW',P,P,w.LPCWSTR,UINT,INT,INT,UINT)(None,str(location),1,32,32,16)
        if not self.icon:self.icon=function(u,'LoadIconW',P,P,P)(None,32512)
        if not self.icon:return
        wc=WindowClass()
        wc.proc=c.cast(self.callback,P);wc.module=self.module;wc.name=self.name
        wc.icon=self.icon;wc.cursor=function(u,'LoadCursorW',P,P,P)(None,32512);wc.brush=6
        if not function(u,'RegisterClassW',w.ATOM,P)(c.byref(wc)):raise c.WinError(c.get_last_error())
        original=w.RECT();self.bounds(self.child,c.byref(original))
        create=function(u,'CreateWindowExW',P,w.DWORD,w.LPCWSTR,w.LPCWSTR,w.DWORD,INT,INT,INT,INT,P,P,P,P)
        self.hwnd=create(0,self.name,'轻记 · 抽动觉察助手',0x02cf0000,original.left,original.top,
                      original.right-original.left,original.bottom-original.top,None,None,self.module,None)
        if not self.hwnd:raise c.WinError(c.get_last_error())
        self.present=self._notify(0)
        if not self.present:return
        child=self.child
        self.oldstyle=self.style(child,-16)
        maximized=bool(self.oldstyle&0x1000000)
        if maximized:self.show(child,9)
        c.set_last_error(0)
        if not self.setstyle(child,-16,(self.oldstyle&~0x80cf0000)|0x40000000) and c.get_last_error():
            raise c.WinError(c.get_last_error())
        c.set_last_error(0)
        if not self.set_parent(child,self.hwnd) and c.get_last_error():
            self.setstyle(child,-16,self.oldstyle)
            raise c.WinError(c.get_last_error())
        self.embedded=True
        self.trim=(0,0,0)
        self._fit();self.show(self.hwnd,3 if maximized else 5)
        self.fg(self.hwnd)
        self.ready.set()
        msg=w.MSG()
        peek=function(u,'PeekMessageW',w.BOOL,P,P,UINT,UINT,UINT)
        dispatch=function(u,'DispatchMessageW',LP,P)
        check=time.monotonic()+.4
        while not self.stop_event.is_set():
            while peek(c.byref(msg),None,0,0,1):
                if msg.message==0x12:return
                u.TranslateMessage(c.byref(msg));dispatch(c.byref(msg))
            if not self.valid(child) or not self.window.owned(child):return
            if time.monotonic()>=check:
                check=time.monotonic()+1
                if self.exiting and time.monotonic()-self.notice_at>40:
                    self._restore();self.exiting=False;self.message=''
                if not self.is_min(self.hwnd) and not self.hidden:self._insets()
            self.stop_event.wait(.025)

    def _insets(self):
        # Match the web content rect, not an assumed title bar in pixels.
        if not self.valid(self.child):return
        top=w.RECT()
        if not self.bounds(self.child,c.byref(top)):return
        candidates=[]
        @c.WINFUNCTYPE(w.BOOL,P,LP)
        def collect(hwnd,_):
            name=c.create_unicode_buffer(150)
            self.u.GetClassNameW(P(hwnd),name,len(name))
            if name.value=='Chrome_RenderWidgetHostHWND':
                rect=w.RECT();self.bounds(hwnd,c.byref(rect))
                if rect.right-rect.left>200 and rect.bottom-rect.top>160:
                    candidates.append(rect)
            return True
        self.u.EnumChildWindows(P(self.child),collect,0)
        if not candidates:return
        content=max(candidates,key=lambda r:(r.right-r.left)*(r.bottom-r.top))
        trim=(max(0,content.left-top.left),max(0,content.top-top.top),max(0,top.bottom-content.bottom))
        if trim!=self.trim and trim[0]<36 and trim[1]<140 and trim[2]<36:
            self.trim=trim;self._fit()
