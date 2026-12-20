"""Isolated close preference storage and native close/park/quit semantics."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from probe import api
from tray_local import Tray, CMD_EXIT, WM_PARK, WM_REFRESH, WM_FINISH


class WindowSettings(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'window.bin'

    def server(self):
        return api.LocalServer(self.tmp.name, lambda *a: self.fail('unexpected provider request'))

    def test_default_then_exit_persists_across_startup(self):
        with self.server() as server:
            self.assertEqual(server.window_prefs({}), {'closeMode':'tray', 'warning':False})
            self.assertFalse(self.path.exists())
            server.window_prefs({'closeMode':'exit'})
            self.assertEqual(json.loads(api.crypt(self.path.read_bytes(), False)), 'exit')
        with self.server() as reboot:
            self.assertEqual(reboot.close_mode, 'exit')
            reboot.window_prefs({'closeMode':'tray'})
        with self.server() as reboot:
            self.assertEqual(reboot.close_mode, 'tray')

    def test_strict_preference_and_no_other_settings(self):
        with self.server() as server:
            for data in [{'closeMode': True}, {'closeMode':'cancel'}, {'closeMode':[]},
                         {'closeMode':'tray','key':'never'}, {'quit':True}]:
                with self.assertRaises(ValueError):
                    server.window_prefs(data)
            self.assertFalse(self.path.exists())
            self.assertEqual(server.close_mode, 'tray')

    def test_corrupt_setting_will_not_enable_background_capture(self):
        self.path.write_bytes(b'damaged')
        with self.server() as server:
            self.assertEqual(server.window_prefs({}), {'closeMode':'exit', 'warning':True})
            self.assertEqual(self.path.read_bytes(), b'damaged')
            server.window_prefs({'closeMode':'tray'})
            self.assertFalse(server.window_warning)
        with self.server() as reboot:
            self.assertEqual(reboot.close_mode, 'tray')

    def test_failed_replace_keeps_last_saved_mode_and_live_title_bar(self):
        with self.server() as s:
            s.tray = Tray(None, self.tmp.name)
            s.window_prefs({'closeMode':'exit'})
            with patch.object(api.os, 'replace', side_effect=PermissionError):
                with self.assertRaises(api.UserError):
                    s.window_prefs({'closeMode':'tray'})
            self.assertEqual(s.close_mode, 'exit')
            self.assertEqual(s.tray.close_mode, 'exit')
        with self.server() as reboot:
            self.assertEqual(reboot.close_mode, 'exit')

    def test_title_bar_routes_only_close_and_waits_for_one_quit_ack(self):
        with self.server() as s:
            tray = s.tray = Tray(None, self.tmp.name, close_mode=s.close_mode)
            tray.embedded = True
            tray.restart = 0xC001
            tray._hide = Mock()
            tray.post = Mock()
            tray._proc(0, 0x10, 0, 0)
            self.assertEqual(tray._hide.call_count, 1)
            self.assertFalse(tray.exiting)
            s.window_prefs({'closeMode':'exit'})
            tray._proc(0, WM_PARK, 0, 0)
            self.assertEqual(tray._hide.call_count, 2)
            self.assertFalse(tray.exiting)
            for _ in range(3):
                tray._proc(0, 0x10, 0, 0)
            self.assertEqual(tray.poll({'state':'recording','ack':0})['command'], 'quit')
            self.assertEqual(tray.seq, 1)
            self.assertTrue(tray.exiting)
            self.assertFalse(tray.stop_event.is_set())
            with self.assertRaises(ValueError):
                tray.finish(0)
            tray.post.assert_called_once_with(tray.hwnd, WM_REFRESH, 0, 0)
            tray.post.reset_mock()
            tray.finish(1)
            tray.post.assert_called_once_with(tray.hwnd, WM_FINISH, 0, 0)

    def test_explicit_exit_always_quits_in_background_mode(self):
        tray = Tray(None, self.tmp.name)
        tray.embedded = True
        tray.command(CMD_EXIT)
        self.assertTrue(tray.exiting)
        self.assertEqual(tray.message,'quit')

    def test_unreachable_tray_never_hides_window(self):
        tray = Tray(None, self.tmp.name)
        tray.embedded = tray.present = True
        tray._notify = Mock(return_value=False)
        tray.show = Mock()
        tray._restore = Mock()
        tray._hide()
        tray._restore.assert_called_once()
        self.assertFalse(tray.hidden)
        tray.show.assert_not_called()


if __name__ == '__main__':
    unittest.main()
