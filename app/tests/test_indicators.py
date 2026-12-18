import indicators as ind

def test_bands_and_labels():
    assert ind.band("🟠 Multiple red flags") == "orange"
    assert ind.BANDS["green"]["label"] == "No warning signs found"
    assert ind.band("no emoji") is None

def test_levels():
    assert ind.level("HIGH") == "high" and ind.level("Medium") == "medium" and ind.level("?") is None

def test_gauge_mapping():
    assert ind.ripeness_from_gauge("🟢 80/100")["level"] == "high"
    assert ind.ripeness_from_gauge("🟡 58/100") == {"level": "medium", "basis": None, "score": 58}
    assert ind.ripeness_from_gauge("🔴 exhausted")["level"] == "low"
    snap = ind.ripeness_from_gauge("not rendered")
    assert snap["level"] == "low" and snap["basis"] == "Closed by direct observation."

def test_gauge_basis_from_overall_line():
    c = "**OVERALL: 🔴 15/100** — exhausted; consolidation recommended."
    assert ind.ripeness_from_gauge("🔴 15/100", c)["basis"] == "exhausted; consolidation recommended."

def test_gauge_basis_never_reaches_past_the_line():
    """An OVERALL line with nothing after it must not borrow the next line as its basis."""
    c = "**OVERALL: 🟡 58/100**\n- next bullet that is not a basis"
    assert ind.ripeness_from_gauge("🟡 58/100", c)["basis"] is None
    c = "**OVERALL: 🟡 58/100**\n— a dash on the next line"
    assert ind.ripeness_from_gauge("🟡 58/100", c)["basis"] is None

def test_gauge_garbage():
    assert ind.ripeness_from_gauge("🟡 n/a")["level"] == "medium"
    assert ind.ripeness_from_gauge("???") == {"level": None, "basis": None, "score": None}

def test_from_stage_snap_recommends_wrap():
    meta = {"snap": True, "verdict_band": "🔴", "verdict": "Scam pattern match",
            "confidence": "High", "overall_gauge": "not rendered", "recommend": "consolidate"}
    out = ind.from_stage(meta, "", {"kind": "post_snap"}, final=False)
    assert out["verdict"] == {"band": "red", "label": "Likely a scam", "rubric": "Scam pattern match"}
    assert out["confidence"]["level"] == "high" and out["recommend"] == "wrap" and out["final"] is False

def test_from_stage_pushback_and_dig():
    base = {"verdict_band": "🟠", "confidence": "Medium", "overall_gauge": "🟢 80/100"}
    assert ind.from_stage(base, "", {"kind": "post_stage", "pushback": False}, False)["recommend"] == "dig"
    assert ind.from_stage(base, "", {"kind": "post_stage", "pushback": True}, False)["recommend"] == "wrap"

def test_from_reply_bold_lines_and_blockquote():
    t = "> **Verdict:** 🔴 Scam pattern match\n> **Confidence:** High — tier-1 record\n> **Ripeness:** LOW — closed by direct observation"
    out = ind.from_reply(t)
    assert out["confidence"] == {"level": "high", "basis": "tier-1 record"}
    assert out["ripeness"]["level"] == "low" and out["ripeness"]["basis"] == "closed by direct observation"

def test_from_reply_inline_confidence():
    out = ind.from_reply("> **Provisional verdict:** 🟠 Multiple red flags — Medium confidence *(provisional)*")
    assert out["verdict"]["band"] == "orange" and out["confidence"]["level"] == "medium"
    assert out["ripeness"]["level"] is None and out["recommend"] == "dig"

def test_missing_everything_is_null():
    out = ind.from_reply("hello")
    assert out["verdict"]["band"] is None and out["confidence"]["level"] is None and out["ripeness"]["level"] is None
    assert ind.from_stage({}, "", None, False)["confidence"]["level"] is None

def test_from_reply_verdict_ignores_coverage_legend():
    # The first-stage skill reply shows the coverage legend before the verdict line.
    t = "**Coverage map** ⚪🔵🚩🔴 would render here.\n\n> **Provisional verdict:** 🟠 Multiple red flags — Medium confidence"
    assert ind.from_reply(t)["verdict"]["band"] == "orange"
    assert ind.from_reply("Legend ⚪🔵🚩🔴 only")["verdict"]["band"] is None

def test_from_reply_basis_stays_on_its_line():
    t = "> **Confidence:** High\n> - next bullet\n- **Ripeness:** LOW\n— stray dash line"
    out = ind.from_reply(t)
    assert out["confidence"] == {"level": "high", "basis": None}
    assert out["ripeness"]["level"] == "low" and out["ripeness"]["basis"] is None

def test_from_reply_recall_check_indicator_lines():
    # Mandated recall-check block (system-prompt-recall-check.md section 7): the band sits in the bold label.
    t = ("**Coverage map** ⚪🔵🚩🔴\n\n"
         "**🔴 Recall status:** Active FDA Class II recall, agency record with specifics\n"
         "**🟢 Content authenticity:** No adverse findings, notice matches the agency page\n"
         "**Confidence:** High — agency/.gov record with specifics\n"
         "**Ripeness:** LOW — the record is closed and final")
    out = ind.from_reply(t)
    assert out["verdict"] == {"band": "red", "label": "Likely a scam", "rubric": "Scam pattern match"}
    assert out["confidence"]["level"] == "high" and out["ripeness"]["level"] == "low"
    assert out["recommend"] == "wrap"
    assert ind.from_reply("- **🟠 Recall status:** Press-only claim")["verdict"]["band"] == "orange"
