"""Split a final report (markdown) into the sections the chat UI renders (spec §4.4).

``split`` returns::

    {"against": [str], "for": [str], "todo": [str],
     "sources": [{"n": int, "title": str, "url": str | None}],
     "rest": str}

A section is picked by a keyword in its heading (``#``..``###``, case-insensitive).
It runs to the next heading of the same or a higher level, or to a nested heading
that is itself a section of its own. List items (``-``, ``*``, ``n.``) become
entries and stay inline markdown; a matched section with no list items yields its
paragraphs instead, and each row of a markdown table as one item (cells joined
with an em dash, header and separator rows dropped). Everything that is not part of a matched section, headings
included, goes to ``rest``. Nothing is guessed: a source only gets a ``url`` when
the item carries an http(s) link.
"""
from __future__ import annotations

import re

# Spec §4.4. Matching is on whole words: "Resources" is not "sources" and
# "for items" is not "for it". Inflected keywords ("red flags", "concerns",
# "positive signs", "recommended actions") leave the end open.
_KEYWORDS: dict[str, tuple[str, ...]] = {
    "todo":    (r"\brecommended action", r"\bwhat to do\b", r"\bdo / don't\b", r"\bdo/don't\b"),
    "for":     (r"\bmitigating\b", r"\bin its favor\b", r"\bfor it\b", r"\bpositive", r"\bgray-zone\b"),
    "against": (r"\bred flag", r"\bagainst\b", r"\bconcern", r"\badverse\b"),
    "sources": (r"\bsources\b",),
}
# When a heading carries keywords of more than one section the first key here
# wins: an action heading that names the flags it answers is `todo`, "Concerns in
# its favor" is `for`, and evidence outranks a source-ish title so red flags are
# never turned into pills.
_PRECEDENCE = ("todo", "for", "against", "sources")
_HEADING_RES = {key: re.compile("|".join(words)) for key, words in _KEYWORDS.items()}

_HEADING = re.compile(r"^(#{1,3})[ \t]+(.*?)[ \t]*#*[ \t]*$")
_FENCE = re.compile(r"^\s*(```|~~~)")
_ITEM = re.compile(r"^\s*(?:[-*]|\d+\.)[ \t]+(.*\S)?\s*$")
_RULE = re.compile(r"^\s*([-*_])(?:\s*\1){2,}\s*$")
_TABLE_ROW = re.compile(r"^\s*\|")
_TABLE_SEP = re.compile(r"^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$")
_AGENTMETA = re.compile(r"<!--AGENTMETA.*?-->", re.DOTALL)

_MD_LINK = re.compile(r"\[([^\]]*)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+\"[^\"]*\")?\)")
_BARE_URL = re.compile(r"https?://[^\s<>)\]]+")
_HTTP = re.compile(r"https?://", re.I)
_LEADING_MARK = re.compile(r"^\[\d+\]\s*")


def _classify(heading: str) -> str | None:
    text = heading.lower().replace("’", "'")
    for key in _PRECEDENCE:
        if _HEADING_RES[key].search(text):
            return key
    return None


def _items(lines: list[str]) -> list[str]:
    """List items of a section body, continuation lines folded into their item;
    with no list at all, the section's paragraphs."""
    items: list[str] = []
    cur = None          # index of the item a following line may continue
    blank = False
    saw_list = False
    for line in lines:
        item = _ITEM.match(line)
        if not line.strip():
            blank = True
        elif _RULE.match(line):
            cur, blank = None, True
        elif item:
            saw_list = True
            items.append((item.group(1) or "").strip())
            cur, blank = len(items) - 1, False
        elif cur is not None and (not blank or line[0] in " \t"):
            items[cur] = f"{items[cur]} {line.strip()}"
            blank = False
        else:
            cur, blank = None, False   # prose around a list is not an item
    if saw_list:
        return [i for i in items if i]
    out: list[str] = []
    para: list[str] = []

    def flush() -> None:
        if para:
            out.append(" ".join(para))
            para.clear()

    for i, line in enumerate(lines):
        if _TABLE_ROW.match(line):
            # Each table row is an item of its own; the header and separator rows are dropped.
            flush()
            nxt = lines[i + 1] if i + 1 < len(lines) else ""
            if not _TABLE_SEP.match(line) and not _TABLE_SEP.match(nxt):
                cells = [c.strip() for c in line.strip().strip("|").split("|")]
                row = " \u2014 ".join(c for c in cells if c)
                if row:
                    out.append(row)
        elif not line.strip() or _RULE.match(line):
            flush()
        else:
            para.append(line.strip())
    flush()
    return out


def _source(n: int, text: str) -> dict:
    url: str | None = None

    def link(m: re.Match) -> str:
        nonlocal url
        if url is None and _HTTP.match(m.group(2)):
            url = m.group(2)
        return m.group(1)

    title = _MD_LINK.sub(link, text)
    if url is None:
        bare = _BARE_URL.search(title)
        if bare:
            url = bare.group(0).rstrip(".,;:!?")
            title = title[:bare.start()] + title[bare.end():]
    title = re.sub(r"\(\s*\)", "", title)
    title = re.sub(r"\s+", " ", _LEADING_MARK.sub("", title.strip())).strip(" \t-–—:|")
    return {"n": n, "title": title or url or text, "url": url}


def split(md: str | None) -> dict:
    out: dict = {"against": [], "for": [], "todo": [], "sources": [], "rest": ""}
    if not md:
        return out
    buckets: dict[str, list[str]] = {"against": [], "for": [], "todo": [], "sources": []}
    rest: list[str] = []
    current: tuple[str, int] | None = None   # (section key, heading level)
    in_fence = False
    for line in _AGENTMETA.sub("", md).splitlines():
        if _FENCE.match(line):
            in_fence = not in_fence
        heading = None if in_fence else _HEADING.match(line)
        if heading:
            level, key = len(heading.group(1)), _classify(heading.group(2))
            if key:
                current = (key, level)
                continue
            if current and level > current[1]:
                continue                      # an unmatched sub-heading stays inside its section
            current = None
        (buckets[current[0]] if current else rest).append(line)

    out["against"] = _items(buckets["against"])
    out["for"] = _items(buckets["for"])
    out["todo"] = _items(buckets["todo"])
    out["sources"] = [_source(n, t) for n, t in enumerate(_items(buckets["sources"]), 1)]
    out["rest"] = "\n".join(rest).strip()
    return out
