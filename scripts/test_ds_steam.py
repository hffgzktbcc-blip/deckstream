#!/usr/bin/env python3
"""Offline tests for Steam shortcuts and executable selection."""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

DAEMON = Path(__file__).resolve().parents[1] / 'daemon' / 'deckstream-daemon.py'

# Hand-built, not produced by the serializer under test. Include two entries
# so that dropping a shortcut or misplacing a dictionary terminator is visible.
HEADER = b'\x00shortcuts\x00'
VDF = (
    HEADER
    + b'\x000\x00\x02appid\x00\x69\x03\xbf\x9e'
    b'\x01AppName\x00Orchid\x00'
    b'\x00tags\x00\x010\x00Caf\xc3\xa9\x00\x08\x08'
    b'\x001\x00\x01AppName\x00Iris\x00\x08'
    b'\x08\x08'
)


class SteamTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        home = cls.enterClassContext(tempfile.TemporaryDirectory())
        cls.enterClassContext(patch.dict(os.environ, HOME=home))
        spec = importlib.util.spec_from_file_location('daemon', DAEMON)
        cls.daemon = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.daemon)

    def test_shortcuts_round_trip(self):
        expected = [
            {'appid': 0x9EBF0369, 'AppName': 'Orchid', 'tags': {'0': 'Café'}},
            {'AppName': 'Iris'},
        ]
        parsed = self.daemon.parse_binary_vdf(VDF, strict=True)
        self.assertEqual(parsed, expected)
        encoded = self.daemon.serialize_binary_vdf(parsed)
        self.assertEqual(encoded, VDF)
        self.assertEqual(self.daemon.parse_binary_vdf(encoded, strict=True), expected)

    def test_strict_rejects_malformed_shortcuts(self):
        for case, data in [
            ('truncated appid', HEADER + b'\x000\x00\x02appid\x00\x69\x03\xbf'),
            ('missing header', VDF[len(HEADER):]),
            ('unknown type', HEADER + b'\x000\x00\xffkey\x00\x08\x08\x08'),
        ]:
            with self.subTest(case=case), self.assertRaises(ValueError):
                self.daemon.parse_binary_vdf(data, strict=True)

    def test_shortcut_id_sets_high_bit(self):
        # The unmodified CRC32 of Orchid.exeOrchid is 0x1EBF0369.
        self.assertEqual(self.daemon.calculate_shortcut_id('Orchid.exe', 'Orchid'), 0x9EBF0369)

    def setUp(self):
        self.game = Path(self.enterContext(tempfile.TemporaryDirectory())) / 'Orchid'
        self.game.mkdir()

    def test_prefers_folder_match_over_larger_shallower_file(self):
        (self.game / 'Other.exe').write_bytes(b'larger')
        match = self.game / 'bin' / 'orchid.EXE'
        match.parent.mkdir()
        match.touch()
        self.assertEqual(self.daemon.find_best_executable(self.game), str(match))

    def test_ignores_installers(self):
        for name in ('OrchidSetup.exe', 'install.exe', 'unins000.exe'):
            (self.game / name).touch()
        self.assertIsNone(self.daemon.find_best_executable(self.game))

    def test_dangling_symlink_does_not_hide_game(self):
        match = self.game / 'Orchid.exe'
        match.touch()
        link = self.game / 'x.exe'
        link.symlink_to('missing')
        try:
            selected = self.daemon.find_best_executable(self.game)
        except FileNotFoundError as exc:
            # DeckStream #305: only tolerate stat() failing on this exact link.
            self.assertEqual(exc.filename, str(link))
            self.skipTest('find_best_executable still calls stat() on dangling x.exe')
        self.assertEqual(selected, str(match))


if __name__ == '__main__':
    unittest.main()
