"""The responsive and accessibility sweep: overflow at four widths in every view and moment,
a 2,000-character unbroken URL, reduced motion, the site nav, and the reading sizes."""
import contextlib
import re

import pytest
from playwright.sync_api import expect

from e2e.helpers import goto_app
from e2e.test_shell import NAMES_AND_TARGETS

VIEWS = ("focus", "classic", "report")
HEIGHT = {1280: 800, 1024: 768, 768: 1024, 390: 844}      # the four widths of spec 11, with a usual height each
REPORT_MIN = 1100       # the narrowest Report layout (sidebar + thread + panel): swept as well
SUBJECT = "is dealznike-outlet.shop legit?"
LONG_URL = "https://example.com/" + "x" * 1980                # 2,000 characters, no break opportunity
STAGE = 15_000          # ms: demo stage transitions (polling every 2 s) fit well inside

# The page may not scroll sideways, nothing in the thread may stick out past the stage, no scale
# word may break mid-word, and the pinned row must hold all of its pills without scrolling (its
# third number is how many lines they sit in).
OVERFLOW = """() => {
  const doc = document.documentElement;
  const edge = document.querySelector('main').getBoundingClientRect().right;
  const out = [...document.querySelectorAll('.col *')].filter(el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.right > edge + 1;
  }).slice(0, 5).map(el => `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80) +
    ` right=${Math.round(el.getBoundingClientRect().right)}`);
  const broken = [...document.querySelectorAll('.rscale span, .scale-l span')].filter(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length > 1;           // a scale word split over two lines
  }).map(el => el.textContent);
  // body and .app clip sideways overflow, so the page itself never scrolls: look at the boxes
  const shown = el => { const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const name = el => `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80);
  const past = [...document.querySelectorAll('.app *')].filter(el => shown(el) &&
    el.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 5)
    .map(el => name(el) + ` right=${Math.round(el.getBoundingClientRect().right)}`);
  const scrolls = [document.body, document.querySelector('.app'), ...document.querySelectorAll('.app *')]
    .filter(el => el && shown(el) && (el.matches('body, .app') || /auto|scroll/.test(getComputedStyle(el).overflowX)) &&
      el.scrollWidth > el.clientWidth + 1).slice(0, 5)
    .map(el => name(el) + ` ${el.scrollWidth}>${el.clientWidth}`);
  const row = document.querySelector('#pin .irow');
  const pinned = row && row.getClientRects().length ? [row.scrollWidth, row.clientWidth,
    new Set([...row.querySelectorAll('.ipill')].map(p => Math.round(p.getBoundingClientRect().top))).size] : null;
  return {page: [doc.scrollWidth, window.innerWidth], edge: Math.round(edge), out, broken, pinned, past, scrolls};
}"""


def ready(page):
    page.wait_for_function("document.documentElement.dataset.ready === '1'")


def send(page, text, mode=None):
    if mode:
        page.locator("#composer-mode").select_option(mode)
    box = page.locator("#composer-input")
    box.fill(text)
    box.press("Enter")


def show(page, view):
    """Switch the stored view and reload: the open check or chat resumes from its `?c=` link."""
    page.evaluate("v => localStorage.setItem('ss.view', v)", view)
    page.reload(wait_until="domcontentloaded")
    ready(page)


def overflow(page, where, one_line=False):
    """What sticks out at this moment, as a list of readable problems (empty when all is well).

    `one_line` also wants the pinned row's pills side by side: on a phone the row has to fit 390 px
    without wrapping into a second line."""
    res = page.evaluate(OVERFLOW)
    problems = []
    if res["page"][0] > res["page"][1]:
        problems.append(f"{where}: the page scrolls sideways ({res['page'][0]} > {res['page'][1]})")
    if res["out"]:
        problems.append(f"{where}: past the stage edge ({res['edge']}): {res['out']}")
    if res["past"]:
        problems.append(f"{where}: past the window's right edge: {res['past']}")
    if res["scrolls"]:
        problems.append(f"{where}: scrolls sideways: {res['scrolls']}")
    if res["broken"]:
        problems.append(f"{where}: scale words split over two lines: {res['broken']}")
    if res["pinned"] and res["pinned"][0] > res["pinned"][1]:
        problems.append(f"{where}: the pinned row scrolls sideways ({res['pinned'][0]} > {res['pinned'][1]})")
    if one_line and res["pinned"] and res["pinned"][2] > 1:
        problems.append(f"{where}: the pinned row wraps into {res['pinned'][2]} lines")
    return problems


def open_gate(page):
    gate = page.locator(".gate[data-open]")
    expect(gate).to_be_visible(timeout=STAGE)
    return gate


def wrap_up(page):
    open_gate(page).get_by_role("button", name=re.compile("No, wrap up now")).click()
    expect(page.locator(".v-card")).to_be_visible(timeout=STAGE)


@contextlib.contextmanager
def fresh_page(browser, **context_options):
    context = browser.new_context(viewport={"width": 390, "height": 844}, **context_options)
    pg = context.new_page()
    page_errors = []
    pg.on("pageerror", lambda exc: page_errors.append(str(exc)))
    try:
        yield pg
    finally:
        context.close()
    assert not page_errors, "uncaught page errors:\n" + "\n".join(page_errors)


# ---------------------------------------------------------------- no horizontal overflow

@pytest.mark.parametrize("width", sorted(HEIGHT, reverse=True))
def test_no_overflow(page, server_url, width):
    sweep(page, server_url, width, HEIGHT[width])


def test_no_overflow_report_at_its_narrowest(page, server_url):
    """Report from 1100 px: sidebar and panel leave the thread ~430 px (the gate cards stack)."""
    sweep(page, server_url, REPORT_MIN, 800, views=("report",))


def test_no_overflow_phone_at_reading_size_20(page, server_url):
    sweep(page, server_url, 390, HEIGHT[390], size=20)


def sweep(page, server_url, width, height, views=VIEWS, size=None):
    """Every view, empty, at a gate, in an answer and in a chat reply: nothing may stick out."""
    page.set_viewport_size({"width": width, "height": height})
    problems = []
    where = f"{width}px" + (f" size {size}" if size else "")

    for view in views:                                                  # empty
        goto_app(page, server_url, view=view, size=size)
        ready(page)
        problems += overflow(page, f"{where} {view} empty")

    send(page, SUBJECT, "check")                                        # a staged check, at its gate
    open_gate(page)
    for view in views:
        show(page, view)
        open_gate(page)
        problems += overflow(page, f"{where} {view} gate", one_line=width == 390)

    wrap_up(page)                                                       # ... and in its answer
    for view in views:
        show(page, view)
        expect(page.locator(".v-card")).to_be_visible()
        problems += overflow(page, f"{where} {view} answer", one_line=width == 390)

    page.goto(f"{server_url}/app", wait_until="domcontentloaded")      # a skill chat: ripeness not reported
    ready(page)
    send(page, "Acme Corp", "skill:corpcheck")
    expect(page.locator(".v-card")).to_be_visible()
    for view in views:
        show(page, view)
        expect(page.locator(".v-card")).to_be_visible()
        if page.evaluate("document.documentElement.dataset.layout") == "report":     # the panel replaces the pinned row
            expect(page.locator("#report-body .ind[data-kind=ripeness]")).to_contain_text("Not reported")
        else:
            expect(page.locator("#pin .ipill[data-kind=ripeness]")).to_contain_text("Not reported")
        problems += overflow(page, f"{where} {view} chat reply", one_line=width == 390)

    assert not problems, "\n".join(problems)


def test_long_url_no_overflow(page, server_url):
    problems = []
    goto_app(page, server_url)
    ready(page)
    send(page, LONG_URL, "check")
    expect(page.locator("#thread-col .msg.user")).to_contain_text("https://example.com/xxx")
    problems += overflow(page, "long URL: sent")
    open_gate(page)
    problems += overflow(page, "long URL: gate", one_line=True)
    wrap_up(page)
    problems += overflow(page, "long URL: answer", one_line=True)

    page.get_by_role("button", name="Open menu").click()                # the history line is long, too
    drawer = page.locator("#sidebar")
    expect(drawer).to_be_visible()
    stuck = drawer.evaluate("""el => {
      const edge = el.getBoundingClientRect().right;
      return [...el.querySelectorAll('*')].filter(e => e.getBoundingClientRect().width > 0 &&
        e.getBoundingClientRect().right > edge + 1).map(e => `${e.tagName.toLowerCase()}.${e.className}`);
    }""")
    if stuck:
        problems.append(f"long URL: the drawer has {stuck} past its edge")
    page.keyboard.press("Escape")

    page.goto(f"{server_url}/app", wait_until="domcontentloaded")      # and as a chat message
    ready(page)
    send(page, LONG_URL, "skill:corpcheck")
    expect(page.locator(".v-card")).to_be_visible()
    problems += overflow(page, "long URL: chat reply", one_line=True)

    assert not problems, "\n".join(problems)


# ---------------------------------------------------------------- the pinned row's two forms

def test_pinned_row_is_compact_beside_the_sidebar(page, server_url):
    """Classic below 1100 px leaves the row ~500 px, so it takes the phone's compact form there."""
    page.set_viewport_size({"width": 768, "height": 1024})
    goto_app(page, server_url, view="focus")
    ready(page)
    send(page, "Acme Corp", "skill:corpcheck")
    expect(page.locator(".v-card")).to_be_visible()
    confidence = page.locator("#pin .ipill[data-kind=confidence]")
    expect(confidence).to_contain_text("How sure:")                  # Focus: the whole width is the row's

    page.locator("header").get_by_role("radio", name="Classic").click()
    expect(confidence).to_contain_text("Sure")
    expect(confidence).not_to_contain_text("How sure:")
    expect(page.locator("#pin .ipill[data-kind=ripeness] .sr")).to_have_text("Not reported")

    page.set_viewport_size({"width": 1280, "height": 800})             # room again: the full pills come back
    expect(confidence).to_contain_text("How sure:")
    expect(page.locator("#pin .ipill[data-kind=ripeness]")).to_contain_text("Not reported")
    expect(page.locator("#pin .ipill[data-kind=ripeness] .sr")).to_have_count(0)


# ---------------------------------------------------------------- names and targets in a conversation

# NAMES_AND_TARGETS covers buttons; this covers the rest of what a finger or a pointer has to hit.
TARGETS = """() => [...document.querySelectorAll('a[href], summary, select, textarea, input:not([type=hidden]), [role=radio]')]
  .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; })
  .filter(el => { const r = el.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
  .map(el => `${el.tagName.toLowerCase()}.${el.className} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`)"""

@pytest.mark.parametrize("width", (390, 1280))
def test_names_and_targets_mid_conversation(page, server_url, width):
    page.set_viewport_size({"width": width, "height": HEIGHT[width]})
    goto_app(page, server_url)
    ready(page)

    def check(where):
        res = page.evaluate(NAMES_AND_TARGETS)
        assert res["unnamed"] == [], f"{where}: controls without a name: {res['unnamed']}"
        assert res["small"] == [], f"{where}: buttons under 44x44: {res['small']}"
        others = page.evaluate(TARGETS)
        assert others == [], f"{where}: links, fields or selects under 44x44: {others}"

    check(f"{width}px empty")
    send(page, SUBJECT, "check")
    open_gate(page)
    check(f"{width}px gate")
    wrap_up(page)
    check(f"{width}px answer")

    page.goto(f"{server_url}/app", wait_until="domcontentloaded")
    ready(page)
    send(page, "Acme Corp", "skill:corpcheck")
    expect(page.locator(".v-card")).to_be_visible()
    check(f"{width}px chat reply")


# ---------------------------------------------------------------- reduced motion

@pytest.mark.parametrize("motion, expected", (("reduce", "none"), ("no-preference", "spin")))
def test_reduced_motion(browser, server_url, motion, expected):
    with fresh_page(browser, reduced_motion=motion) as page:
        goto_app(page, server_url)
        ready(page)
        send(page, SUBJECT, "check")
        spinner = page.locator(".tracker .spin").first
        expect(spinner).to_be_attached()
        assert spinner.evaluate("el => getComputedStyle(el).animationName") == expected

        # the report panel's placeholder lines use .shimmer: the same media query must stop them
        probe = page.evaluate("""() => {
          document.body.insertAdjacentHTML('beforeend', '<i class="shimmer" id="probe"></i>');
          return getComputedStyle(document.getElementById('probe')).animationName;
        }""")
        assert probe == ("none" if motion == "reduce" else "sh")


# ---------------------------------------------------------------- the site points at /app

def test_nav_points_to_app(page, server_url):
    page.goto(f"{server_url}/home", wait_until="domcontentloaded")
    nav = page.locator("#sitenav nav")
    check = nav.get_by_role("link", name="Check", exact=True)
    expect(check).to_have_attribute("href", "/app")
    expect(nav.get_by_role("link", name="Chat", exact=True)).to_have_count(0)
    expect(nav.locator("a[href='/check'], a[href='/chat']")).to_have_count(0)
    expect(nav.get_by_role("link", name="Learn", exact=True)).to_be_visible()


# WCAG contrast of each matched element's text colour against the background it is painted on
# (every ancestor's background composited, so a translucent header counts its page behind it).
LINK_CONTRAST = """sel => {
  const parse = c => {
    let m = c.match(/^rgba?\\(([^)]+)\\)/);
    if (m) { const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);
             return [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1]; }
    m = c.match(/^color\\(srgb ([^)]+)\\)/);
    if (m) { const p = m[1].split(/[ \\/]+/).filter(Boolean).map(Number);
             return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    throw new Error('unparsed colour ' + c);
  };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = c => c.slice(0, 3).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  return [...document.querySelectorAll(sel)].filter(el => el.getClientRects().length).map(el => {
    const chain = [];
    for (let n = el; n; n = n.parentElement) chain.unshift(parse(getComputedStyle(n).backgroundColor));
    const bg = chain.reduce((under, top) => over(top, under), [1, 1, 1, 1]);
    const fg = over(parse(getComputedStyle(el).color), bg);
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return [el.textContent.trim().slice(0, 30), Math.round((a + 0.05) / (b + 0.05) * 100) / 100];
  });
}"""


@pytest.mark.parametrize("path", ("/home", "/learn"))
def test_links_read_in_dark_mode(browser, server_url, path):
    """R33: accent_ink is the site-wide link colour; dark mode once set it to #121212 (1.1:1)."""
    with fresh_page(browser, color_scheme="dark") as page:
        page.set_viewport_size({"width": 1280, "height": 800})
        page.goto(f"{server_url}{path}", wait_until="domcontentloaded")
        expect(page.locator("#sitenav nav a").first).to_be_visible()
        assert page.evaluate("document.documentElement.dataset.mode") == "dark"
        nav = page.evaluate(LINK_CONTRAST, "#sitenav nav a")
        assert nav, "no nav links found"
        if path == "/learn":
            assert page.evaluate(LINK_CONTRAST, "#sitenav nav a.active"), "no active nav link on /learn"
        body = page.evaluate(LINK_CONTRAST, "main a, details summary")
        low = [(t, r) for t, r in nav + body if r < 4.5]
        assert not low, f"{path}: links under 4.5:1 in dark mode: {low}"


def test_landing_and_quick_links_point_to_app(page, server_url):
    page.goto(f"{server_url}/home", wait_until="domcontentloaded")
    for name in ("Start a check", "Chat with a research skill", "Open Check →", "Open Chat →"):
        expect(page.get_by_role("link", name=name)).to_have_attribute("href", "/app")
    assert page.locator("a[href='/check'], a[href='/chat']").count() == 0

    page.goto(f"{server_url}/quick", wait_until="domcontentloaded")
    expect(page.get_by_role("link", name="Chat", exact=True)).to_have_attribute("href", "/app")


def test_nav_check_is_active_on_the_app_pages(page, server_url):
    for path in ("/check/classic", "/chat/classic"):
        page.goto(f"{server_url}{path}", wait_until="domcontentloaded")
        expect(page.locator("#sitenav nav a.active")).to_have_text("Check")
    page.goto(f"{server_url}/apps", wait_until="domcontentloaded")      # "/apps" only starts with "/app"
    expect(page.locator("#sitenav nav a.active")).to_have_count(0)


# ---------------------------------------------------------------- reading sizes

def test_reading_sizes(page, server_url):
    goto_app(page, server_url)
    ready(page)
    fs = "getComputedStyle(document.documentElement).getPropertyValue('--fs')"
    stored = "localStorage.getItem('ss.size')"
    assert page.evaluate(fs) == "18px"
    assert page.evaluate(stored) is None

    page.get_by_role("button", name="Open menu").click()
    page.get_by_role("button", name="Settings & reading size").click()
    settings = page.get_by_role("dialog", name="Settings")
    for px in (20, 16, 20):
        settings.get_by_role("radio", name=f"{px} px").click()
        assert page.evaluate(fs) == f"{px}px"
        assert page.evaluate("getComputedStyle(document.body).fontSize") == f"{px}px"
    assert page.evaluate(stored) == "20"

    page.reload(wait_until="domcontentloaded")
    ready(page)
    assert page.evaluate(fs) == "20px"
    assert page.evaluate(stored) == "20"
