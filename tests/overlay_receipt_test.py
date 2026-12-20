"""Exercise the real cue loop and its cross-thread replies without opening a desktop."""
import ctypes as ct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import reminder_local as cues


class Block:
    """Pause one native operation until the test explicitly releases it."""
    def __init__(self):
        self.entered=threading.Event()
        self.resume=threading.Event()

    def wait(self):
        self.entered.set()
        if not self.resume.wait(4):raise TimeoutError('test barrier')


class FakeWindows:
    def __init__(self):
        self.pixels=ct.create_string_buffer(cues.SIZE)
        self.visible=False
        self.hidden=threading.Event()
        self.blocks={}
        self.fail=''
        self.frames=0
        self.positions=0

    def block(self,name):
        self.blocks[name]=b=Block()
        return b

    def bind(self,dll,name,*signature):
        def call(*args):
            b=self.blocks.pop(name,None)
            if b:b.wait()
            if name==self.fail:return 0
            if name=='PeekMessageW':return 0
            if name=='CreateDIBSection':
                ct.cast(args[3],ct.POINTER(ct.c_void_p))[0]=ct.addressof(self.pixels)
            elif name=='UpdateLayeredWindow':
                self.frames+=1
            elif name=='SetWindowPos':
                self.visible=True
                self.positions+=1
            elif name=='IsWindowVisible':return self.visible
            elif name=='ShowWindow':
                self.visible=False
                self.hidden.set()
            return 1
        return call


class Receipts(unittest.TestCase):
    def setUp(self):
        self.win=FakeWindows()
        # No real DLLs, window handles, desktop, user profile, or media.
        self.enterContext(patch.object(cues.ct,'WinDLL',create=True,return_value=self.win))
        self.enterContext(patch.object(cues,'function',self.win.bind))
        self.enterContext(patch.object(cues,'frames',return_value=bytes(cues.SIZE*cues.FRAMES)))
        self.pool=self.enterContext(ThreadPoolExecutor(max_workers=3))
        self.overlay=cues.Overlay(None)
        self.addCleanup(self.overlay.close)

    def hold(self,name):
        b=self.win.block(name)
        self.addCleanup(b.resume.set)
        return b

    def start(self,name='ahead'):
        return self.pool.submit(self.overlay.show,name,True)

    def test_repeat_waits_for_its_own_layer_even_after_idle(self):
        self.assertTrue(self.overlay.show('ahead',True))
        for hide in [False,True]:
            if hide:
                self.assertTrue(self.overlay.show(''))
                self.assertTrue(self.win.hidden.wait(1))
            frame=self.hold('UpdateLayeredWindow')
            reply=self.start()
            self.assertTrue(frame.entered.wait(1))
            self.assertFalse(reply.done())
            frame.resume.set()
            self.assertTrue(reply.result(1))
        self.assertEqual(self.win.frames,3)
        self.assertEqual(self.win.positions,2)

    def test_replacement_does_not_inherit_in_flight_reply(self):
        first=self.hold('UpdateLayeredWindow')
        a=self.start()
        self.assertTrue(first.entered.wait(1))
        second=self.hold('UpdateLayeredWindow')
        b=self.start()
        self.assertFalse(a.result(.5))
        first.resume.set()
        self.assertTrue(second.entered.wait(1))
        self.assertFalse(b.done())
        self.assertEqual(self.win.positions,0)
        second.resume.set()
        self.assertTrue(b.result(1))

    def test_hide_cancels_before_window_is_shown(self):
        frame=self.hold('UpdateLayeredWindow')
        reply=self.start()
        self.assertTrue(frame.entered.wait(1))
        self.assertTrue(self.overlay.show(''))
        self.assertFalse(reply.result(.5))
        frame.resume.set()
        self.assertTrue(self.overlay.show('ring',True))
        self.assertEqual(self.win.positions,1)

    def test_hide_while_checking_visibility_rejects_late_receipt(self):
        check=self.hold('IsWindowVisible')
        reply=self.start()
        self.assertTrue(check.entered.wait(1))
        self.assertTrue(self.win.visible)
        self.assertFalse(reply.done())
        self.assertTrue(self.overlay.show(''))
        self.assertFalse(reply.result(.5))
        check.resume.set()
        self.assertTrue(self.win.hidden.wait(1))
        self.assertIsNone(self.overlay.request)

    def test_close_releases_waiter_during_draw(self):
        frame=self.hold('UpdateLayeredWindow')
        reply=self.start()
        self.assertTrue(frame.entered.wait(1))
        closing=self.pool.submit(self.overlay.close)
        self.assertFalse(reply.result(.5))
        frame.resume.set()
        closing.result(2)
        self.assertFalse(self.overlay.thread.is_alive())
        self.assertFalse(self.overlay.show('ahead'))
        self.assertEqual(self.win.positions,0)

    def test_timeout_drops_late_draw_and_next_request_still_works(self):
        frame=self.hold('UpdateLayeredWindow')
        with patch.object(cues,'ACK_TIMEOUT',.12):
            reply=self.start()
            self.assertTrue(frame.entered.wait(1))
            self.assertFalse(reply.result(1))
        self.assertIsNone(self.overlay.request)
        frame.resume.set()
        self.assertTrue(self.overlay.show('ahead',True))
        self.assertEqual(self.win.positions,1)

    def test_visibility_is_required_even_when_drawing_succeeded(self):
        self.win.fail='IsWindowVisible'
        self.assertFalse(self.overlay.show('ahead',True))
        self.assertEqual(self.win.frames,1)
        self.assertFalse(self.overlay.problem)
        self.win.fail=''
        self.assertTrue(self.overlay.show('ahead',True))

    def test_failed_new_layer_never_reuses_previous_success(self):
        self.assertTrue(self.overlay.show('ahead',True))
        self.win.fail='UpdateLayeredWindow'
        self.assertFalse(self.overlay.show('ahead',True))
        self.assertTrue(self.overlay.problem)
        self.assertFalse(self.overlay.show('fox',True))

    def test_waits_for_successful_show_not_just_frame_copy(self):
        position=self.hold('SetWindowPos')
        self.win.fail='SetWindowPos'
        reply=self.start()
        self.assertTrue(position.entered.wait(1))
        self.assertEqual(self.win.frames,1)
        self.assertFalse(reply.done())
        position.resume.set()
        self.assertFalse(reply.result(1))
        self.assertTrue(self.overlay.problem)

    def test_renderer_exit_without_exception_fails_closed(self):
        with patch.object(self.overlay,'_display',return_value=None):
            self.assertFalse(self.overlay.show('ahead',True))
        self.assertTrue(self.overlay.problem)
        self.assertFalse(self.overlay.show('fox',True))

    def test_thread_start_failure_leaves_no_live_request(self):
        with patch.object(threading.Thread,'start',side_effect=RuntimeError('no worker')):
            self.assertFalse(self.overlay.show('ahead',True))
        self.assertIsNone(self.overlay.thread)
        self.assertIsNone(self.overlay.request)
        self.assertTrue(self.overlay.problem)


if __name__=='__main__':unittest.main()
