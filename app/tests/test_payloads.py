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


def test_conversation_messages_carry_sections(client):
    """R5: a reopened chat renders the same sections as the live reply, computed on read."""
    import json

    import chatstore

    conv = chatstore.new_conversation("skill:corpcheck")
    chatstore.add_message(conv, "user", "## Red flags is not a heading in a user message")
    chatstore.add_message(
        conv, "assistant",
        "Intro line.\n\n## Red flags\n- Fake reviews [1]\n\n## Sources\n1. [BBB](https://www.bbb.org/x)\n")
    body = client.get(f"/api/conversations/{conv['id']}").json()

    user, reply = body["messages"]
    assert "sections" not in user
    assert reply["sections"]["against"] == ["Fake reviews [1]"]
    assert reply["sections"]["sources"] == [{"n": 1, "title": "BBB", "url": "https://www.bbb.org/x"}]
    assert reply["sections"]["rest"] == "Intro line."
    assert reply["content"].startswith("Intro line.")           # the stored text is untouched

    stored = json.loads((chatstore.CHATS_DIR / f"{conv['id']}.json").read_text(encoding="utf-8"))
    assert all("sections" not in m for m in stored["messages"])  # computed on read, never written


def test_conversation_sections_match_the_live_reply(client):
    r = client.post("/api/chat", json={"mode": "skill:corpcheck", "text": "Acme Corp"}).json()
    body = client.get(f"/api/conversations/{r['conversation_id']}").json()
    assert body["messages"][-1]["sections"] == r["sections"]
    assert body["messages"][-1]["indicators"] == r["indicators"]


def _job(history):
    return {"id": "j_1", "status": "done", "input": {"text": "x"}, "verdict_history": history,
            "stage_log": [], "report": ""}


def test_gate_indicators_follow_the_server_final_flag_not_the_model_label():
    """The final entry's label is model-written (meta.label); `indicators.final` is the server's."""
    import jobs
    gate = {"label": "Triage", "indicators": {"final": False, "verdict": {"band": "orange"}}}
    final = {"label": "Consolidated verdict", "indicators": {"final": True, "verdict": {"band": "red"}}}
    view = jobs.public_view(_job([gate, final]))
    assert view["gate_indicators"] == gate["indicators"]
    # a gate entry the model happened to label "final" still counts as a gate
    odd = {"label": "final", "indicators": {"final": False, "verdict": {"band": "yellow"}}}
    assert jobs.public_view(_job([odd, final]))["gate_indicators"] == odd["indicators"]
    # entries from before indicators existed fall back to the label
    old = [{"label": "Smoke"}, {"label": "final"}]
    assert jobs.public_view(_job(old))["gate_indicators"] is None


def test_is_final_entry():
    import jobs
    assert jobs.is_final_entry({"label": "whatever", "indicators": {"final": True}})
    assert not jobs.is_final_entry({"label": "final", "indicators": {"final": False}})
    assert jobs.is_final_entry({"label": "final"}) and not jobs.is_final_entry({"label": "Triage"})
