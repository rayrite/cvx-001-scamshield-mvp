"""Test harness for the ScamShield app.

Everything below runs at conftest import time, before pytest imports any test
module and before any test imports an app module: ``main`` calls ``load_dotenv``
and ``jobs`` reads ``DATA_DIR`` at import, so the environment has to be settled
first. ``load_dotenv`` never overrides a variable that is already set, so an
``app/.env`` holding a real ZAI_API_KEY cannot undo either setting.

The data directory comes from ``tempfile`` rather than the ``tmp_path_factory``
fixture because fixtures do not exist yet at this point, and a test module that
imports ``jobs`` while being collected would otherwise write into ``app/data``.
"""
import os
import shutil
import sys
import tempfile
from pathlib import Path

import pytest

APP_DIR = Path(__file__).resolve().parents[1]
_DATA_DIR = tempfile.mkdtemp(prefix="scamshield-test-data-")

os.environ["SCAMSHIELD_FORCE_DEMO"] = "1"   # orchestrator.DEMO stays True even with a key present
os.environ["DATA_DIR"] = _DATA_DIR

if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))


def pytest_unconfigure(config):
    shutil.rmtree(_DATA_DIR, ignore_errors=True)


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    import main  # imported lazily so the forced environment above is already in place

    with TestClient(main.app) as c:
        yield c


def wait(client, jid, statuses, timeout=15):
    """Poll ``GET /api/jobs/{jid}`` every 0.2 s until its status is in ``statuses``.

    Returns the job payload. Fails the test (rather than hanging) on timeout or
    when the job lands in ``error``.
    """
    import time

    deadline = time.monotonic() + timeout
    job = None
    while time.monotonic() < deadline:
        job = client.get(f"/api/jobs/{jid}").json()
        if job["status"] in statuses:
            return job
        assert job["status"] != "error", f"job {jid} errored: {job.get('error')}"
        time.sleep(0.2)
    pytest.fail(f"job {jid} did not reach {sorted(statuses)} within {timeout}s "
                f"(last status: {job and job['status']})")
