"""Routes added for the chat-first UI: /api/history, /app, legacy redirects, dark UDL tokens."""
import features


def test_history_merges(client):
    client.post("/api/chat", json={"mode": "skill:corpcheck", "text": "Acme Corp"})
    client.post("/api/jobs", json={"text": "shop.example", "worry": "legitimacy"})
    items = client.get("/api/history").json()["items"]
    assert {i["kind"] for i in items} == {"check", "chat"}
    assert items == sorted(items, key=lambda i: i["created"], reverse=True)


def test_history_item_shape(client):
    cid = client.post("/api/chat", json={"mode": "quick:scamshield", "text": "is this real?"}).json()["conversation_id"]
    jid = client.post("/api/jobs", json={"text": "shop-shape.example", "worry": "legitimacy"}).json()["id"]
    by_id = {i["id"]: i for i in client.get("/api/history").json()["items"]}

    chat = by_id[cid]
    assert set(chat) == {"kind", "id", "title", "created", "status", "indicators"}
    assert chat["kind"] == "chat" and chat["status"] == "done"
    assert chat["title"] == "is this real?"
    assert chat["indicators"]["ripeness"]["level"] == "low"      # last assistant message's indicators

    check = by_id[jid]
    assert set(check) == {"kind", "id", "title", "created", "status", "indicators"}
    assert check["kind"] == "check" and check["title"] == "shop-shape.example"
    assert check["status"] in {"queued", "running", "awaiting_gate", "done", "error", "stopped"}


def test_history_check_indicators_follow_the_last_verdict(client):
    from conftest import wait

    jid = client.post("/api/jobs", json={"text": "indicator-shop.example", "worry": "legitimacy"}).json()["id"]
    wait(client, jid, {"awaiting_gate"})
    item = next(i for i in client.get("/api/history").json()["items"] if i["id"] == jid)
    assert item["status"] == "awaiting_gate"
    assert item["indicators"]["verdict"]["band"] == "red"


def test_history_indicators_none_when_nothing_known_yet(client):
    import chatstore

    conv = chatstore.new_conversation("quick:scamshield")
    chatstore.add_message(conv, "user", "hello with no reply yet")
    item = next(i for i in client.get("/api/history").json()["items"] if i["id"] == conv["id"])
    assert item["indicators"] is None and item["status"] == "done"


def test_history_limit(client):
    for n in range(3):
        client.post("/api/chat", json={"mode": "quick:scamshield", "text": f"limit probe {n}"})
    assert len(client.get("/api/history?limit=2").json()["items"]) == 2
    assert client.get("/api/history?limit=0").status_code == 422


def test_app_and_redirects(client):
    assert client.get("/app").status_code == 200
    r = client.get("/chat?mode=skill:corpcheck", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/app?mode=skill:corpcheck"
    assert client.get("/check/classic").status_code == 200


def test_app_page_is_the_shell(client):
    r = client.get("/app")
    assert r.headers["content-type"].startswith("text/html")
    assert "<title>ScamShield</title>" in r.text and 'id="app"' in r.text


def test_legacy_pages_redirect_to_app(client):
    r = client.get("/check", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/app"
    r = client.get("/chat", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/app"
    r = client.get("/check?worry=counterfeit&x=1", follow_redirects=False)
    assert r.headers["location"] == "/app?worry=counterfeit&x=1"


def test_classic_pages_serve_the_old_html(client):
    assert "Start check" in client.get("/check/classic").text
    assert "Skill chat" in client.get("/chat/classic").text


def test_app_503_when_neither_surface_is_effective(client, monkeypatch):
    real = features.effective
    monkeypatch.setattr(features, "effective", lambda: {**real(), "check": False, "chat": False})
    assert client.get("/app").status_code == 503
    assert client.get("/check/classic").status_code == 503
    assert client.get("/chat/classic").status_code == 503
    monkeypatch.setattr(features, "effective", lambda: {**real(), "check": False, "chat": True})
    assert client.get("/app").status_code == 200            # either flag is enough
    assert client.get("/check/classic").status_code == 503  # the classic pages keep their own flag
    assert client.get("/chat/classic").status_code == 200


def test_udl_dark_tokens(client):
    css = client.get("/udl.css").text
    assert "#a3abff" in css and "#1f1f1e" in css


def test_udl_mode_dark_and_light_palette_unchanged(client):
    assert 'dataset.mode="dark"' in client.get("/udl.js").text
    cfg = client.get("/api/udl").json()
    assert cfg["mode"] == "dark"
    assert cfg["colors"]["dark"] == {
        "bg": "#1f1f1e", "card": "#262625", "ink": "#ececea", "muted": "#aaaaa4", "line": "#3b3b38",
        "accent": "#a3abff", "accent_ink": "#a3abff", "accent_soft": "#262a45",
        "good": "#86d79e", "good_soft": "#1b3424", "warn": "#f5c260", "warn_soft": "#3a3018",
        "bad": "#ff8f85", "bad_soft": "#3b201e",
    }
    assert cfg["colors"]["light"]["bg"] == "#f4f6f9" and cfg["colors"]["light"]["accent"] == "#0b5cad"


def test_app_page_has_a_meta_description(client):
    import re
    html = client.get("/app").text
    m = re.search(r'<meta name="description" content="([^"]+)">', html)
    assert m and "scam" in m.group(1).lower()
