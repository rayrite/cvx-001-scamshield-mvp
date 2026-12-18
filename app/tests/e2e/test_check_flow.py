"""The staged check as a conversation: tracker, So-far row, gate, answer, pinned row."""
import json
import re

from playwright.sync_api import expect

from e2e.helpers import goto_app

DESKTOP = {"width": 1280, "height": 800}
SUBJECT = "is dealznike-outlet.shop legit?"
STAGE = 15_000          # ms: demo stage transitions (polling every 2 s) fit well inside


def open_app(page, server_url):
    goto_app(page, server_url)
    page.wait_for_function("document.documentElement.dataset.ready === '1'")


def send(page, text=SUBJECT):
    box = page.locator("#composer-input")
    box.fill(text)
    box.press("Enter")


def open_gate(page):
    """The gate card that is waiting for an answer."""
    gate = page.locator(".gate[data-open]")
    expect(gate).to_be_visible(timeout=STAGE)
    return gate


def gate_posts(page):
    posts = []
    page.on("request", lambda r: posts.append(r) if r.method == "POST" and r.url.endswith("/gate") else None)
    return posts


def test_check_to_snap_gate(page, server_url):
    open_app(page, server_url)
    send(page)

    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user").first).to_have_text(SUBJECT)
    tracker = thread.locator(".tracker")
    expect(tracker.locator("[role=status]")).to_contain_text("Right now:")
    elapsed = tracker.locator("[data-elapsed]")
    expect(elapsed).to_have_attribute("aria-hidden", "true")    # the 1 s clock stays out of the live log
    so_far = tracker.locator(".tr-ind")
    expect(so_far).to_contain_text("So far — these will change as we check")
    expect(so_far.locator(".ipill[data-kind=verdict]")).to_contain_text("Still forming")
    expect(so_far.locator(".sofar").first).to_be_visible()

    gate = open_gate(page)
    expect(gate.get_by_role("heading", name="Your call: dig deeper?")).to_be_visible()
    primary = gate.locator(".reply.pri")
    expect(primary).to_have_count(1)
    expect(primary).to_contain_text("No, wrap up now")
    expect(primary).to_contain_text("Recommended")
    ripeness = gate.locator(".ind[data-kind=ripeness]")
    expect(ripeness).to_contain_text("No, it's settled")
    expect(ripeness).to_contain_text("SO FAR")
    expect(thread).to_contain_text("First pass done")
    expect(thread).to_contain_text("not final yet")
    expect(gate).to_contain_text("Usually 1–5 minutes")                       # R17: never the model's plan text
    gate_msg = thread.locator(".msg.asst").filter(has=gate)
    for raw in ("AGENTMETA", "T-0", "S-E", "VERDICT:", "NEXT STAGE"):
        expect(gate_msg).not_to_contain_text(raw)
    # the demo smoke test has no against/for sections: no findings heading at all
    expect(gate_msg).not_to_contain_text("Here's what stands out so far:")

    pin = page.locator("#pin")
    expect(pin).to_be_visible()
    verdict_pill = pin.locator(".ipill[data-kind=verdict]")
    expect(verdict_pill.locator('svg[aria-label="Likely a scam"]')).to_have_count(1)
    assert verdict_pill.inner_text().strip() == ""          # icon-only on a phone
    expect(pin).to_contain_text("Sure")


def test_wrap_up_answer(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url)
    send(page)
    open_gate(page).get_by_role("button", name=re.compile("No, wrap up now")).click()

    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user").nth(1)).to_have_text("No, wrap up now")
    card = thread.locator(".v-card")
    expect(card).to_be_visible(timeout=STAGE)
    expect(card.locator("h3")).to_have_text("Likely a scam")
    expect(card.locator(".ind")).to_have_count(3)
    answer = thread.locator(".msg.asst").last
    expect(answer.locator(".sofar")).to_have_count(0)
    expect(answer).to_contain_text("These three are scored separately on purpose")
    expect(answer.locator(".ev-against")).to_be_visible()
    expect(answer.locator(".ev-for")).to_contain_text("We looked for signs in its favor and found none.")
    expect(answer.get_by_role("heading", name="What to do now")).to_be_visible()
    expect(answer.locator(".srcs .src").first).to_be_visible()
    expect(answer).to_contain_text("This is a snapshot of public evidence on")

    pin = page.locator("#pin")
    expect(pin).to_be_visible()
    expect(pin.locator(".ipill[data-kind=verdict]")).to_contain_text("Likely a scam")
    jump = pin.get_by_role("button", name="Jump to answer")
    expect(jump).to_be_visible()
    jump.click()
    expect(card).to_be_focused()
    expect(page.get_by_role("button", name="Send")).to_be_enabled()


def test_dig_deeper_document(page, server_url):
    open_app(page, server_url)
    send(page)
    posts = gate_posts(page)
    open_gate(page).get_by_role("button", name=re.compile("Yes, dig deeper")).click()

    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user").nth(1)).to_have_text("Yes, dig deeper")
    expect(thread.locator(".tracker")).to_be_visible()
    expect(thread.locator(".tracker [role=status]")).to_contain_text("Writing up the evidence.")
    expect(thread.locator(".gate")).to_have_count(2, timeout=STAGE)
    expect(page.locator(".gate[data-open]")).to_have_count(1)
    assert posts[0].post_data_json == {"decision": "document"}     # dig on a snap gate


def test_custom_direction(page, server_url):
    open_app(page, server_url)
    send(page)
    open_gate(page).get_by_role("button", name="Look at something specific…").click()

    box = page.locator("#composer-input")
    expect(box).to_have_attribute("placeholder", "What should we look at?")
    wrap = page.locator(".gate[data-open]").get_by_role("button", name=re.compile("No, wrap up now"))
    expect(wrap).to_be_enabled()                # an accidental tap does not strand the user
    expect(box).to_be_focused()
    expect(page.get_by_role("button", name="Send")).to_be_enabled()
    box.fill("check who owns the domain")
    with page.expect_request(lambda r: r.method == "POST" and r.url.endswith("/gate")) as req:
        box.press("Enter")
    assert req.value.post_data_json == {"decision": "custom", "text": "check who owns the domain"}
    thread = page.locator("#thread-col")
    expect(thread.locator(".msg.user").nth(1)).to_have_text("check who owns the domain")
    expect(thread.locator(".gate")).to_have_count(2, timeout=STAGE)
    past = thread.locator(".gate.past")
    expect(past.locator(".answered")).to_have_text("Answered")
    expect(past.locator(".reply.chosen")).to_contain_text("Look at something specific…")
    expect(past).to_have_css("opacity", "1")


def test_gate_findings_from_gate_sections(page, server_url):
    findings = {"against": ["The domain is **3 days old** [1]", "No contact address"],
                "for": ["Checkout uses a known processor", "A fourth item"],
                "todo": [], "sources": [], "rest": "<!--AGENTMETA {} -->"}

    def inject(route):
        if route.request.method != "GET":
            return route.fallback()
        job = route.fetch().json()
        if job.get("status") == "awaiting_gate":
            job["gate_sections"] = findings
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(job))

    page.route(re.compile(r"/api/jobs/j_[0-9a-f]+$"), inject)
    open_app(page, server_url)
    send(page)
    gate = open_gate(page)
    msg = page.locator("#thread-col .msg.asst").filter(has=gate)
    expect(msg).to_contain_text("Here's what stands out so far:")
    items = msg.locator("ul.early li")
    expect(items).to_have_count(3)
    expect(items.first.locator("strong")).to_have_text("3 days old")
    expect(items.nth(2)).to_have_text("Checkout uses a known processor")
    expect(msg).not_to_contain_text("AGENTMETA")


def test_gate_double_click_sends_once(page, server_url):
    open_app(page, server_url)
    send(page)
    posts = gate_posts(page)
    open_gate(page).get_by_role("button", name=re.compile("No, wrap up now")).dblclick()
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)
    assert len(posts) == 1
    assert posts[0].post_data_json == {"decision": "stop"}
    expect(page.locator("#thread-col .msg.user")).to_have_count(2)


def test_reload_mid_check_resumes(page, server_url):
    open_app(page, server_url)
    send(page)
    expect(page).to_have_url(re.compile(r"/app\?c=check(:|%3A)j_[0-9a-f]+$"))
    url = page.url
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")

    assert page.url == url
    expect(page.locator("#empty")).to_be_hidden()
    expect(page.locator("#thread-col .msg.user").first).to_have_text(SUBJECT)
    open_gate(page)
    expect(page.locator("#title")).to_contain_text("dealznike-outlet.shop")


def test_stop_button_states(page, server_url):
    open_app(page, server_url)
    send(page)
    stop = page.get_by_role("button", name="Stop the check")
    expect(stop).to_be_disabled()
    expect(stop).to_have_attribute("title", "Stopping is available at the next checkpoint")

    open_gate(page)
    expect(stop).to_be_enabled()            # at a gate, Stop sends the stop decision
    posts = gate_posts(page)
    stop.click()
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)
    assert [p.post_data_json for p in posts] == [{"decision": "stop"}]


def test_error_message(page, server_url):
    def fail(route):
        if route.request.method != "GET":
            return route.fallback()
        jid = route.request.url.rsplit("/", 1)[-1]
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "id": jid, "status": "error", "stage": "smoke", "error": "z.ai is busy",
            "created": "2026-12-17T10:00:00+00:00", "input": {"text": SUBJECT, "image_count": 0},
            "verdict_history": [], "stage_log": [], "gate": None, "indicators": None,
            "gate_indicators": None, "sections": None,
        }))

    page.route(re.compile(r"/api/jobs/j_[0-9a-f]+$"), fail)
    open_app(page, server_url)
    send(page)

    thread = page.locator("#thread-col")
    expect(thread).to_contain_text("Something went wrong on our side: z.ai is busy", timeout=STAGE)
    retry = thread.get_by_role("button", name="Try again")
    expect(retry).to_be_visible()
    expect(page.get_by_role("button", name="Send")).to_be_enabled()

    with page.expect_request(lambda r: r.method == "POST" and r.url.endswith("/api/jobs")) as req:
        retry.click()
    assert req.value.post_data_json["text"] == SUBJECT


def test_poll_blips_do_not_end_the_check(page, server_url):
    """R35: a failing poll backs off (2 s, 4 s, 8 s, 15 s) and says "Reconnecting…"; it is not an error."""
    fails = {"left": 4, "seen": 0}

    def flaky(route):
        if route.request.method != "GET" or fails["left"] == 0:
            return route.fallback()
        fails["left"] -= 1
        fails["seen"] += 1
        return route.fulfill(status=503, content_type="application/json", body='{"detail": "busy"}')

    page.clock.install()                 # the backed-off retries are fast-forwarded, not waited out
    page.route(re.compile(r"/api/jobs/j_[0-9a-f]+$"), flaky)
    open_app(page, server_url)
    send(page)

    conn = page.locator("#conn-status")
    expect(conn).to_have_text("Reconnecting…")
    expect(conn).to_have_attribute("role", "status")
    assert page.locator("#thread-col #conn-status").count() == 0       # outside the live log
    for step in (2_000, 4_000, 8_000, 15_000):
        expect(page.locator("#thread-col .err")).to_have_count(0)
        page.clock.run_for(step)
    page.wait_for_function("() => document.getElementById('conn-status').textContent === ''")
    assert fails["seen"] == 4
    thread = page.locator("#thread-col")
    expect(thread.locator(".err")).to_have_count(0)
    expect(thread.get_by_role("button", name="Try again")).to_have_count(0)
    for _ in range(10):                   # ... and the check carries on to its gate
        if page.locator(".gate[data-open]").count():
            break
        page.clock.run_for(2_000)
        page.wait_for_timeout(300)
    open_gate(page)
    expect(thread.locator(".err")).to_have_count(0)


def test_missing_check_offers_a_new_check(page, server_url):
    """R35: a 404 is final: "New check", never "Try again" (there is nothing to resend)."""
    page.goto(f"{server_url}/app?c=check:j_00000000", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    thread = page.locator("#thread-col")
    expect(thread).to_contain_text("We can't find this check any more.")
    expect(thread.get_by_role("button", name="Try again")).to_have_count(0)
    expect(page.locator("#conn-status")).to_have_text("")
    thread.get_by_role("button", name="New check").click()
    expect(page.locator("#empty")).to_be_visible()


def test_gate_decision_by_keyboard_moves_focus_to_the_composer(page, server_url):
    """R36: the reply buttons are disabled once used, so focus goes on to the message box."""
    open_app(page, server_url)
    send(page)
    wrap = open_gate(page).get_by_role("button", name=re.compile("No, wrap up now"))
    wrap.focus()
    page.keyboard.press("Enter")
    expect(page.locator("#composer-input")).to_be_focused()
    assert page.evaluate("document.activeElement.id") == "composer-input"
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)


def test_image_only_check_reads_your_screenshot(page, server_url):
    """The server is sent a stock sentence for a screenshot alone; the user never sees it."""
    png = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk"
           "YPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
    open_app(page, server_url)
    page.locator("#composer-file").set_input_files(files=[{
        "name": "shot.png", "mimeType": "image/png",
        "buffer": __import__("base64").b64decode(png.split(",", 1)[1])}])
    expect(page.locator("#composer-thumbs img")).to_have_count(1)
    with page.expect_request(lambda r: r.method == "POST" and r.url.endswith("/api/jobs")) as req:
        page.locator("#composer-input").press("Enter")
    assert req.value.post_data_json["text"] == "Please check the attached screenshot."
    thread = page.locator("#thread-col")
    expect(thread.locator(".tracker .tr-hd b")).to_have_text("Checking your screenshot")
    expect(thread.locator(".msg.user")).not_to_contain_text("Please check the attached screenshot.")
    expect(page.locator("#title")).to_contain_text("your screenshot")
    expect(page).to_have_url(re.compile(r"/app\?c=check(:|%3A)j_[0-9a-f]+$"))
    page.reload(wait_until="domcontentloaded")             # opened from its link: the stored text is hidden too
    page.wait_for_function("document.documentElement.dataset.ready === '1'")
    expect(thread.locator(".msg.user").first).not_to_contain_text("Please check the attached screenshot.")
    expect(page.locator("#title")).to_contain_text("your screenshot")
