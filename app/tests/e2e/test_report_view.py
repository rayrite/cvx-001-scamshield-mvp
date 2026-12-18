"""The Report view's live report panel, its tabs, and the phone bottom sheet."""
import json
import re

from playwright.sync_api import expect

from e2e.helpers import goto_app

DESKTOP = {"width": 1280, "height": 800}
TABLET = {"width": 1024, "height": 768}
SUBJECT = "is dealznike-outlet.shop legit?"
STAGE = 15_000          # ms: demo stage transitions (polling every 2 s) fit well inside


def open_app(page, server_url, **seed):
    goto_app(page, server_url, **seed)
    page.wait_for_function("document.documentElement.dataset.ready === '1'")


def send(page, text=SUBJECT, mode=None):
    if mode:
        page.locator("#composer-mode").select_option(mode)
    box = page.locator("#composer-input")
    box.fill(text)
    box.press("Enter")


def wrap_up(page):
    gate = page.locator(".gate[data-open]")
    expect(gate).to_be_visible(timeout=STAGE)
    gate.get_by_role("button", name=re.compile("No, wrap up now")).click()
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)


def indicators(ripe="low", band="red", final=True):
    return {"verdict": {"band": band, "label": "x", "rubric": "x"},
            "confidence": {"level": "high", "basis": "Two official records agree."},
            "ripeness": {"level": ripe, "basis": None, "score": None},
            "final": final, "recommend": "wrap" if ripe == "low" else "dig"}


def reply(ind, against=(), sources=(), text="Reply text"):
    return {"role": "assistant", "content": text, "ts": "2026-12-17T10:00:05+00:00", "indicators": ind,
            "sections": {"against": list(against), "for": [], "todo": [], "sources": list(sources), "rest": text}}


def open_mocked_chat(page, server_url, cid, *replies):
    """Open a stored skill conversation with one user question before each of `replies`."""
    messages = []
    for n, r in enumerate(replies):
        messages += [{"role": "user", "content": f"Question {n + 1}", "ts": "2026-12-17T10:00:00+00:00"}, r]
    conv = {"id": cid, "mode": "skill:corpcheck", "title": "Acme Corp", "messages": messages}
    page.route(re.compile(rf"/api/conversations/{cid}$"), lambda route: route.fulfill(
        status=200, content_type="application/json", body=json.dumps(conv)))
    page.goto(f"{server_url}/app?c=chat:{cid}", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")


def duplicate_ids(page):
    return page.evaluate(
        "(() => { const seen = new Set(), dup = new Set();"
        " for (const el of document.querySelectorAll('[id]')) { (seen.has(el.id) ? dup : seen).add(el.id); }"
        " return [...dup]; })()")


# ---------------------------------------------------------------- the panel builds with the check

def test_report_view_builds_live(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    panel = page.locator("aside#report")
    expect(panel).to_be_visible()
    expect(panel).to_contain_text("Your report builds here")      # nothing to report yet

    send(page)
    body = page.locator("#report-body")
    expect(body).to_contain_text("Indicators so far")             # checking
    expect(body.locator(".ind")).to_have_count(3)
    expect(body.locator(".ind .sofar")).to_have_count(3)

    gate = page.locator(".gate[data-open]")
    expect(gate).to_be_visible(timeout=STAGE)
    expect(body).to_contain_text("PRELIMINARY")                   # the gate
    expect(body.locator(".mini-v")).to_contain_text("Likely a scam")
    expect(body).to_contain_text("Waiting on you")

    gate.get_by_role("button", name=re.compile("No, wrap up now")).click()
    thread = page.locator("#thread-col")
    expect(thread.locator(".v-card")).to_be_visible(timeout=STAGE)
    expect(thread.locator(".v-card h3")).to_have_text("Likely a scam")
    expect(thread.locator(".v-card .irow")).to_be_visible()       # the compact row stays in the chat
    expect(thread.locator(".inds")).to_have_count(0)              # the cards moved to the panel
    expect(thread.locator(".ev-against")).to_have_count(0)
    expect(thread.locator(".srcs")).to_have_count(0)
    expect(thread.locator(".caveat")).to_be_visible()

    expect(body.locator(".ind")).to_have_count(3)
    expect(body.locator(".ind .sofar")).to_have_count(0)          # final: nothing is "so far" any more
    expect(body).not_to_contain_text("PRELIMINARY")
    expect(body.locator(".mini-v")).to_contain_text("Likely a scam")
    expect(body.get_by_role("heading", name="What to do now")).to_be_visible()
    assert duplicate_ids(page) == []


def test_report_tabs_hold_evidence_and_sources(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    send(page)
    wrap_up(page)

    body = page.locator("#report-body")
    tabs = body.get_by_role("tab")
    expect(tabs).to_have_text(["Summary", "Evidence", "Sources"])
    expect(body.get_by_role("tab", name="Summary")).to_have_attribute("aria-selected", "true")
    expect(body.get_by_role("tabpanel")).to_have_count(1)         # one panel shown at a time
    expect(body.get_by_role("tabpanel")).to_contain_text("What to do now")

    body.get_by_role("tab", name="Evidence").click()
    expect(body.get_by_role("tab", name="Evidence")).to_have_attribute("aria-selected", "true")
    expect(body.locator(".ev-against")).to_be_visible()
    expect(body.locator(".ev-for")).to_contain_text("We looked for signs in its favor and found none.")

    body.get_by_role("tab", name="Sources").click()
    expect(body.locator(".srcs .src").first).to_be_visible()
    expect(body.get_by_role("tabpanel")).to_have_attribute("aria-labelledby", re.compile("tab"))


def test_report_tabs_keyboard(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    send(page)
    wrap_up(page)

    body = page.locator("#report-body")
    summary = body.get_by_role("tab", name="Summary")
    evidence = body.get_by_role("tab", name="Evidence")
    sources = body.get_by_role("tab", name="Sources")
    expect(summary).to_have_attribute("tabindex", "0")            # roving tabindex
    expect(evidence).to_have_attribute("tabindex", "-1")
    expect(sources).to_have_attribute("tabindex", "-1")

    summary.focus()
    page.keyboard.press("ArrowRight")
    expect(evidence).to_be_focused()
    expect(evidence).to_have_attribute("aria-selected", "true")
    expect(evidence).to_have_attribute("tabindex", "0")
    expect(summary).to_have_attribute("tabindex", "-1")
    page.keyboard.press("End")
    expect(sources).to_be_focused()
    expect(sources).to_have_attribute("aria-selected", "true")
    page.keyboard.press("ArrowRight")                             # wraps
    expect(summary).to_be_focused()
    page.keyboard.press("ArrowLeft")                              # wraps back
    expect(sources).to_be_focused()
    page.keyboard.press("Home")
    expect(summary).to_be_focused()
    expect(summary).to_have_attribute("aria-selected", "true")
    expect(body.get_by_role("tabpanel")).to_contain_text("What to do now")


def test_report_keeps_tab_while_polling(page, server_url):
    """A re-render (the check polls every 2 s) leaves the chosen tab and its focus alone."""
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    send(page)
    body = page.locator("#report-body")
    expect(body.get_by_role("tab", name="Summary")).to_be_visible()
    body.get_by_role("tab", name="Evidence").click()
    expect(page.locator(".gate[data-open]")).to_be_visible(timeout=STAGE)      # the gate re-rendered the panel
    expect(body.get_by_role("tab", name="Evidence")).to_have_attribute("aria-selected", "true")
    expect(body.get_by_role("tab", name="Evidence")).to_be_focused()


def test_report_resets_for_a_new_check(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    send(page)
    wrap_up(page)
    page.locator("#report-body").get_by_role("tab", name="Sources").click()

    page.locator(".new-btn").click()
    expect(page.locator("#report-body")).to_contain_text("Your report builds here")
    expect(page.locator("#report-body").get_by_role("tab")).to_have_count(0)


def test_view_switch_moves_the_cards(page, server_url):
    """Cards are in the chat in Classic and in the panel in Report: the thread follows the view."""
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="classic")
    send(page)
    wrap_up(page)
    thread = page.locator("#thread-col")
    expect(thread.locator(".inds .ind")).to_have_count(3)
    expect(thread.locator(".ev-against")).to_be_visible()

    page.locator("header").get_by_role("radio", name="Report").click()
    expect(page.locator("aside#report")).to_be_visible()
    expect(thread.locator(".inds")).to_have_count(0)
    expect(thread.locator(".ev-against")).to_have_count(0)
    expect(thread.locator(".v-card .irow")).to_be_visible()
    expect(page.locator("#report-body .ind")).to_have_count(3)

    page.locator("header").get_by_role("radio", name="Classic").click()
    expect(thread.locator(".inds .ind")).to_have_count(3)
    expect(thread.locator(".v-card .irow")).to_have_count(0)


def test_report_view_chat_reply(page, server_url):
    """A chat skill's reply: verdict + compact row in the thread, the cards and evidence in the panel."""
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    send(page, "Acme Corp", "skill:corpcheck")
    reply = page.locator("#thread-col .msg.asst").first
    expect(reply.locator(".v-card h3")).to_have_text("Several red flags", timeout=STAGE)
    expect(reply.locator(".inds")).to_have_count(0)
    expect(reply.locator(".v-card .irow")).to_be_visible()
    body = page.locator("#report-body")
    expect(body.locator(".ind")).to_have_count(3)
    expect(body.locator(".mini-v")).to_contain_text("Several red flags")
    expect(body.get_by_role("tab")).to_have_count(3)


def test_citation_chip_opens_its_source(page, server_url):
    """A [1] in the evidence is a link to pill 1, which lives on the Sources tab."""
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    source = {"n": 1, "title": "Court record", "url": "https://example.com/case"}
    open_mocked_chat(page, server_url, "c_0000cc01",
                     reply(indicators("low"), against=["Sued in 2024 [1]"], sources=[source]))
    body = page.locator("#report-body")
    body.get_by_role("tab", name="Evidence").click()
    chip = body.locator("a.cite")
    expect(chip).to_have_text("1")
    url_before = page.url
    chip.click()
    expect(body.get_by_role("tab", name="Sources")).to_have_attribute("aria-selected", "true")
    expect(body.locator("#rp-src-1")).to_be_visible()
    expect(body.locator("#rp-src-1")).to_have_attribute("data-hit", "")
    assert page.url == url_before                                 # no #fragment, so no history entry and no reload of the check


def test_chat_older_replies_keep_their_cards(page, server_url):
    """The panel shows the latest reply; an earlier reply is not emptied into it."""
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    open_mocked_chat(page, server_url, "c_0000cc02",
                     reply(indicators("medium", "orange", final=False), against=["First pass finding"]),
                     reply(indicators("low", "red")))
    thread = page.locator("#thread-col")
    first, second = thread.locator(".msg.asst").nth(0), thread.locator(".msg.asst").nth(1)
    expect(first.locator(".inds .ind")).to_have_count(3)          # earlier reply: whole, as in Classic
    expect(second.locator(".inds")).to_have_count(0)              # latest reply: verdict + row, the rest is in the panel
    expect(second.locator(".v-card .irow")).to_be_visible()
    body = page.locator("#report-body")
    expect(body.locator(".mini-v")).to_contain_text("Likely a scam")
    expect(body).not_to_contain_text("PRELIMINARY")


def test_unsettled_chat_reply_is_preliminary_in_the_panel(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="report")
    open_mocked_chat(page, server_url, "c_0000cc03",
                     reply(indicators("medium", "orange", final=False), against=["A finding"]))
    body = page.locator("#report-body")
    expect(body).to_contain_text("PRELIMINARY")
    expect(body.locator(".ind .sofar")).to_have_count(3)
    expect(body).to_contain_text("Waiting on you")
    expect(page.locator("#thread-col .chat-call")).to_be_visible()    # the decision stays in the chat


# ---------------------------------------------------------------- phones: the bottom sheet

def test_phone_sheet(page, server_url):
    open_app(page, server_url)                                    # 390x844, Focus
    send(page)
    wrap_up(page)

    button = page.locator("#thread-col").get_by_role("button", name="View full report")
    expect(button).to_be_visible()
    button.click()

    sheet = page.locator("dialog#sheet")
    expect(sheet).to_have_attribute("open", "")
    expect(sheet.get_by_role("heading", name="Full report")).to_be_visible()
    assert page.evaluate("document.querySelector('#sheet').contains(document.activeElement)")   # focus is inside
    expect(sheet.locator(".ind")).to_have_count(3)
    expect(sheet.get_by_role("tab")).to_have_count(3)
    assert duplicate_ids(page) == []                              # the sheet re-renders; it never copies ids
    sheet.get_by_role("tab", name="Sources").click()
    expect(sheet.locator(".srcs .src").first).to_be_visible()

    # a modal dialog: keyboard focus cannot leave it
    # (Tab leaves the dialog only for the browser's own UI, which shows as <body>; the page
    # behind is inert, so no control outside the dialog can take focus.)
    for _ in range(12):
        page.keyboard.press("Tab")
        assert page.evaluate(
            "document.activeElement === document.body || document.querySelector('#sheet').contains(document.activeElement)")

    page.keyboard.press("Escape")
    expect(sheet).not_to_have_attribute("open", "")
    expect(button).to_be_focused()


def test_phone_sheet_close_button_returns_focus(page, server_url):
    open_app(page, server_url)
    send(page)
    wrap_up(page)
    button = page.locator("#thread-col").get_by_role("button", name="View full report")
    button.click()
    page.locator("dialog#sheet").get_by_role("button", name="Close report").click()
    expect(page.locator("dialog#sheet")).not_to_have_attribute("open", "")
    expect(button).to_be_focused()


def test_phone_has_no_report_button_before_the_answer(page, server_url):
    open_app(page, server_url)
    send(page)
    expect(page.locator(".gate[data-open]")).to_be_visible(timeout=STAGE)
    expect(page.get_by_role("button", name="View full report")).to_have_count(0)


def test_report_button_is_for_phones_only(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="classic")
    send(page)
    wrap_up(page)
    expect(page.locator("#thread-col .v-card")).to_be_visible()
    expect(page.get_by_role("button", name="View full report")).to_have_count(0)     # the answer already shows it all


# ---------------------------------------------------------------- Report under 1100 px

def test_report_falls_back_under_1100(page, server_url):
    page.set_viewport_size(TABLET)
    open_app(page, server_url, view="report")
    expect(page.locator("html")).to_have_attribute("data-layout", "classic")
    expect(page.locator("aside#report")).to_be_hidden()           # R13: the aside exists but is not shown
    button = page.locator("header").get_by_role("button", name="View full report")
    expect(button).to_be_visible()

    send(page)
    wrap_up(page)
    thread = page.locator("#thread-col")
    expect(thread.locator(".inds .ind")).to_have_count(3)         # Classic: the chat holds everything

    button.click()
    sheet = page.locator("dialog#sheet")
    expect(sheet).to_have_attribute("open", "")
    expect(sheet.locator(".ind")).to_have_count(3)
    expect(sheet.locator(".mini-v")).to_contain_text("Likely a scam")
    assert duplicate_ids(page) == []
    page.keyboard.press("Escape")
    expect(button).to_be_focused()
