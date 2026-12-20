"""One transient tray icon on the current desktop, no visible app or devices."""
import ctypes as c
from pathlib import Path
import sys
import tempfile
import win32gui
import win32con

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from tray_local import Tray


def main():
    with tempfile.TemporaryDirectory() as temp:
        shell=Tray(None,temp)
        # A hidden STATIC window receives this test icon's callbacks.
        shell.hwnd=win32gui.CreateWindowEx(0,'STATIC','QingJi shell test',
            win32con.WS_POPUP,0,0,0,0,0,0,0,None)
        try:
            shell.icon=win32gui.LoadImage(0,str(ROOT/'tools'/'isle.ico'),
                win32con.IMAGE_ICON,32,32,win32con.LR_LOADFROMFILE)
            assert shell.icon
            assert shell._notify(0),('Shell_NotifyIconW NIM_ADD',c.get_last_error())
            try:
                assert shell._notify(1),('NIM_MODIFY',c.get_last_error())
            finally:
                assert shell._notify(2),('NIM_DELETE',c.get_last_error())
            print('PASS Explorer registered, updated and removed the bundled icon without a balloon')
        finally:
            if shell.icon:win32gui.DestroyIcon(shell.icon)
            win32gui.DestroyWindow(shell.hwnd)

if __name__=='__main__':main()
