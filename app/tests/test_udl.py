"""The palette lives in udl.json; the two fallback copies must say the same thing.

`udl.DEFAULT` is what the server uses when udl.json is missing or corrupt, and the
`DEFAULTS` block in theme.html is what "Reset to defaults" restores. Both once held the
old light-leaning palette, so a reset (or a lost file) quietly undid the dark app look.
"""
import json
import re
from pathlib import Path

import udl

THEME_HTML = Path(__file__).resolve().parents[1] / "static" / "theme.html"


def _udl_json():
    return json.loads(udl.UDL_FILE.read_text(encoding="utf-8"))


def _defaults_block():
    text = THEME_HTML.read_text(encoding="utf-8")
    m = re.search(r"const DEFAULTS = \{.*?\n\};", text, re.S)
    assert m, "theme.html has no DEFAULTS block"
    return m.group(0)


def _palette(block, name):
    m = re.search(rf"\b{name}:\s*\{{(.*?)\}}", block, re.S)
    assert m, f"DEFAULTS has no {name} palette"
    return dict(re.findall(r'(\w+):\s*"(#[0-9a-fA-F]{6})"', m.group(1)))


def test_udl_default_matches_udl_json():
    saved = _udl_json()
    assert udl.DEFAULT["mode"] == saved["mode"] == "dark"
    assert udl.DEFAULT["colors"] == saved["colors"]


def test_missing_udl_json_falls_back_to_the_dark_palette(monkeypatch, tmp_path):
    monkeypatch.setattr(udl, "UDL_FILE", tmp_path / "gone.json")
    cfg = udl.load()
    assert cfg["mode"] == "dark"
    assert cfg["colors"]["dark"]["accent"] == "#a3abff"


def test_theme_page_reset_defaults_hold_the_dark_palette():
    block = _defaults_block()
    assert "#a3abff" in block and "#1f1f1e" in block
    assert re.search(r'mode:\s*"dark"', block)


def test_theme_page_defaults_equal_udl_json():
    block = _defaults_block()
    saved = _udl_json()
    assert _palette(block, "light") == saved["colors"]["light"]
    assert _palette(block, "dark") == saved["colors"]["dark"]
