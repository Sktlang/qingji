"""Launch the unmodified release as a user would. No camera or microphone requests."""
import ctypes,os,subprocess,tempfile,time,secrets,sys,zipfile
from ctypes import WinDLL,c_uint,c_void_p,c_wchar_p
from pathlib import Path
import win32process,win32event,win32api,win32gui,win32con

root=Path(__file__).resolve().parents[1]
binary=root/'output'/('轻记-全程录像测试.exe' if '--recording' in sys.argv else '轻记-今日奇遇.exe' if '--art' in sys.argv else '轻记-清嗓样本.exe' if '--examples' in sys.argv else '轻记-在场检测.exe' if '--presence' in sys.argv else '轻记-组合识别.exe' if '--combined' in sys.argv else '轻记-声音分析.exe' if '--audio-review' in sys.argv else '轻记.exe')
if '--companion' in sys.argv:binary=root/'output'/'轻记-湖畔陪伴.exe'
if '--dual' in sys.argv:binary=root/'output'/'轻记-双路标定.exe'
if '--calibration' in sys.argv:binary=root/'output'/'轻记-识别校准.exe'
if '--studio' in sys.argv:binary=root/'output'/'轻记-工作台.exe'
if '--isle' in sys.argv:binary=root/'output'/'轻记-星屿.exe'
if '--evolution' in sys.argv:binary=root/'output'/'轻记-进化曲线.exe'
full='--full' in sys.argv
if full:
    sys.path.insert(0,str(root/'tools'))
    from release_full import ZIP,EXE

def process_image(pid):
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    process=win32api.OpenProcess(0x1000,False,pid)
    try:
        path=ctypes.create_unicode_buffer(32768)
        size=ctypes.c_ulong(len(path))
        if not kernel.QueryFullProcessImageNameW(c_void_p(int(process)),0,path,ctypes.byref(size)):
            raise ctypes.WinError(ctypes.get_last_error())
        return Path(path.value)
    finally:process.Close()
user=WinDLL('user32',use_last_error=True)
create=user.CreateDesktopW
create.restype=c_void_p
create.argtypes=[c_wchar_p,c_void_p,c_void_p,c_uint,c_uint,c_void_p]
close=user.CloseDesktop
close.argtypes=[c_void_p]
name='SmokeTestQingJi'+secrets.token_hex(9)
desktop=create(name,None,None,0,0x01ff,None)
if not desktop:raise OSError('Cannot create private test desktop')
info=win32process.STARTUPINFO()
info.lpDesktop=name
proc=None
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
    try:
        env=dict(os.environ,LOCALAPPDATA=folder,TEMP=folder,TMP=folder)
        if full:
            release=Path(folder)/'完整解压 Test'
            with zipfile.ZipFile(ZIP) as z:z.extractall(release)
            binary=release/EXE
            env={k:v for k,v in env.items() if not k.upper().startswith(('PYTHON','VIRTUAL_ENV','CONDA','PATH','PROGRAMFILES','CHROME','EDGE'))}
            env.update({'PATH':str(Path(os.environ['SystemRoot'])/'System32'),
                        'ProgramFiles':folder,'ProgramFiles(x86)':folder,'ProgramW6432':folder,
                        'APPDATA':folder,'USERPROFILE':folder,'HOME':folder,
                        'HTTP_PROXY':'http://127.0.0.1:1','HTTPS_PROXY':'http://127.0.0.1:1','NO_PROXY':'127.0.0.1'})
            def smoke():
                return subprocess.run([binary,'--self-test'],env=env,cwd=folder,timeout=90).returncode
            assert smoke()==0,'Offline self-test failed'
            # Mutate only this test extraction. Same length to catch superficial size checks.
            part=release/'Runtime/locales/zh-CN.pak'
            original=part.read_bytes()
            part.write_bytes(bytes(len(original)))
            assert smoke()==1,'Tampered runtime accepted'
            part.write_bytes(original)
            (release/'Runtime').rename(release/'absent')
            assert smoke()==1,'Missing runtime accepted'
            (release/'absent').rename(release/'Runtime')
            print('PASS isolated self-test, corrupt and absent Runtime rejected',flush=True)
        proc,thread,pid,_=win32process.CreateProcess(str(binary),subprocess.list2cmdline([str(binary)]),
            None,None,False,0,env,folder,info)
        thread.Close()
        wins=set()
        @ctypes.WINFUNCTYPE(ctypes.c_bool,c_void_p,c_void_p)
        def callback(hwnd,_):
            if win32gui.IsWindowVisible(hwnd) and '抽动觉察助手' in win32gui.GetWindowText(hwnd):wins.add(hwnd)
            return True
        for i in range(72):
            user.EnumDesktopWindows(c_void_p(desktop),callback,None)
            if wins:break
            time.sleep(.4)
        assert wins,'Release window did not open'
        print('Packaged interface started after',round(i*.4,1),'seconds, using temporary storage.',flush=True)
        time.sleep(3)
        assert not list(Path(folder).glob('QingJiCBIT/**/*.bin'))
        assert not list(Path(folder).glob('QingJiCBIT/**/*.qjr'))
        def area(hwnd):
            x,y,w,h=win32gui.GetWindowRect(hwnd)
            return (w-x)*(h-y)
        wins.clear()
        user.EnumDesktopWindows(c_void_p(desktop),callback,None)
        target=max((h for h in wins if win32gui.IsWindow(h)),key=area)
        native=win32gui.GetClassName(target).startswith('QingJi.Isle.')
        if full:
            images={process_image(win32process.GetWindowThreadProcessId(w)[1]) for w in wins}
            if native:
                def child(w,_):
                    images.add(process_image(win32process.GetWindowThreadProcessId(w)[1]))
                    return True
                win32gui.EnumChildWindows(target,child,None)
            assert (release/'Runtime/chrome.exe') in images,images
            print('PASS extracted window belongs to Runtime/chrome.exe, no installed browser used',flush=True)
        win32gui.PostMessage(target,win32con.WM_CLOSE,0,0)
        if native:
            time.sleep(.8)
            assert not win32gui.IsWindowVisible(target)
            assert win32event.WaitForSingleObject(proc,0)!=0
            win32gui.PostMessage(target,0x8002,0,0)
            time.sleep(.8)
            assert win32gui.IsWindowVisible(target)
            win32gui.PostMessage(target,0x111,103,0)
            print('PASS real shell icon registration, WM_CLOSE keepalive, restore, full exit request',flush=True)
        elif '--isle' in sys.argv:print('Private desktop has no Explorer, direct browser fallback',flush=True)
        assert win32event.WaitForSingleObject(proc,21000)==0,'Release did not exit after close'
        assert win32process.GetExitCodeProcess(proc)==0
        print('PASS normal EXE startup and shutdown. Isolated profile remains:',bool(list(Path(folder).glob('QingJi-window-*'))),flush=True)
    finally:
        if proc:
            if win32event.WaitForSingleObject(proc,3000)!=0:win32api.TerminateProcess(proc,0)
            proc.Close()
        close(desktop)
