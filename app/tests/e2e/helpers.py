"""Helpers the e2e tests import: ``from e2e.helpers import goto_app``.

Kept out of ``conftest.py`` on purpose: test modules import fixtures' support code
by name, and ``conftest`` is the name the root ``tests/conftest.py`` already owns
(it exposes ``wait``).
"""
import json
import uuid


def goto_app(page, server_url, view=None, size=None):
    """Open ``/app`` with ``ss.view`` / ``ss.size`` already in localStorage.

    ``view`` is ``focus|classic|report`` and ``size`` is ``16|18|20``; ``None``
    leaves that key untouched, so a bare call starts from fresh storage.

    The seed goes in through ``page.add_init_script`` so it is in place before
    any page script runs. It applies once per call: a per-call token in
    sessionStorage (which survives a reload of the tab) stops it from running
    again, so a test can change a preference, reload, and see the app's own
    value persist. Calling ``goto_app`` again on the same page seeds afresh.

    Waits for ``DOMContentLoaded`` rather than ``load``, so a CDN script that
    is slow or unreachable cannot stall the navigation. Module scripts have
    run by then.
    """
    seeds = {}
    if view is not None:
        seeds["ss.view"] = str(view)
    if size is not None:
        seeds["ss.size"] = str(size)
    if seeds:
        page.add_init_script(
            "(() => {"
            f"const token = 'ss.e2e-seed.{uuid.uuid4().hex}';"
            "if (sessionStorage.getItem(token)) return;"
            "sessionStorage.setItem(token, '1');"
            f"for (const [k, v] of Object.entries({json.dumps(seeds)})) localStorage.setItem(k, v);"
            "})();"
        )
    page.goto(f"{server_url}/app", wait_until="domcontentloaded")
