"""Splitting a final report into against/for/todo/sources sections (spec §4.4)."""
from conftest import wait
from orchestrator import DEMO_FINAL
from report_sections import split

MD = """# Final
## Red flags → technique mapping
- Domain 9 days old [1]
- 85% off pricing [2]
## Gray-zone and mitigating evidence
- Has HTTPS (free for everyone)
## Recommended actions
1. Don't pay.
2. Report to reportfraud.ftc.gov.
## Sources
- [WHOIS record](https://who.is/x)
- Nike price page
## Gaps & caveats
Thin record.
"""


def test_split_maps_headings():
    s = split(MD)
    assert s["against"] == ["Domain 9 days old [1]", "85% off pricing [2]"]
    assert s["for"] == ["Has HTTPS (free for everyone)"]
    assert s["todo"] == ["Don't pay.", "Report to reportfraud.ftc.gov."]
    assert s["sources"][0] == {"n": 1, "title": "WHOIS record", "url": "https://who.is/x"}
    assert s["sources"][1] == {"n": 2, "title": "Nike price page", "url": None}
    assert "Gaps & caveats" in s["rest"] and "Red flags" not in s["rest"]


def test_split_no_headings_all_rest():
    s = split("just a paragraph")
    assert s["against"] == [] and s["rest"] == "just a paragraph"


def test_empty_and_none_input():
    for md in ("", None):
        s = split(md)
        assert s == {"against": [], "for": [], "todo": [], "sources": [], "rest": ""}


def test_keywords_are_case_insensitive_and_cover_every_spec_heading():
    cases = {
        "against": ["Red flags", "Points AGAINST it", "Concerns", "Adverse findings"],
        "for": ["Mitigating factors", "In its favor", "The case for it", "Positive signs", "Gray-zone"],
        "todo": ["Recommended actions", "What to do now", "Do / Don't", "DO/DON'T"],
        "sources": ["Sources", "Key SOURCES"],
    }
    for key, headings in cases.items():
        for h in headings:
            s = split(f"## {h}\n- item\n")
            got = [x["title"] for x in s[key]] if key == "sources" else s[key]
            assert got == ["item"], (key, h)
            assert s["rest"] == "", (key, h)


def test_curly_apostrophe_in_heading_still_matches():
    assert split("## Do / Don’t\n- Wait a day.\n")["todo"] == ["Wait a day."]


def test_keywords_match_whole_words_not_fragments():
    # "Resources" contains "sources"; "for items" contains "for it".
    s = split("## Resources for victims\n- ic3.gov\n## The case for items\n- x\n")
    assert s["sources"] == [] and s["for"] == []
    assert "Resources for victims" in s["rest"]


def test_precedence_todo_then_for_then_against_then_sources():
    # "Concerns in its favor" is a `for` heading, not an `against` one.
    assert split("## Concerns in its favor\n- a\n")["for"] == ["a"]
    assert split("## Concerns in its favor\n- a\n")["against"] == []
    # An action heading that mentions the flags it answers is still `todo`.
    s = split("## Recommended actions for these red flags\n- b\n")
    assert s["todo"] == ["b"] and s["against"] == []
    # Evidence beats a source-ish title: never lose red flags into pills.
    s = split("## Red flags (sources included)\n- c\n")
    assert s["against"] == ["c"] and s["sources"] == []


def test_section_runs_to_next_heading_of_same_or_higher_level():
    md = ("## Red flags\n- a\n### Pricing\n- b\n## Notes\n- not a flag\n"
          "### Child of notes\n- also not\n")
    s = split(md)
    assert s["against"] == ["a", "b"]
    assert "not a flag" in s["rest"] and "Child of notes" in s["rest"]


def test_matched_nested_heading_starts_its_own_section():
    # A keyword in a level-1 title must not swallow the whole report.
    md = "# Red flags found\nIntro.\n## Recommended actions\n- Stop.\n## Sources\n- Site\n"
    s = split(md)
    assert s["todo"] == ["Stop."] and s["sources"] == [{"n": 1, "title": "Site", "url": None}]
    assert s["against"] == ["Intro."]


def test_matched_sections_under_an_unmatched_parent_are_found():
    md = "## Evidence by check line\n### Red flags\n- a\n### Positive signs\n- b\n"
    s = split(md)
    assert s["against"] == ["a"] and s["for"] == ["b"]
    assert "Evidence by check line" in s["rest"]


def test_repeated_headings_accumulate_in_order():
    s = split("## Red flags\n- a\n## Other\ntext\n## Adverse findings\n- b\n")
    assert s["against"] == ["a", "b"]
    assert s["rest"] == "## Other\ntext"


def test_list_markers_and_continuation_lines():
    md = ("## Recommended actions\n"
          "Do these in order:\n"
          "* Stop. **Now.**\n"
          "- Report it: first line\n"
          "  second line\n"
          "\n"
          "3. Call the bank\n"
          "   and freeze the card.\n"
          "\n"
          "**Bold line, not an item**\n")
    s = split(md)
    assert s["todo"] == ["Stop. **Now.**", "Report it: first line second line",
                         "Call the bank and freeze the card."]


def test_section_without_list_items_falls_back_to_paragraphs():
    md = ("## Red flags → technique mapping\n\n"
          "T-0504 order-linked carrier smishing\n(near-diagnostic).\n\n"
          "---\n\n"
          "T-0302 brand impersonation.\n")
    assert split(md)["against"] == ["T-0504 order-linked carrier smishing (near-diagnostic).",
                                    "T-0302 brand impersonation."]


def test_table_rows_become_one_item_each():
    md = ("## Red flags\n"
          "| Flag | Why |\n|---|---|\n| Domain new | 9 days |\n| Fee | by link |\n")
    assert split(md)["against"] == ["Domain new \u2014 9 days", "Fee \u2014 by link"]
    # Aligned separators, no outer pipes on the separator, and prose around the table.
    md = ("## Red flags\nIntro line.\n\n"
          "| Technique | Evidence |\n| :--- | ---: |\n| T-0504 | Fee-by-link |\n"
          "| T-0302 |  |\n\nClosing note.\n")
    assert split(md)["against"] == ["Intro line.", "T-0504 \u2014 Fee-by-link", "T-0302", "Closing note."]
    assert split(md)["rest"] == ""


def test_table_in_a_section_with_a_list_is_not_an_item():
    md = "## Red flags\n- a\n\n| H |\n|---|\n| row |\n"
    assert split(md)["against"] == ["a"]


def test_empty_matched_section_is_present_but_empty():
    s = split("## Red flags\n\n## Recommended actions\n- Stop.\n")
    assert s["against"] == [] and s["todo"] == ["Stop."] and s["rest"] == ""


def test_headings_inside_code_fences_are_not_headings():
    md = "## Notes\n```\n## Red flags\n- not real\n```\n"
    s = split(md)
    assert s["against"] == [] and "- not real" in s["rest"]


def test_agentmeta_comment_is_not_left_in_rest():
    md = ("## Gaps & caveats\nThin.\n\n"
          '<!--AGENTMETA\n{"label": "final"}\n-->')
    assert split(md)["rest"] == "## Gaps & caveats\nThin."


def test_sources_parsing():
    md = ("## Sources\n"
          "1. USPIS scam alerts — uspis.gov (accessed 2026-09-20)\n"
          "2. [FTC guidance](https://consumer.ftc.gov/x \"tip\") — accessed today\n"
          "3. [Local](javascript:alert(1))\n"
          "4. [3] FTC again — https://www.ftc.gov/y.\n"
          "5. https://who.is/z\n"
          "6. [Mail](mailto:a@b.c) and [Real](http://real.example/p)\n")
    got = split(md)["sources"]
    assert [g["n"] for g in got] == [1, 2, 3, 4, 5, 6]
    assert got[0] == {"n": 1, "title": "USPIS scam alerts — uspis.gov (accessed 2026-09-20)", "url": None}
    assert got[1] == {"n": 2, "title": "FTC guidance — accessed today", "url": "https://consumer.ftc.gov/x"}
    assert got[2] == {"n": 3, "title": "Local", "url": None}            # only http(s) becomes a link
    assert got[3] == {"n": 4, "title": "FTC again", "url": "https://www.ftc.gov/y"}
    assert got[4] == {"n": 5, "title": "https://who.is/z", "url": "https://who.is/z"}
    assert got[5] == {"n": 6, "title": "Mail and Real", "url": "http://real.example/p"}


def test_demo_final_splits_into_real_sections():
    s = split(DEMO_FINAL)
    assert s["against"] and "T-0504" in s["against"][0]
    assert len(s["todo"]) == 2 and s["todo"][1].startswith("Report: USPIS") and "see the recovery ladder" in s["todo"][1]
    assert s["for"] == []                                   # the demo report has no "in its favor" heading
    assert [x["n"] for x in s["sources"]] == [1, 2]
    assert "Subject profile" in s["rest"] and "Gaps & caveats" in s["rest"]
    assert "AGENTMETA" not in s["rest"]


# --- API level -------------------------------------------------------------------

def test_done_job_carries_sections_and_other_states_do_not(client):
    jid = client.post("/api/jobs", json={"text": "usps fee email", "worry": "legitimacy"}).json()["id"]
    j = wait(client, jid, {"awaiting_gate"})
    assert j["sections"] is None
    client.post(f"/api/jobs/{jid}/gate", json={"decision": "stop"})
    j = wait(client, jid, {"done"})
    assert j["sections"]["against"], j["sections"]
    assert j["sections"]["todo"], j["sections"]
    assert j["sections"]["sources"][0]["n"] == 1
    # the key sits beside Task 2's indicators, which are untouched
    assert j["indicators"]["final"] is True and j["gate_indicators"]["final"] is False


def test_public_view_falls_back_to_last_stage_log_content():
    import jobs
    job = {"status": "done", "report": None, "input": {},
           "stage_log": [{"content": "## Red flags\n- a\n"}]}
    assert jobs.public_view(job)["sections"]["against"] == ["a"]
    job = {"status": "done", "report": None, "input": {}, "stage_log": []}
    assert jobs.public_view(job)["sections"]["rest"] == ""


def test_chat_reply_carries_sections(client):
    r = client.post("/api/chat", json={"mode": "quick:scamshield", "text": "is this real?"}).json()
    assert set(r["sections"]) == {"against", "for", "todo", "sources", "rest"}
    assert r["sections"] == split(r["reply"])
    assert r["indicators"]["ripeness"]["level"] == "low"
