#!/usr/bin/env python3
"""find_best_executable: dangling symlinks must not abort the scan."""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

DAEMON = Path(__file__).resolve().parents[1] / 'daemon' / 'deckstream-daemon.py'


class FindBestExecutableTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        home = tempfile.TemporaryDirectory()
        cls.addClassCleanup(home.cleanup)
        patcher = patch.dict(os.environ, HOME=home.name)
        patcher.start()
        cls.addClassCleanup(patcher.stop)
        spec = importlib.util.spec_from_file_location('daemon', DAEMON)
        cls.daemon = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.daemon)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.game = Path(tmp.name) / 'Orchid'
        self.game.mkdir()

    def test_dangling_symlink_does_not_hide_valid_candidate(self):
        match = self.game / 'Orchid.exe'
        match.touch()
        (self.game / 'x.exe').symlink_to('missing')
        self.assertEqual(self.daemon.find_best_executable(self.game), str(match))

    def test_only_dangling_symlinks_finds_nothing(self):
        (self.game / 'x.exe').symlink_to('missing')
        self.assertIsNone(self.daemon.find_best_executable(self.game))


if __name__ == '__main__':
    unittest.main()
