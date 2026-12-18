"""The /app shell: views and the switcher, drawer, settings, empty state, composer."""
import re

from playwright.sync_api import expect

from e2e.helpers import goto_app

DESKTOP = {"width": 1280, "height": 800}


def ready(page):
    """Wait until main.js finished booting (async boot errors then fail the test)."""
    page.wait_for_function("document.documentElement.dataset.ready === '1'")


def open_app(page, server_url, **seed):
    goto_app(page, server_url, **seed)
    ready(page)


def stored_prefs(page):
    return page.evaluate("['ss.view','ss.size','ss.theme'].map(k => localStorage.getItem(k))")


def test_focus_is_default(page, server_url):
    open_app(page, server_url)
    expect(page.locator("html")).to_have_attribute("data-view", "focus")
    expect(page.locator("nav#sidebar")).to_be_hidden()

    page.set_viewport_size(DESKTOP)
    expect(page.locator("nav#sidebar")).to_be_hidden()
    focus = page.locator("header").get_by_role("radio", name="Focus")
    expect(focus).to_have_attribute("aria-checked", "true")
    assert stored_prefs(page) == [None, None, None]     # R7: a bare load writes nothing


def test_view_persists(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url)
    header = page.locator("header")

    header.get_by_role("radio", name="Classic").click()
    expect(page.locator("nav#sidebar")).to_be_visible()
    expect(page.locator("aside#report")).to_be_hidden()
    assert stored_prefs(page)[0] == "classic"

    page.reload(wait_until="domcontentloaded")
    ready(page)
    expect(page.locator("html")).to_have_attribute("data-view", "classic")
    expect(header.get_by_role("radio", name="Classic")).to_have_attribute("aria-checked", "true")
    expect(page.locator("nav#sidebar")).to_be_visible()

    header.get_by_role("radio", name="Report").click()
    expect(page.locator("aside#report")).to_be_visible()
    expect(page.locator("nav#sidebar")).to_be_visible()


def test_switcher_arrow_keys(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url)
    header = page.locator("header")
    focus = header.get_by_role("radio", name="Focus")
    classic = header.get_by_role("radio", name="Classic")
    expect(focus).to_have_attribute("tabindex", "0")
    expect(classic).to_have_attribute("tabindex", "-1")

    focus.focus()
    page.keyboard.press("ArrowRight")
    expect(classic).to_have_attribute("aria-checked", "true")
    expect(classic).to_be_focused()
    expect(page.locator("html")).to_have_attribute("data-view", "classic")
    page.keyboard.press("ArrowLeft")
    expect(focus).to_be_focused()
    expect(page.locator("html")).to_have_attribute("data-view", "focus")


def test_phone_offers_two_views(page, server_url):
    open_app(page, server_url, view="report")
    expect(page.locator("html")).to_have_attribute("data-layout", "classic")
    expect(page.locator("aside#report")).to_be_hidden()

    menu = page.get_by_role("button", name="Open menu")
    menu.click()
    drawer = page.locator("nav#sidebar")
    expect(drawer).to_be_visible()
    radios = drawer.get_by_role("radio")
    expect(radios).to_have_count(2)
    expect(radios).to_have_text(["Focus", "Classic"])
    expect(drawer.get_by_role("radio", name="Classic")).to_have_attribute("aria-checked", "true")
    assert stored_prefs(page)[0] == "report"              # rendering as Classic does not rewrite it

    page.keyboard.press("Escape")
    expect(drawer).to_be_hidden()
    expect(menu).to_be_focused()


def test_empty_state(page, server_url):
    open_app(page, server_url)
    box = page.get_by_label("What would you like to check?")
    expect(box).to_be_visible()
    assert box.evaluate("el => el.tagName") == "TEXTAREA"
    expect(page.get_by_role("heading", name="What would you like to check today?")).to_be_visible()

    cards = page.locator(".sug")
    expect(cards).to_have_count(4)
    cards.filter(has_text="Has this product been recalled?").click()
    expect(box).to_have_value("Has this been recalled? ")
    expect(box).to_be_focused()
    expect(page.locator("#composer-mode option:checked")).to_have_text("Product recall")
    expect(page.locator("#composer-worry")).to_be_hidden()          # Worry is for the staged check only

    cards.filter(has_text="Is this online store legit?").click()
    expect(box).to_have_value("Is this store legit? ")
    expect(page.locator("#composer-mode option:checked")).to_have_text("Store, ad or message")
    expect(page.locator("#composer-worry option:checked")).to_have_text("Is it legit?")


def test_classic_headline(page, server_url):
    page.set_viewport_size(DESKTOP)
    open_app(page, server_url, view="classic")
    expect(page.get_by_role("heading", name="Not sure about something? Let's check it together.")).to_be_visible()


def test_composer_keys_and_send(page, server_url):
    open_app(page, server_url)
    box = page.get_by_label("What would you like to check?")
    box.click()
    page.keyboard.type("hello")
    page.keyboard.press("Shift+Enter")
    page.keyboard.type("world")
    expect(box).to_have_value("hello\nworld")
    one_row = box.evaluate("el => el.getBoundingClientRect().height")

    page.keyboard.press("Enter")
    thread = page.locator("#thread[role=log]")
    expect(thread).to_have_attribute("aria-live", "polite")
    expect(thread.locator(".msg.user")).to_have_text("hello\nworld")
    expect(thread.locator(".tracker [role=status]")).to_contain_text("Right now:")   # a staged check started
    expect(page).to_have_url(re.compile(r"/app\?c=check(:|%3A)j_[0-9a-f]+$"))
    expect(page.locator("#empty")).to_be_hidden()
    box = page.get_by_label("Your message")
    expect(box).to_have_value("")
    expect(box).to_be_focused()

    box.fill("\n".join(str(i) for i in range(20)))
    tall = box.evaluate("el => el.getBoundingClientRect().height")
    line = box.evaluate("el => parseFloat(getComputedStyle(el).lineHeight)")
    assert tall > one_row
    assert tall <= 8 * line + 16                          # grows to 8 rows, then scrolls


def test_demo_badge(page, server_url):
    open_app(page, server_url)
    badge = page.locator("header").get_by_text("Demo mode")
    expect(badge).to_be_visible()
    expect(badge).to_have_attribute("title", "No live research — canned demo answers")


def test_theme_override(page, server_url):
    open_app(page, server_url)
    html = page.locator("html")
    expect(html).to_have_attribute("data-mode", "dark")

    page.get_by_role("button", name="Open menu").click()
    page.get_by_role("button", name="Settings & reading size").click()
    settings = page.get_by_role("dialog", name="Settings")
    expect(settings).to_be_visible()
    settings.get_by_role("radio", name="Light").click()
    expect(html).to_have_attribute("data-mode", "light")
    settings.get_by_role("radio", name="20 px").click()
    assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--fs')") == "20px"

    page.reload(wait_until="domcontentloaded")
    ready(page)
    expect(html).to_have_attribute("data-mode", "light")
    assert stored_prefs(page) == [None, "20", "light"]


NAMES_AND_TARGETS = """() => {
  const visible = el => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden';
  };
  const name = el => {
    const by = el.getAttribute('aria-labelledby');
    const labelled = by ? by.split(/\\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ') : '';
    const labels = el.labels ? [...el.labels].map(l => l.textContent).join(' ') : '';
    return (el.ariaLabel || labelled || labels || (el.tagName === 'SELECT' ? '' : el.textContent) || el.title || '').trim();
  };
  const els = [...document.querySelectorAll('button, input, select, textarea')].filter(visible);
  return {
    count: els.length,
    unnamed: els.filter(el => !name(el)).map(el => el.outerHTML.slice(0, 120)),
    small: els.filter(el => el.tagName === 'BUTTON').filter(el => {
      const r = el.getBoundingClientRect();
      return r.width < 44 || r.height < 44;
    }).map(el => `${name(el)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
  };
}"""


def test_accessible_names_and_targets(page, server_url):
    def check(where):
        res = page.evaluate(NAMES_AND_TARGETS)
        assert res["count"] > 0, where
        assert res["unnamed"] == [], f"{where}: controls without a name: {res['unnamed']}"
        assert res["small"] == [], f"{where}: buttons under 44x44: {res['small']}"

    open_app(page, server_url)
    check("phone, empty")
    page.get_by_role("button", name="Open menu").click()
    check("phone, drawer")
    page.get_by_role("button", name="Settings & reading size").click()
    check("phone, settings")
    page.keyboard.press("Escape")

    page.set_viewport_size(DESKTOP)
    for view in ("Focus", "Classic", "Report"):
        page.locator("header").get_by_role("radio", name=view).click()
        check(f"desktop, {view}")


def test_layout_ready_at_first_paint(page, server_url):
    """The view and the empty state are applied before DOMContentLoaded, not after boot's fetches."""
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => {"
        "  const d = document.documentElement.dataset;"
        "  window.__atDCL = {layout: d.layout ?? null, view: d.view ?? null, empty: 'empty' in d,"
        "                    heroComposer: !!document.querySelector('#hero-slot #composer'), ready: d.ready ?? null};"
        "});"
    )
    for size in ({"width": 390, "height": 844}, DESKTOP):
        page.set_viewport_size(size)
        open_app(page, server_url)
        assert page.evaluate("window.__atDCL") == {
            "layout": "focus", "view": "focus", "empty": True, "heroComposer": True, "ready": None,
        }


def test_textarea_focus_ring(page, server_url):
    open_app(page, server_url)
    page.keyboard.press("Tab")                      # skip link
    page.keyboard.press("Enter")                    # jumps to the message box
    box = page.locator("#composer-input")
    expect(box).to_be_focused()
    rings = box.evaluate("""el => [el, el.closest('.composer')].map(e => {
        const s = getComputedStyle(e);
        return s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth);
    })""")
    assert max(rings) >= 3, rings


def test_mode_in_the_url_preselects_the_picker(page, server_url):
    """/chat?mode=skill:corpcheck redirects to /app?mode=skill:corpcheck: the picker follows it."""
    page.goto(f"{server_url}/chat?mode=skill:corpcheck", wait_until="domcontentloaded")
    ready(page)
    assert "/app?mode=skill:corpcheck" in page.url
    expect(page.locator("#composer-mode")).to_have_value("skill:corpcheck")
    expect(page.locator("#composer-worry-chip")).to_be_hidden()
    page.goto(f"{server_url}/check?mode=skill:recall-check", wait_until="domcontentloaded")
    ready(page)
    expect(page.locator("#composer-mode")).to_have_value("skill:recall-check")
    page.goto(f"{server_url}/app?mode=nonsense", wait_until="domcontentloaded")
    ready(page)
    expect(page.locator("#composer-mode")).to_have_value("check")
