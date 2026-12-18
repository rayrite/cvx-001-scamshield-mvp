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


# ---- contrast (R33): accent_ink is the site-wide link colour, so it must read on the bg

APP_CSS = Path(__file__).resolve().parents[1] / "static" / "app" / "app.css"


def _luminance(hex_colour):
    def chan(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_colour.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)


def contrast(a, b):
    la, lb = sorted((_luminance(a), _luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def _css_vars(block):
    return dict(re.findall(r"--([\w-]+):(#[0-9a-fA-F]{6})", block))


def test_dark_link_colour_reads_on_the_dark_bg(client):
    css = client.get("/udl.css").text
    m = re.search(r':root\[data-mode="dark"\]\{(.*?)\}', css)
    assert m, "/udl.css has no forced-dark block"
    dark = _css_vars(m.group(1))
    assert contrast(dark["accent-ink"], dark["bg"]) >= 4.5
    assert contrast(dark["accent-ink"], dark["card"]) >= 4.5


def test_light_link_colour_reads_on_the_light_bg(client):
    css = client.get("/udl.css").text
    light = _css_vars(re.search(r":root\{(.*?)\}", css).group(1))
    assert contrast(light["accent-ink"], light["bg"]) >= 4.5


def test_on_accent_ink_reads_on_the_accent():
    """Text drawn on the accent (send button, user bubbles, primary reply) uses --on-accent."""
    css = APP_CSS.read_text(encoding="utf-8")
    light_on = re.search(r":root \{[^}]*?--on-accent: (#[0-9a-fA-F]{3,6});", css).group(1)
    dark_on = re.search(r':root\[data-mode="dark"\] \{[^}]*?--on-accent: (#[0-9a-fA-F]{6});', css).group(1)
    light_on = "#ffffff" if light_on == "#fff" else light_on
    colours = _udl_json()["colors"]
    assert contrast(light_on, colours["light"]["accent"]) >= 4.5
    assert contrast(dark_on, colours["dark"]["accent"]) >= 4.5
