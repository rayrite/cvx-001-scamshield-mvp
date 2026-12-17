"""Indicators on the API payloads: staged-check jobs and chat replies (spec §5.1)."""
from conftest import wait


def test_job_gate_has_indicators(client):
    jid = client.post("/api/jobs", json={"text": "is dealznike-outlet.shop legit?", "worry": "legitimacy"}).json()["id"]
    j = wait(client, jid, {"awaiting_gate"})
    assert j["indicators"]["verdict"]["band"] == "red"
    assert j["indicators"]["recommend"] == "wrap"            # demo smoke = snap
    assert j["gate_indicators"] == j["indicators"]


def test_job_final_keeps_gate_indicators(client):
    jid = client.post("/api/jobs", json={"text": "x shop", "worry": "legitimacy"}).json()["id"]
    wait(client, jid, {"awaiting_gate"})
    client.post(f"/api/jobs/{jid}/gate", json={"decision": "stop"})
    j = wait(client, jid, {"done"})
    assert j["indicators"]["final"] is True and j["gate_indicators"]["final"] is False


def test_chat_reply_has_indicators(client):
    r = client.post("/api/chat", json={"mode": "quick:scamshield", "text": "is this real?"}).json()
    assert r["indicators"]["ripeness"]["level"] == "low"
    conv = client.get(f"/api/conversations/{r['conversation_id']}").json()
    assert conv["messages"][-1]["indicators"]["confidence"]["level"] == "high"


def test_job_gate_has_gate_sections(client):
    jid = client.post("/api/jobs", json={"text": "is dealznike-outlet.shop legit?", "worry": "legitimacy"}).json()["id"]
    j = wait(client, jid, {"awaiting_gate"})
    assert isinstance(j["gate_sections"], dict)
    assert {"against", "for", "todo", "sources", "rest"} <= set(j["gate_sections"])
    client.post(f"/api/jobs/{jid}/gate", json={"decision": "stop"})
    assert wait(client, jid, {"done"})["gate_sections"] is None
