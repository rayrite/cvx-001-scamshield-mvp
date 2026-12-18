"""Playwright e2e harness: a real demo-mode server plus a Chromium page.

``server_url`` (session) starts ``uvicorn main:app`` in a subprocess that has
``SCAMSHIELD_FORCE_DEMO=1`` and a data directory of its own, so no test ever
reaches z.ai and nothing touches ``app/data``. ``page`` (function) is a fresh
390x844 browser context that fails the test on any uncaught page error.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

APP_DIR = Path(__file__).resolve().parents[2]
HEALTH_TIMEOUT = 20      # seconds to wait for /api/health before giving up
EXIT_TIMEOUT = 5         # seconds to let uvicorn exit after terminate() before kill()


def _free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _read_log(log_path):
    try:
        return log_path.read_text(encoding="utf-8", errors="replace").strip() or "(empty)"
    except OSError as exc:
        return f"(could not read {log_path}: {exc})"


def _wait_for_health(base_url, proc, log_path):
    """Poll ``GET /api/health`` until it answers 200; fail with the server log otherwise."""
    deadline = time.monotonic() + HEALTH_TIMEOUT
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            pytest.fail(f"uvicorn exited with code {proc.returncode} before it was healthy.\n"
                        f"server output:\n{_read_log(log_path)}")
        try:
            with urllib.request.urlopen(f"{base_url}/api/health", timeout=1) as resp:
                if resp.status == 200:
                    return json.loads(resp.read())
        except (urllib.error.URLError, OSError, ValueError):
            pass
        time.sleep(0.1)
    pytest.fail(f"{base_url}/api/health did not return 200 within {HEALTH_TIMEOUT}s.\n"
                f"server output:\n{_read_log(log_path)}")


def _stop(proc):
    """Terminate the server; kill it if it does not exit in time.

    On Windows the venv's python.exe is a launcher whose child runs uvicorn; the
    child dies with the launcher (checked: no process or listener is left over).
    """
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(EXIT_TIMEOUT)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


@pytest.fixture(scope="session")
def server_url():
    work_dir = Path(tempfile.mkdtemp(prefix="scamshield-e2e-"))
    data_dir = work_dir / "data"
    data_dir.mkdir()
    log_path = work_dir / "server.log"        # a file, not a pipe: uvicorn logs every request
    env = {**os.environ, "SCAMSHIELD_FORCE_DEMO": "1", "DATA_DIR": str(data_dir)}
    port = _free_port()
    base_url = f"http://127.0.0.1:{port}"
    try:
        with open(log_path, "wb") as log:
            proc = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(port)],
                cwd=APP_DIR, env=env, stdout=log, stderr=subprocess.STDOUT,
            )
            try:
                health = _wait_for_health(base_url, proc, log_path)
                # the two guarantees every e2e test leans on: no z.ai calls, no writes to app/data
                assert health["demo_mode"] is True, f"e2e server is not in demo mode: {health}"
                assert os.path.samefile(health["data_dir"], data_dir), f"e2e server uses {health['data_dir']}"
                yield base_url
            finally:
                _stop(proc)
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


@pytest.fixture(scope="session")
def browser():
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        chromium = pw.chromium.launch()
        yield chromium
        chromium.close()


@pytest.fixture
def page(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    pg = context.new_page()
    page_errors = []
    pg.on("pageerror", lambda exc: page_errors.append(str(exc)))
    try:
        yield pg
    finally:
        context.close()
    assert not page_errors, "uncaught page errors:\n" + "\n".join(page_errors)
