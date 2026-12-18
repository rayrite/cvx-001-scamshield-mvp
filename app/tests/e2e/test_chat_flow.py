"""Chat-skill conversations, the history list, message actions and follow-up chips."""
import datetime as dt
import json
import re
import uuid

from playwright.sync_api import expect

from e2e.helpers import goto_app

DESKTOP = {"width": 1280, "height": 800}
SUBJECT = "is dealznike-outlet.shop legit?"
STAGE = 15_000          # ms: demo stage transitions (polling every 2 s) fit well inside
CHAT_URL = re.compile(r"/app\?c=chat(:|%3A)c_[0-9a-f]+$")
CHAT_API = lambda r: r.method == "POST" and r.url.endswith("/api/chat")   # noqa: E731


def open_app(page, server_url, **seed):
    goto_app(page, server_url, **seed)
    page.wait_for_function("document.documentElement.dataset.ready === '1'")


def send(page, text, mode=None):
    if mode:
        page.locator("#composer-mode").select_option(mode)
    box = page.locator("#composer-input")
    box.fill(text)
    box.press("Enter")


def start_chat(page, text="Acme Corp", mode="skill:corpcheck"):
    """Send a first chat message; returns the /api/chat response body."""
    with page.expect_response(lambda r: CHAT_API(r.request)) as resp:
        send(page, text, mode)
    return resp.value.json()


def run_check_to_answer(page, subject=SUBJECT):
    send(page, subject, "check")
    gate = page.locator(".gate[data-open]")
    expect(gate).to_be_visible(timeout=STAGE)
    gate.get_by_role("button", name=re.compile("No, wrap up now")).click()
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)


def open_drawer(page):
    page.get_by_role("button", name="Open menu").click()
    expect(page.locator("#sidebar")).to_be_visible()


def history_item(indicators, **kw):
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    return {"kind": "check", "id": "j_00000001", "title": "Some shop", "created": now, "status": "done",
            "indicators": indicators, **kw}


def indicators(conf="high", ripe="low", band="red", recommend="wrap"):
    return {"verdict": {"band": band, "label": "x", "rubric": "x"},
            "confidence": {"level": conf, "basis": None},
            "ripeness": {"level": ripe, "basis": None, "score": None},
            "final": True, "recommend": recommend}


def mock_conversation(page, cid, mode, ind, content="Reply text"):
    """Serve a stored conversation (one question, one answer with `ind`) as the server would."""
    conv = {"id": cid, "mode": mode, "title": "Acme Corp", "messages": [
        {"role": "user", "content": "Acme Corp", "ts": "2026-12-17T10:00:00+00:00"},
        {"role": "assistant", "content": content, "ts": "2026-12-17T10:00:05+00:00", "indicators": ind,
         "sections": {"against": [], "for": [], "todo": [], "sources": [], "rest": content}}]}
    page.route(re.compile(rf"/api/conversations/{cid}$"), lambda r: r.fulfill(
        status=200, content_type="application/json", body=json.dumps(conv)))


# ---------------------------------------------------------------- chat skills

def test_chat_skill_reply_without_ripeness(page, server_url):
    open_app(page, server_url)
    start_chat(page, "Acme Corp", "skill:corpcheck")

    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user .u-bub")).to_have_text("Acme Corp")
    reply = thread.locator(".msg.asst").first
    expect(reply.locator(".v-card h3")).to_have_text("Several red flags")
    expect(reply.locator(".ind[data-kind=verdict]")).to_contain_text("Several red flags")
    confidence = reply.locator(".ind[data-kind=confidence]")
    expect(confidence).to_contain_text("Medium")
    ripeness = reply.locator(".ind[data-kind=ripeness]")
    expect(ripeness).to_contain_text("Not reported")
    expect(ripeness.locator(".rscale")).to_have_count(0)          # no scale: never guessed
    expect(reply.locator(".sofar").first).to_be_visible()          # a skill reply that is not settled is provisional
    expect(page).to_have_url(CHAT_URL)
    expect(page.locator("#title")).to_have_text("Acme Corp")
    expect(page.get_by_role("button", name="Send")).to_be_enabled()

    # ripeness is not reported: the primary reply follows the server's `recommend` (dig), with
    # the Recommended tag, but the §5.4 sentence is left out (it needs a reported ripeness)
    call = reply.locator(".chat-call")
    expect(call.get_by_role("heading", name="Your call: dig deeper?")).to_be_visible()
    expect(call.locator(".reply.pri")).to_have_count(1)
    expect(call.locator(".reply.pri")).to_contain_text("Yes, dig deeper")
    expect(call.locator(".reply.pri .rec")).to_have_text("Recommended")
    expect(call.locator(".why-rec")).to_have_count(0)
    for name in ("Yes, dig deeper", "No, wrap up now", "Look at something specific…"):
        expect(call.get_by_role("button", name=name)).to_be_enabled()
    # the demo reply has no section headings, so the whole text sits open under "Full report"
    expect(reply.locator("details.full[open]")).to_contain_text("Provisional verdict")


def test_chat_pins_the_indicators(page, server_url):
    """Spec 4.5 for a chat: the latest reply's three indicators stay under the header."""
    open_app(page, server_url)
    expect(page.locator("#pin")).to_be_hidden()
    start_chat(page, "Acme Corp", "skill:corpcheck")
    pin = page.locator("#pin")
    expect(pin).to_be_visible()
    verdict = pin.locator(".ipill[data-kind=verdict]")
    expect(verdict.locator('svg[aria-label="Several red flags"]')).to_have_count(1)    # icon-only on a phone
    expect(pin.locator(".ipill[data-kind=confidence]")).to_contain_text("Sure")
    expect(pin.locator(".ipill[data-kind=confidence]")).to_contain_text("Medium")
    expect(pin.locator(".ipill[data-kind=ripeness]")).to_contain_text("Not reported")
    expect(pin).not_to_contain_text("Jump to answer")

    # a later reply that reports nothing keeps the row of the answer it follows up
    page.get_by_role("button", name="Yes, dig deeper").click()
    expect(page.locator("#thread-col .msg.asst")).to_have_count(2)
    expect(pin.locator(".ipill[data-kind=confidence]")).to_contain_text("Medium")

    # leaving the conversation clears it
    page.get_by_role("button", name="New check").first.click()
    expect(page.locator("#empty")).to_be_visible()
    expect(pin).to_be_hidden()


def test_chat_pin_on_a_wide_screen_is_provisional_until_settled(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url)
    start_chat(page, "Acme Corp", "skill:corpcheck")
    pin = page.locator("#pin")
    expect(pin.locator(".ipill[data-kind=verdict]")).to_contain_text("Several red flags")
    expect(pin.locator(".ipill[data-kind=confidence]")).to_contain_text("How sure:")
    expect(pin.locator(".sofar")).to_have_count(3)                    # a skill reply that is not settled

    # settled (ripeness Low) or a quick check (a single pass): final, so no SO FAR tags
    for cid, mode, ripe in (("c_0000aa01", "skill:corpcheck", "low"), ("c_0000aa02", "quick:scamshield", "high")):
        mock_conversation(page, cid, mode, indicators("high", ripe, "red"))
        page.goto(f"{server_url}/app?c=chat:{cid}", wait_until="domcontentloaded")
        page.wait_for_function("document.documentElement.dataset.ready === '1'")
        expect(pin.locator(".ipill[data-kind=verdict]")).to_contain_text("Likely a scam")
        expect(pin.locator(".sofar")).to_have_count(0)
        page.unroute(re.compile(rf"/api/conversations/{cid}$"))


def test_chat_go_sends_go(page, server_url):
    open_app(page, server_url)
    first = start_chat(page)
    cid = first["conversation_id"]

    with page.expect_request(CHAT_API) as req:
        page.get_by_role("button", name="Yes, dig deeper").click()
    body = req.value.post_data_json
    assert body["text"] == "go"
    assert body["conversation_id"] == cid
    assert body["mode"] == "skill:corpcheck"

    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user").nth(1)).to_have_text("Yes, dig deeper")
    expect(thread.locator(".msg.asst").nth(1)).to_contain_text("Demo mode continues")
    expect(thread.locator(".msg.asst").nth(1).locator(".v-card")).to_have_count(0)    # nothing reported: no cards
    # the first reply's decision is answered: replies disabled, the choice marked
    past = thread.locator(".chat-call.past")
    expect(past).to_have_count(1)
    expect(past.locator(".answered")).to_have_text("Answered")
    expect(past.locator(".reply.chosen")).to_contain_text("Yes, dig deeper")
    expect(past.locator(".reply:not(:disabled)")).to_have_count(0)
    expect(page.locator(".chat-call:not(.past)")).to_have_count(1)    # the new reply asks again
    # ... but it reports no indicators, so nothing is "Recommended" (the buttons stay)
    asks = page.locator(".chat-call:not(.past)")
    expect(asks.locator(".rec")).to_have_count(0)
    for name in ("Yes, dig deeper", "No, wrap up now", "Look at something specific…"):
        expect(asks.get_by_role("button", name=name)).to_be_enabled()
    expect(page).to_have_url(CHAT_URL)


def test_composer_waits_while_a_reply_is_coming(page, server_url):
    release = []

    def slow(route):
        release.append(route)            # held until the test lets it go

    page.route(re.compile(r"/api/chat$"), slow)
    open_app(page, server_url)
    send(page, "Acme Corp", "skill:corpcheck")
    thread = page.locator("#thread-col")
    expect(thread.locator("[role=status]")).to_contain_text("Looking into it.")
    wait = page.get_by_role("button", name="Please wait for the answer")
    expect(wait).to_be_disabled()
    expect(thread.locator(".msg.user .u-bub")).to_have_text("Acme Corp")
    page.locator("#composer-input").fill("a second thought")
    page.locator("#composer-input").press("Enter")           # Enter does not send while a reply is coming
    assert len(release) == 1
    release[0].fallback()
    expect(thread.locator(".v-card h3")).to_have_text("Several red flags")
    expect(page.get_by_role("button", name="Send")).to_be_enabled()
    expect(page.locator("#composer-input")).to_have_value("a second thought")     # kept, not lost


def _open_mocked(page, server_url, cid, ind):
    mock_conversation(page, cid, "skill:corpcheck", ind)
    page.goto(f"{server_url}/app?c=chat:{cid}", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    return page.locator("#thread-col .chat-call:not(.past)")


def test_decision_card_follows_ripeness(page, server_url):
    """Medium: Optional + the medium sentence. High: Recommended + the high sentence."""
    medium = "Either choice is reasonable: one loose end is left, but the picture is fairly clear."
    high = "We suggest digging deeper: there are open threads likely to change or firm up the answer."
    for n, (ripe, tag, sentence) in enumerate((("medium", "Optional", medium), ("high", "Recommended", high))):
        call = _open_mocked(page, server_url, f"c_0000bb0{n}", indicators("medium", ripe, "orange", "dig"))
        expect(call.locator(".why-rec")).to_have_text(sentence)
        expect(call.locator(".reply.pri")).to_have_count(1)
        expect(call.locator(".reply.pri")).to_contain_text("Yes, dig deeper")
        expect(call.locator(".reply.pri .rec")).to_have_text(tag)
        expect(call.get_by_role("button", name="No, wrap up now")).not_to_have_class(re.compile("pri"))


def test_decision_card_follows_recommend_without_ripeness(page, server_url):
    """Ripeness not reported: `recommend` picks the primary reply and there is no sentence."""
    dig = indicators("medium", None, "orange", "dig")
    call = _open_mocked(page, server_url, "c_0000bb10", dig)
    expect(call.locator(".reply.pri")).to_contain_text("Yes, dig deeper")
    expect(call.locator(".reply.pri .rec")).to_have_text("Recommended")
    expect(call.locator(".why-rec")).to_have_count(0)

    wrap = indicators("medium", None, "orange", "wrap")        # a pushback: the server says wrap
    call = _open_mocked(page, server_url, "c_0000bb11", wrap)
    expect(call.locator(".reply.pri")).to_have_count(1)
    expect(call.locator(".reply.pri")).to_contain_text("No, wrap up now")
    expect(call.locator(".why-rec")).to_have_count(0)

    # High ripeness against a wrap recommendation: a sentence that contradicts the primary is left out
    high_wrap = indicators("medium", "high", "orange", "wrap")
    call = _open_mocked(page, server_url, "c_0000bb12", high_wrap)
    expect(call.locator(".reply.pri")).to_contain_text("No, wrap up now")
    expect(call.locator(".why-rec")).to_have_count(0)


def test_chat_double_click_sends_once(page, server_url):
    open_app(page, server_url)
    start_chat(page)
    posts = []
    page.on("request", lambda r: posts.append(r) if CHAT_API(r) else None)
    page.get_by_role("button", name="No, wrap up now").dblclick()
    expect(page.locator("#thread-col .msg.asst")).to_have_count(2)
    assert len(posts) == 1
    assert posts[0].post_data_json["text"] == "stop"
    expect(page.locator("#thread-col .msg.user").nth(1)).to_have_text("No, wrap up now")


def test_chat_custom_direction_is_the_composer_text(page, server_url):
    open_app(page, server_url)
    start_chat(page)
    page.get_by_role("button", name="Look at something specific…").click()
    box = page.locator("#composer-input")
    expect(box).to_have_attribute("placeholder", "What should we look at?")
    expect(box).to_be_focused()
    expect(page.get_by_role("button", name="Yes, dig deeper")).to_be_enabled()   # an accidental tap strands nobody
    box.fill("check the BBB profile")
    with page.expect_request(CHAT_API) as req:
        box.press("Enter")
    assert req.value.post_data_json["text"] == "check the BBB profile"
    expect(page.locator("#thread-col .msg.user").nth(1)).to_have_text("check the BBB profile")
    expect(page.locator(".chat-call.past .reply.chosen")).to_contain_text("Look at something specific…")
    expect(box).to_have_attribute("placeholder", "Ask a follow-up…")


def test_typing_continues_the_open_chat(page, server_url):
    open_app(page, server_url)
    cid = start_chat(page)["conversation_id"]
    with page.expect_request(CHAT_API) as req:
        send(page, "tell me about their address")
    body = req.value.post_data_json
    assert body["conversation_id"] == cid and body["mode"] == "skill:corpcheck"
    expect(page.locator("#thread-col .msg.asst")).to_have_count(2)


def test_turn_cap_shows_full_message(page, server_url):
    calls = []

    def cap(route):
        calls.append(route.request)
        if len(calls) == 1:
            return route.fallback()
        return route.fulfill(status=409, content_type="application/json", body=json.dumps(
            {"detail": "conversation reached the 12-turn demo cap — start a new one"}))

    page.route(re.compile(r"/api/chat$"), cap)
    open_app(page, server_url)
    start_chat(page)
    page.get_by_role("button", name="Yes, dig deeper").click()

    thread = page.locator("#thread-col")
    expect(thread).to_contain_text("This conversation is full — start a new check.")
    expect(thread).not_to_contain_text("12-turn")
    new = thread.get_by_role("button", name="New check")
    expect(new).to_be_visible()
    expect(page.get_by_role("button", name="Send")).to_be_enabled()
    new.click()
    expect(page.locator("#empty")).to_be_visible()
    expect(page.locator("#thread-col .msg")).to_have_count(0)
    expect(page).to_have_url(re.compile(r"/app$"))


def test_chat_error_shows_the_detail_and_retries(page, server_url):
    calls = []

    def fail_once(route):
        calls.append(1)
        if len(calls) == 1:
            return route.fulfill(status=502, content_type="application/json",
                                 body=json.dumps({"detail": "z.ai is busy right now. Please try again."}))
        return route.fallback()

    page.route(re.compile(r"/api/chat$"), fail_once)
    open_app(page, server_url)
    send(page, "Acme Corp", "skill:corpcheck")
    thread = page.locator("#thread-col")
    expect(thread).to_contain_text("z.ai is busy right now. Please try again.")
    expect(thread.locator(".msg.user .u-bub")).to_have_text("Acme Corp")
    expect(page.get_by_role("button", name="Send")).to_be_enabled()
    with page.expect_request(CHAT_API) as req:
        thread.get_by_role("button", name="Try again").click()
    assert req.value.post_data_json["text"] == "Acme Corp"
    expect(thread.locator(".v-card h3")).to_have_text("Several red flags")
    expect(thread).not_to_contain_text("z.ai is busy")
    expect(thread.locator(".msg.user")).to_have_count(1)


# ---------------------------------------------------------------- history

def test_history_second_line(page, server_url):
    # the e2e server is shared, so the rows are found by their own (unique) titles
    token = uuid.uuid4().hex[:8]
    subject = f"is probe-{token}.example legit?"
    company = f"Probe Corp {token}"
    open_app(page, server_url)
    run_check_to_answer(page, subject)
    page.goto(f"{server_url}/app", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    start_chat(page, company)

    open_drawer(page)
    items = page.locator("#history .sb-item").filter(has_text=token)
    expect(items).to_have_count(2)
    chat, check = items.nth(0), items.nth(1)                  # newest first
    expect(chat.locator(".t")).to_have_text(company)
    expect(chat.locator(".t2")).to_have_text("Sure: Medium · Dig more: Not reported")
    expect(check.locator(".t")).to_have_text(subject)
    expect(check.locator(".t2")).to_have_text("Sure: High · Dig more: Low")
    for i in range(2):
        expect(items.nth(i).locator(".t2")).to_contain_text("Sure:")
    expect(items.locator(".rechk")).to_have_count(0)
    expect(page.locator("#history .sb-h").first).to_have_text("Today")


def test_history_follows_a_running_check(page, server_url):
    token = uuid.uuid4().hex[:8]
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="classic")
    send(page, f"is follow-{token}.example legit?", "check")
    item = page.locator("#history .sb-item").filter(has_text=token)
    expect(item.locator(".t2")).to_have_text(re.compile(r"^Checking… sure so far: "))
    expect(page.locator(".gate[data-open]")).to_be_visible(timeout=STAGE)
    expect(item.locator(".t2")).to_have_text("Waiting for your call")      # refreshed when the gate was reached
    page.locator(".gate[data-open]").get_by_role("button", name=re.compile("No, wrap up now")).click()
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)
    expect(item.locator(".t2")).to_have_text("Sure: High · Dig more: Low")  # and when the answer arrived
    expect(item).to_have_attribute("aria-current", "page")


def test_recheck_badge(page, server_url):
    items = [
        history_item(indicators(conf="medium", ripe="high", band="orange"), id="j_00000001", title="Needs a re-check"),
        history_item(indicators(conf="high", ripe="low"), id="j_00000002", title="Settled shop"),
        history_item(indicators(conf="low", ripe="high"), id="j_00000003", title="Still running", status="running"),
        history_item(indicators(conf="low", ripe="high"), id="j_00000004", title="At the gate", status="awaiting_gate"),
        history_item(None, id="j_00000005", title="Nothing yet", status="running"),
        {**history_item(indicators(conf="high", ripe="high", band="yellow")), "kind": "chat", "id": "c_00000006", "title": "A chat"},
    ]
    page.route(re.compile(r"/api/history"), lambda r: r.fulfill(
        status=200, content_type="application/json", body=json.dumps({"items": items})))
    open_app(page, server_url)
    open_drawer(page)

    def row(title):
        return page.locator("#history .sb-item").filter(has=page.locator(".t", has_text=re.compile(f"^{title}$")))

    expect(row("Needs a re-check").locator(".rechk")).to_have_text("Re-check")
    expect(row("Needs a re-check").locator(".rechk")).to_have_attribute(
        "title", "Worth digging more: new information is likely")         # plain words, not "ripeness"
    expect(row("Needs a re-check").locator(".t2")).to_have_text("Sure: Medium · Dig more: High")
    expect(row("A chat").locator(".rechk")).to_have_text("Re-check")
    expect(row("Settled shop").locator(".rechk")).to_have_count(0)
    expect(row("Settled shop").locator(".t2")).to_have_text("Sure: High · Dig more: Low")
    # only a finished item gets the badge
    expect(row("Still running").locator(".rechk")).to_have_count(0)
    expect(row("Still running").locator(".t2")).to_have_text("Checking… sure so far: Low")
    expect(row("At the gate").locator(".rechk")).to_have_count(0)
    expect(row("At the gate").locator(".t2")).to_have_text("Waiting for your call")
    expect(row("Nothing yet").locator(".t2")).to_have_text("Checking… sure so far: Not reported")
    # a running check shows a spinner, a finished one its verdict shape (never colour alone)
    expect(row("Still running").locator("svg .spin")).to_have_count(1)
    expect(row("Settled shop").locator('svg[data-shape="octagon"]')).to_have_count(1)
    expect(row("Needs a re-check").locator('svg[data-shape="triangle"]')).to_have_count(1)


def test_history_groups_and_search(page, server_url):
    now = dt.datetime.now(dt.timezone.utc)
    old = (now - dt.timedelta(days=40)).isoformat(timespec="seconds")
    items = [
        history_item(indicators(), id="j_00000001", title="Fresh shop"),
        history_item(indicators(), id="j_00000002", title="Ancient shop", created=old),
    ]
    page.route(re.compile(r"/api/history"), lambda r: r.fulfill(
        status=200, content_type="application/json", body=json.dumps({"items": items})))
    open_app(page, server_url)
    open_drawer(page)
    expect(page.locator("#history .sb-h")).to_have_text(["Today", "Older"])
    page.get_by_label("Search past checks").fill("ancient")
    expect(page.locator("#history .sb-item:visible")).to_have_count(1)
    expect(page.locator("#history .sb-h:visible")).to_have_text(["Older"])       # an empty group disappears
    page.get_by_label("Search past checks").fill("zzz")
    expect(page.get_by_text("No past checks match.")).to_be_visible()


def test_open_from_history(page, server_url):
    company = f"Reopen Corp {uuid.uuid4().hex[:8]}"          # the e2e server is shared: a unique title
    open_app(page, server_url)
    cid = start_chat(page, company, "skill:corpcheck")["conversation_id"]
    page.get_by_role("button", name="Yes, dig deeper").click()
    expect(page.locator("#thread-col .msg.asst")).to_have_count(2)

    page.goto(f"{server_url}/app", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    expect(page.locator("#empty")).to_be_visible()
    open_drawer(page)
    page.locator("#history .sb-item", has_text=company).click()

    expect(page).to_have_url(re.compile(rf"/app\?c=chat(:|%3A){cid}$"))
    expect(page.locator("#sidebar")).to_be_hidden()                      # the drawer closed
    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user").nth(0)).to_have_text(company)
    expect(thread.locator(".msg.user").nth(1)).to_have_text("Yes, dig deeper")     # a stored "go" reads as the button
    expect(thread.locator(".msg.asst").nth(0).locator(".v-card h3")).to_have_text("Several red flags")
    expect(thread.locator(".msg.asst").nth(1)).to_contain_text("Demo mode continues")
    expect(thread.locator(".chat-call.past .reply.chosen")).to_contain_text("Yes, dig deeper")
    expect(thread.locator(".chat-call:not(.past)")).to_have_count(1)     # the last reply can still be answered
    expect(page.locator("#title")).to_have_text(company)
    expect(page.locator("#composer-mode")).to_have_value("skill:corpcheck")
    open_drawer(page)
    expect(page.locator("#history .sb-item[aria-current=page]")).to_have_count(1)

    # and the reopened chat continues
    page.keyboard.press("Escape")
    with page.expect_request(CHAT_API) as req:
        thread.locator(".chat-call:not(.past)").get_by_role("button", name="No, wrap up now").click()
    assert req.value.post_data_json == {"mode": "skill:corpcheck", "text": "stop", "images": [], "conversation_id": cid}


def test_reopened_chat_renders_sections(page, server_url):
    """The server adds `sections` to stored replies (R5); a reopened chat draws them."""
    conv = {
        "id": "c_0000abcd", "mode": "skill:corpcheck", "title": "Acme Corp",
        "messages": [
            {"role": "user", "content": "Acme Corp", "ts": "2026-12-17T10:00:00+00:00"},
            {"role": "assistant", "content": "x", "ts": "2026-12-17T10:00:05+00:00", "indicators": indicators("high", "low", "orange"),
             "sections": {"against": ["Fake reviews [1]"], "for": [], "todo": ["Pay by card"],
                          "sources": [{"n": 1, "title": "BBB profile", "url": "https://www.bbb.org/x"}], "rest": "Intro text"}},
        ],
    }
    page.route(re.compile(r"/api/conversations/c_0000abcd$"), lambda r: r.fulfill(
        status=200, content_type="application/json", body=json.dumps(conv)))
    page.goto(f"{server_url}/app?c=chat:c_0000abcd", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")

    reply = page.locator("#thread-col .msg.asst")
    expect(reply.locator(".ev-against li")).to_have_text("Fake reviews 1")
    expect(reply.locator(".ev-for")).to_contain_text("We looked for signs in its favor and found none.")
    expect(reply.get_by_role("heading", name="What to do now")).to_be_visible()
    # read as "1. BBB profile (opens in a new tab)": the separator and the cue are visually hidden
    expect(reply.locator(".srcs .src b")).to_have_text("1")
    expect(reply.get_by_role("link", name="1. BBB profile (opens in a new tab)")).to_be_visible()
    expect(reply.locator("details.full")).not_to_have_attribute("open", "")
    # settled (ripeness Low): final cards, no decision card, the follow-up chips instead
    expect(reply.locator(".sofar")).to_have_count(0)
    expect(reply.locator(".chat-call")).to_have_count(0)
    expect(reply.get_by_role("button", name="Dig into one finding")).to_be_visible()


def test_reopening_a_missing_chat(page, server_url):
    page.goto(f"{server_url}/app?c=chat:c_00000000", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    thread = page.locator("#thread-col")
    expect(thread).to_contain_text("no such conversation")
    thread.get_by_role("button", name="New check").click()
    expect(page.locator("#empty")).to_be_visible()


# ---------------------------------------------------------------- message actions and follow-ups

def test_followup_chip_starts_chat(page, server_url):
    open_app(page, server_url)
    run_check_to_answer(page)
    answer = page.locator("#thread-col .msg.asst.answer")
    chips = answer.locator(".follow .reply")
    expect(chips).to_have_text(["How do I get my money back?", "How do I report this?", "Write a message to warn my family"])

    with page.expect_request(CHAT_API) as req:
        answer.get_by_role("button", name="How do I report this?").click()
    body = req.value.post_data_json
    assert body["mode"] == "quick:scamshield"
    assert body["conversation_id"] is None
    assert body["text"].startswith('> Earlier check of "dealznike-outlet.shop": Likely a scam.')
    assert "How sure: High · Dig more: Low" in body["text"].splitlines()[0]
    assert body["text"].endswith("\n\nHow do I report this?")

    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user .u-quote")).to_contain_text('Earlier check of "dealznike-outlet.shop"')
    expect(thread.locator(".msg.user .u-bub")).to_contain_text("How do I report this?")
    expect(thread.locator(".msg.asst").first.locator(".v-card h3")).to_have_text("Likely a scam")
    expect(thread.locator(".chat-call")).to_have_count(0)               # a quick check has no gate
    expect(thread.locator(".sofar")).to_have_count(0)
    expect(thread.locator(".follow .reply")).to_have_text(["Dig into one finding", "What should I do next?", "Explain this in simpler words"])
    expect(page).to_have_url(CHAT_URL)
    expect(page.locator("#thread-col .msg.user")).to_have_count(1)      # the check's thread was replaced

    with page.expect_request(CHAT_API) as again:
        thread.get_by_role("button", name="What should I do next?").click()
    assert again.value.post_data_json["conversation_id"] is not None
    assert again.value.post_data_json["mode"] == "quick:scamshield"
    assert again.value.post_data_json["text"] == "What should I do next?"

    # reopened from storage, the first message still reads as a quote plus the chip's words
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    first_bubble = thread.locator(".msg.user").first
    expect(first_bubble.locator(".u-quote")).to_contain_text('Earlier check of "dealznike-outlet.shop"')
    expect(first_bubble).to_contain_text("How do I report this?")
    expect(first_bubble).not_to_contain_text("> Earlier")
    expect(thread.locator(".msg.user").nth(1)).to_have_text("What should I do next?")


def test_actions(page, server_url):
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    page.set_viewport_size(DESKTOP)                         # Classic: the history list is always on screen
    open_app(page, server_url, view="classic")
    first = start_chat(page)
    cid = first["conversation_id"]
    row = page.locator(f'#history .sb-item[data-id="{cid}"]')
    expect(row).to_have_count(1)
    reply = page.locator("#thread-col .msg.asst").first

    reply.get_by_role("button", name="Copy answer").click()
    expect(reply.locator(".act-note")).to_have_text("Copied")
    copied = page.evaluate("navigator.clipboard.readText()").replace("\r\n", "\n")    # Windows keeps CRLF
    assert copied == first["reply"].strip()

    helpful = reply.get_by_role("button", name="This was helpful")
    assert page.evaluate("Object.keys(localStorage).some(k => k.startsWith('ss.helpful.'))") is False   # nothing before a click
    expect(helpful).to_have_attribute("aria-pressed", "false")
    helpful.click()
    expect(helpful).to_have_attribute("aria-pressed", "true")
    assert page.evaluate("localStorage.getItem('ss.helpful.%s.1')" % cid) == "1"
    helpful.click()
    expect(helpful).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("Object.keys(localStorage).some(k => k.startsWith('ss.helpful.'))") is False
    helpful.click()                                                      # and it is remembered across a reload
    page.goto(f"{server_url}/app?c=chat:{cid}", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    expect(page.get_by_role("button", name="This was helpful")).to_have_attribute("aria-pressed", "true")

    # More: Download report saves the reply as markdown; Delete check asks first
    more = page.get_by_role("button", name="More options")
    more.click()
    menu = page.get_by_role("menu")
    expect(menu.get_by_role("menuitem")).to_have_text(["Download report", "Delete check"])
    with page.expect_download() as dl:
        menu.get_by_role("menuitem", name="Download report").click()
    assert dl.value.suggested_filename == f"scamshield-{cid}.md"
    with open(dl.value.path(), encoding="utf-8") as fh:
        assert fh.read().strip() == first["reply"].strip()
    expect(menu).to_be_hidden()

    dialogs = []

    def answer(dialog):
        dialogs.append((dialog.type, dialog.message))
        dialog.dismiss() if len(dialogs) == 1 else dialog.accept()

    page.on("dialog", answer)
    more.click()
    page.get_by_role("menuitem", name="Delete check").click()            # dismissed: nothing is deleted
    assert page.request.get(f"{server_url}/api/conversations/{cid}").status == 200
    expect(page.locator("#thread-col .msg.asst")).to_have_count(1)
    expect(more).to_be_focused()

    more.click()
    page.get_by_role("menuitem", name="Delete check").click()            # accepted
    expect(page.locator("#empty")).to_be_visible()
    expect(page).to_have_url(re.compile(r"/app$"))
    assert [d[0] for d in dialogs] == ["confirm", "confirm"]
    assert "Delete this check?" in dialogs[0][1]
    assert page.request.get(f"{server_url}/api/conversations/{cid}").status == 404
    expect(row).to_have_count(0)                                         # gone from the history list too


def test_check_answer_actions(page, server_url):
    """A staged answer: Copy writes it as plain text, Download report links to the job's report, no Delete."""
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    open_app(page, server_url)
    run_check_to_answer(page)
    answer = page.locator("#thread-col .msg.asst.answer")
    answer.get_by_role("button", name="Copy answer").click()
    copied = page.evaluate("navigator.clipboard.readText()").replace("\r\n", "\n")
    assert copied.startswith("Likely a scam\n\nHow sure we are: High. Worth digging more? No, it's settled.")
    for part in ("What counts against it\n- ", "What counts for it\nWe looked for signs in its favor and found none.",
                 "What to do now\n1. ", "Sources\n1. ", "not a guarantee."):
        assert part in copied
    assert "**" not in copied and "AGENTMETA" not in copied
    answer.get_by_role("button", name="More options").click()
    expect(page.get_by_role("menuitem")).to_have_text(["Download report"])
    link = page.get_by_role("menuitem", name="Download report")
    expect(link).to_have_attribute("href", re.compile(r"^/api/jobs/j_[0-9a-f]+/report$"))
    with page.expect_download():
        link.click()
    page.keyboard.press("Escape")


def test_more_menu_keyboard(page, server_url):
    open_app(page, server_url)
    start_chat(page)
    more = page.get_by_role("button", name="More options")
    more.focus()
    page.keyboard.press("Enter")
    expect(page.get_by_role("menuitem", name="Download report")).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(page.get_by_role("menuitem", name="Delete check")).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(page.get_by_role("menuitem", name="Download report")).to_be_focused()   # wraps
    page.keyboard.press("Escape")
    expect(page.get_by_role("menu")).to_be_hidden()
    expect(more).to_be_focused()
    expect(more).to_have_attribute("aria-expanded", "false")


def test_share_copies_the_link_without_native_share(page, server_url):
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    page.add_init_script("Object.defineProperty(Navigator.prototype, 'share', {value: undefined, configurable: true})")
    open_app(page, server_url)
    start_chat(page)
    page.get_by_role("button", name="Share with family").click()
    expect(page.locator(".act-note")).to_have_text("Link copied")
    url = page.evaluate("navigator.clipboard.readText()")
    assert re.search(r"/app\?c=chat(:|%3A)c_[0-9a-f]+$", url)
    assert url == page.url


def test_share_uses_the_device_sheet_when_there_is_one(page, server_url):
    page.add_init_script("window.__shared = []; Object.defineProperty(Navigator.prototype, 'share', "
                         "{value: (d) => { window.__shared.push(d); return Promise.resolve(); }, configurable: true})")
    open_app(page, server_url)
    start_chat(page)
    page.get_by_role("button", name="Share with family").click()
    shared = page.evaluate("window.__shared")
    assert len(shared) == 1 and shared[0]["url"] == page.url
    assert shared[0]["title"].startswith("ScamShield")


def test_read_aloud_hidden_without_speech_synthesis(page, server_url):
    page.add_init_script("Object.defineProperty(window, 'speechSynthesis', {value: undefined, configurable: true})")
    open_app(page, server_url)
    start_chat(page)
    expect(page.get_by_role("button", name="Share with family")).to_be_visible()
    expect(page.get_by_role("button", name="Read aloud")).to_be_hidden()


def test_read_aloud_speaks_and_stops(page, server_url):
    page.add_init_script("""
        window.__spoken = []; window.__cancelled = 0;
        Object.defineProperty(window, 'speechSynthesis', {configurable: true, value: {
            speak: (u) => window.__spoken.push({text: u.text, u}), cancel: () => { window.__cancelled += 1; }}});
    """)
    open_app(page, server_url)
    start_chat(page)
    button = page.get_by_role("button", name="Read aloud")
    button.click()
    spoken = page.evaluate("window.__spoken.map(s => s.text)")
    assert len(spoken) == 1
    assert "Provisional verdict" in spoken[0] and "**" not in spoken[0] and "`" not in spoken[0]   # words, not markup
    stop = page.get_by_role("button", name="Stop reading")
    expect(stop).to_be_visible()
    stop.click()
    expect(page.get_by_role("button", name="Read aloud")).to_be_visible()
    assert page.evaluate("window.__cancelled") >= 2


def test_message_buttons_are_named_and_large_enough(page, server_url):
    open_app(page, server_url)
    start_chat(page)
    bad = page.evaluate("""() => [...document.querySelectorAll('#thread-col button')]
        .filter((b) => b.getClientRects().length)
        .map((b) => ({name: (b.getAttribute('aria-label') || b.textContent).trim(), h: b.getBoundingClientRect().height,
                      w: b.getBoundingClientRect().width}))
        .filter((b) => !b.name || b.h < 43.5 || b.w < 43.5)""")
    assert bad == []


def test_typed_followup_after_an_answer_is_a_quick_chat(page, server_url):
    """R34: text typed under a finished check follows up on it; it never starts a new paid check."""
    open_app(page, server_url)
    run_check_to_answer(page)
    jobs = []
    page.on("request", lambda r: jobs.append(r) if r.method == "POST" and r.url.endswith("/api/jobs") else None)

    box = page.locator("#composer-input")
    box.fill("How do I report this?")
    with page.expect_request(CHAT_API) as req:
        box.press("Enter")
    body = req.value.post_data_json
    assert body["mode"] == "quick:scamshield"
    assert body["conversation_id"] is None
    assert body["text"].startswith('> Earlier check of "dealznike-outlet.shop": Likely a scam.')
    assert body["text"].endswith("\n\nHow do I report this?")
    expect(page).to_have_url(CHAT_URL)
    assert jobs == []

    # the picker says what the composer does now: a follow-up, with no Worry
    mode = page.locator("#composer-mode")
    expect(mode).to_have_value("followup")
    expect(mode.locator("option:checked")).to_have_text("Follow-up")
    expect(page.locator("#composer-worry-chip")).to_be_hidden()
    expect(page.locator("#thread-col .follow .reply").first).to_be_visible()
    with page.expect_request(CHAT_API) as again:
        send(page, "And my bank?")
    assert again.value.post_data_json["conversation_id"] is not None
    assert again.value.post_data_json["mode"] == "quick:scamshield"

    page.get_by_role("button", name="Open menu").click()                # a new check starts from the first entry
    page.locator("#sidebar").get_by_role("button", name="New check").click()
    expect(mode).to_have_value("check")
    expect(page.locator("#composer-worry-chip")).to_be_visible()


def test_chat_reply_by_keyboard_moves_focus_to_the_composer(page, server_url):
    """R36: after "No, wrap up now" in a chat the focus is in the message box, not lost."""
    open_app(page, server_url)
    start_chat(page)
    wrap = page.locator(".chat-call:not(.past)").get_by_role("button", name=re.compile("No, wrap up now"))
    wrap.focus()
    with page.expect_request(CHAT_API):
        page.keyboard.press("Enter")
    expect(page.locator("#composer-input")).to_be_focused()


def test_full_report_renders_once_the_markdown_scripts_load(page, server_url):
    """The CDN scripts load async: a reply drawn before them is drawn again as markdown after."""
    page.route(re.compile(r"cdn\.jsdelivr\.net"), lambda r: r.abort())
    open_app(page, server_url)
    start_chat(page)
    full = page.locator("#thread-col details.full").first
    expect(full.locator("pre")).to_have_count(1)                          # escaped text for now
    page.evaluate("""() => {
      window.marked = { parse: (t) => `<p>${t.slice(0, 20)} <a href="https://example.com/src">a source</a></p>` };
      window.DOMPurify = { sanitize: (h) => h };
      window.dispatchEvent(new Event('load'));
    }""")
    expect(full.locator("pre")).to_have_count(0)
    link = full.get_by_role("link", name="a source")
    expect(link).to_have_attribute("target", "_blank")
    expect(link).to_have_attribute("rel", "noopener noreferrer")
