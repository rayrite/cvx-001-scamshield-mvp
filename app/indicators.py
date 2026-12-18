"""Pure normalization of the three ScamShield indicators (spec §5.1).

Verdict, confidence and ripeness are read from two sources: the AGENTMETA and
stage content of a staged check (``from_stage``), and the reply text of a chat
skill (``from_reply``). Both return the same shape::

    {"verdict":    {"band", "label", "rubric"},
     "confidence": {"level", "basis"},
     "ripeness":   {"level", "basis", "score"},
     "final":      bool,
     "recommend":  "dig" | "wrap"}

A value that was not reported is ``None``; nothing here guesses a level.
"""
from __future__ import annotations

import re

BANDS: dict[str, dict] = {
    "red":    {"emoji": "🔴", "label": "Likely a scam",          "rubric": "Scam pattern match"},
    "orange": {"emoji": "🟠", "label": "Several red flags",      "rubric": "Multiple red flags"},
    "yellow": {"emoji": "🟡", "label": "Be careful",             "rubric": "Caution"},
    "green":  {"emoji": "🟢", "label": "No warning signs found", "rubric": "No adverse findings"},
}

_BAND_BY_EMOJI = {b["emoji"]: key for key, b in BANDS.items()}
_BAND_RE = re.compile("[" + "".join(_BAND_BY_EMOJI) + "]")

_LEVELS = ("low", "medium", "high")
_GAUGE_LEVEL_BY_BAND = {"green": "high", "yellow": "medium", "orange": "low", "red": "low"}
_SNAP_BASIS = "Closed by direct observation."

_FLAGS = re.I | re.M
_CONFIDENCE_RE = re.compile(
    r"\*\*Confidence:\*\*[ \t]*(High|Medium|Low)\b[ \t]*(?:[—–-][ \t]*(.+))?", _FLAGS)
_CONFIDENCE_INLINE_RE = re.compile(r"\b(High|Medium|Low) confidence", _FLAGS)
_RIPENESS_RE = re.compile(
    r"\*\*Ripeness:\*\*[ \t]*(HIGH|MEDIUM|LOW)\b[ \t]*(?:[—–-][ \t]*(.+))?", _FLAGS)
_OVERALL_RE = re.compile(r"OVERALL:[ \t]*\S+[ \t]*\d+/100\**[ \t]*[—–-][ \t]*(.+)", _FLAGS)
_SCORE_RE = re.compile(r"(\d{1,3})\s*/\s*100")
# A line whose leading bold label carries a band emoji, e.g. "**🔴 Recall status:** ...".
_LABELLED_BAND_RE = re.compile(r"[>\s-]*\*\*[^*\n]*[" + "".join(_BAND_BY_EMOJI) + "]")


def band(text: str | None) -> str | None:
    """The first verdict emoji in ``text``, as ``red|orange|yellow|green``."""
    if not isinstance(text, str):
        return None
    m = _BAND_RE.search(text)
    return _BAND_BY_EMOJI[m.group()] if m else None


def level(text: str | None) -> str | None:
    """``High|Medium|Low`` in any case, as ``high|medium|low``; anything else is None."""
    if not isinstance(text, str):
        return None
    word = text.strip(" \t*_.").lower()
    return word if word in _LEVELS else None


def _clean(basis: str | None) -> str | None:
    basis = (basis or "").rstrip("* \t\r\n").strip()
    return basis or None


def _score_level(score: int) -> str:
    return "high" if score >= 75 else "medium" if score >= 50 else "low"


def ripeness_from_gauge(gauge: str | None, content: str = "") -> dict:
    """Map a staged-check ``overall_gauge`` such as ``"🟡 58/100"`` to a ripeness level.

    A numeric score decides the level when there is one (>=75 high, 50-74
    medium, below 50 low); otherwise the gauge emoji does. ``"not rendered"``
    (a snap verdict) is low, closed by direct observation. The basis is the text
    after the dash on the stage content's ``OVERALL:`` line, when present.
    """
    none = {"level": None, "basis": None, "score": None}
    if not isinstance(gauge, str) or not gauge.strip():
        return none
    if "not rendered" in gauge.lower():
        return {"level": "low", "basis": _SNAP_BASIS, "score": None}

    m = _SCORE_RE.search(gauge)
    score = int(m.group(1)) if m and int(m.group(1)) <= 100 else None
    if score is not None:
        lvl = _score_level(score)
    else:
        lvl = _GAUGE_LEVEL_BY_BAND.get(band(gauge))
    if lvl is None:
        return none

    overall = _OVERALL_RE.search(content) if isinstance(content, str) else None
    return {"level": lvl, "basis": _clean(overall.group(1)) if overall else None, "score": score}


def _assemble(band_key: str | None, confidence: dict, ripeness: dict,
              final: bool, wrap: bool) -> dict:
    meta = BANDS.get(band_key) if band_key else None
    return {
        "verdict": {"band": band_key,
                    "label": meta["label"] if meta else None,
                    "rubric": meta["rubric"] if meta else None},
        "confidence": confidence,
        "ripeness": ripeness,
        "final": bool(final),
        "recommend": "wrap" if wrap or ripeness["level"] == "low" else "dig",
    }


def from_stage(meta: dict, content: str, gate: dict | None, final: bool) -> dict:
    """Indicators for one staged-check stage, from its AGENTMETA and content."""
    meta = meta if isinstance(meta, dict) else {}
    gate = gate if isinstance(gate, dict) else {}
    return _assemble(
        band(meta.get("verdict_band")),
        {"level": level(meta.get("confidence")), "basis": None},
        ripeness_from_gauge(meta.get("overall_gauge"), content),
        final,
        wrap=bool(gate.get("pushback")) or gate.get("kind") == "post_snap",
    )


def _verdict_band(text: str) -> str | None:
    # A verdict line either names the verdict ("**Verdict:** 🔴 ...") or carries
    # the band inside its leading bold label ("**🔴 Recall status:** ..."). The
    # coverage legend ("**Coverage map** ⚪🔵🚩🔴") has its emoji outside the label,
    # so it is not a verdict. The first such line wins.
    for line in text.splitlines():
        if band(line) and ("verdict" in line.lower() or _LABELLED_BAND_RE.match(line)):
            return band(line)
    return None


def from_reply(text: str, final: bool = False) -> dict:
    """Indicators for a chat-skill reply, from its verdict, confidence and ripeness lines."""
    text = text if isinstance(text, str) else ""

    confidence = {"level": None, "basis": None}
    if (m := _CONFIDENCE_RE.search(text)):
        confidence = {"level": level(m.group(1)), "basis": _clean(m.group(2))}
    elif (m := _CONFIDENCE_INLINE_RE.search(text)):
        confidence = {"level": level(m.group(1)), "basis": None}

    ripeness = {"level": None, "basis": None, "score": None}
    if (m := _RIPENESS_RE.search(text)):
        ripeness = {"level": level(m.group(1)), "basis": _clean(m.group(2)), "score": None}

    return _assemble(_verdict_band(text), confidence, ripeness, final, wrap=False)
