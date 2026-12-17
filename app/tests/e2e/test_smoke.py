"""Smoke tests for the e2e harness itself."""
from e2e.helpers import goto_app


def test_app_loads(page, server_url):
    goto_app(page, server_url)
    assert "ScamShield" in page.title()


def test_goto_app_seeds_storage_once(page, server_url):
    def stored():
        return page.evaluate("[localStorage.getItem('ss.view'), localStorage.getItem('ss.size')]")

    goto_app(page, server_url)
    assert stored() == [None, None]          # a bare call leaves storage fresh

    goto_app(page, server_url, view="classic", size=20)
    assert stored() == ["classic", "20"]

    page.evaluate("localStorage.setItem('ss.view', 'focus')")   # what the app does when the user switches
    page.reload(wait_until="domcontentloaded")
    assert stored() == ["focus", "20"]       # the seed did not run again
