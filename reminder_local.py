"""Small click-through Windows cue. Only pre-rendered art enters this module."""
import ctypes as ct
from ctypes import wintypes as wt
import threading
import time
import zlib

STYLES=('fox','heron','kitten','ring')
STATUS=('away','stall','ahead')
WIDTH,HEIGHT,FRAMES=200,152,42
SIZE=WIDTH*HEIGHT*4
STEP=.04
ACK_TIMEOUT=.8
EXSTYLE=0x80000|0x20|0x80|0x08000000  # layered, transparent, tool, no-activate

class Blend(ct.Structure):
    _fields_=[('op',ct.c_ubyte),('flags',ct.c_ubyte),('alpha',ct.c_ubyte),('format',ct.c_ubyte)]

class Header(ct.Structure):
    _fields_=[('size',wt.DWORD),('width',wt.LONG),('height',wt.LONG),('planes',wt.WORD),
              ('bits',wt.WORD),('compression',wt.DWORD),('length',wt.DWORD),
              ('xppm',wt.LONG),('yppm',wt.LONG),('used',wt.DWORD),('important',wt.DWORD)]

def frames(root,name):
    if name not in STYLES+STATUS:raise ValueError('unknown illustration')
    data=zlib.decompress((root/'cues'/(name+'.qjz')).read_bytes())
    if len(data)!=SIZE*FRAMES:raise ValueError('incomplete art')
    return data

def function(dll,name,returns,*args):
    f=getattr(dll,name)
    f.restype=returns
    f.argtypes=args
    return f

class _Cue:
    """One request owns one first-frame receipt, including repeated styles."""
    def __init__(self,name,still):
        self.name=name
        self.still=still
        self.started=time.monotonic()
        self.ready=threading.Event()
        self.shown=False

class Overlay:
    """One native thread owns all GDI objects. No input hooks or screen reads."""
    def __init__(self,root,desktop=None):
        self.root=root
        self.desktop=desktop
        self.lock=threading.Lock()
        self.wake=threading.Event()
        self.closed=False
        self.thread=None
        self.hwnd=None
        self.request=None
        self.problem=False

    def _discard_locked(self):
        if self.request:
            self.request.ready.set()
            self.request=None

    def _current_locked(self,item):
        if not item or item is not self.request:return False
        if time.monotonic()-item.started >= (FRAMES*STEP if item.shown else ACK_TIMEOUT):
            self._discard_locked()
            return False
        return True

    def show(self,name,still=False):
        if name and name not in STYLES+STATUS:raise ValueError('unknown illustration')
        with self.lock:
            if self.closed or self.problem:return False
            if not self.thread and not name:return True
            self._discard_locked()
            self.request=item=_Cue(name,still) if name else None
            self.wake.set()
            if not self.thread:
                self.thread=threading.Thread(target=self._run,name='LakeCue',daemon=True)
                try:self.thread.start()
                except RuntimeError as e:
                    self.thread=None
                    self.problem=True
                    self.reason=str(e)
                    self._discard_locked()
                    return False
        if not item:return True  # Hiding is a non-blocking cancellation.
        if not item.ready.wait(max(0,item.started+ACK_TIMEOUT-time.monotonic())):
            with self.lock:
                if self.request is item and not item.shown:
                    self._discard_locked()
                    self.wake.set()
        return item.shown

    def close(self):
        with self.lock:
            self.closed=True
            self._discard_locked()
            self.wake.set()
        if self.thread:self.thread.join(1)

    def _run(self):
        try:self._display()
        except Exception as e:self.reason=str(e)
        finally:
            with self.lock:
                if not self.closed:self.problem=True
                self._discard_locked()
                self.hwnd=None

    def _display(self):
        u=ct.WinDLL('user32',use_last_error=True)
        g=ct.WinDLL('gdi32',use_last_error=True)
        ptr=ct.c_void_p
        if self.desktop and not function(u,'SetThreadDesktop',wt.BOOL,ptr)(self.desktop):
            raise ct.WinError(ct.get_last_error())
        create=function(u,'CreateWindowExW',ptr,wt.DWORD,wt.LPCWSTR,wt.LPCWSTR,wt.DWORD,
                        ct.c_int,ct.c_int,ct.c_int,ct.c_int,ptr,ptr,ptr,ptr)
        display=function(u,'ShowWindow',wt.BOOL,ptr,ct.c_int)
        is_visible=function(u,'IsWindowVisible',wt.BOOL,ptr)
        position=function(u,'SetWindowPos',wt.BOOL,ptr,ptr,ct.c_int,ct.c_int,ct.c_int,ct.c_int,wt.UINT)
        layer=function(u,'UpdateLayeredWindow',wt.BOOL,ptr,ptr,ptr,ptr,ptr,ptr,wt.DWORD,ptr,wt.DWORD)
        workarea=function(u,'SystemParametersInfoW',wt.BOOL,wt.UINT,wt.UINT,ptr,wt.UINT)
        create_dib=function(g,'CreateDIBSection',ptr,ptr,ptr,wt.UINT,ptr,ptr,wt.DWORD)
        select=function(g,'SelectObject',ptr,ptr,ptr)
        msg=wt.MSG()
        getmsg=function(u,'PeekMessageW',wt.BOOL,ptr,ptr,wt.UINT,wt.UINT,wt.UINT)
        dispatch=function(u,'DispatchMessageW',ct.c_ssize_t,ptr)
        # A stock STATIC window carries no caption, icon, tray entry or history.
        hwnd=dc=bitmap=old=None
        try:
            hwnd=create(EXSTYLE,'STATIC','',0x80000000,0,0,WIDTH,HEIGHT,None,None,None,None)
            dc=function(g,'CreateCompatibleDC',ptr,ptr)(None)
            header=Header(ct.sizeof(Header),WIDTH,-HEIGHT,1,32,0,SIZE)
            pixels=ptr()
            bitmap=create_dib(dc,ct.byref(header),0,ct.byref(pixels),None,0)
            if not (hwnd and dc and bitmap and pixels):raise ct.WinError(ct.get_last_error())
            old=select(dc,bitmap)
            if not old:raise ct.WinError(ct.get_last_error())
            self.hwnd=hwnd
            size=wt.SIZE(WIDTH,HEIGHT)
            src=wt.POINT(0,0)
            area=wt.RECT()
            blend=Blend(0,0,255,1)
            visible=False
            last=None
            cached=None
            while True:
                while getmsg(ct.byref(msg),None,0,0,1):
                    if msg.message==0x0012:return
                    dispatch(ct.byref(msg))
                with self.lock:
                    if self.closed:break
                    self.wake.clear()
                    item=self.request if self._current_locked(self.request) else None
                if not item:
                    if visible:display(hwnd,0)
                    visible=False
                    self.wake.wait(.35)
                    continue
                name,still,started=item.name,item.still,item.started
                if name!=cached:
                    # A single five-megabyte frame buffer, irrespective of session length.
                    data=frames(self.root,name)
                    buffer=ct.c_char_p(data)
                    base=ct.cast(buffer,ptr).value
                    cached=name
                if last is not item:
                    last=item
                    if not workarea(48,0,ct.byref(area),0):raise ct.WinError(ct.get_last_error())
                    dst=wt.POINT(max(area.left,area.right-WIDTH-12),max(area.top,area.bottom-HEIGHT-18))
                elapsed=time.monotonic()-started
                idx=18 if still else min(int(elapsed/STEP),FRAMES-1)
                ct.memmove(pixels,base+SIZE*idx,SIZE)
                # Loading art and native drawing can block. Never hold the
                # request lock across either, or acknowledge a replaced cue.
                with self.lock:
                    if not self._current_locked(item):continue
                if not layer(hwnd,None,ct.byref(dst),ct.byref(size),dc,ct.byref(src),0,ct.byref(blend),2):
                    raise ct.WinError(ct.get_last_error())
                if not visible:
                    with self.lock:
                        if not self._current_locked(item):continue
                    # HWND_TOPMOST, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOMOVE | SWP_NOSIZE
                    if not position(hwnd,-1,0,0,0,0,0x53):raise ct.WinError(ct.get_last_error())
                    visible=True
                if not item.shown:
                    visible=bool(is_visible(hwnd))
                    with self.lock:
                        if not self._current_locked(item):continue
                        if not visible:
                            self._discard_locked()
                            continue
                        item.shown=True
                        item.ready.set()
                due=(FRAMES if still else idx+1)*STEP
                self.wake.wait(max(.001,due-(time.monotonic()-started)))
        finally:
            if hwnd:function(u,'DestroyWindow',wt.BOOL,ptr)(hwnd)
            if old:select(dc,old)
            if bitmap:function(g,'DeleteObject',wt.BOOL,ptr)(bitmap)
            if dc:function(g,'DeleteDC',wt.BOOL,ptr)(dc)
