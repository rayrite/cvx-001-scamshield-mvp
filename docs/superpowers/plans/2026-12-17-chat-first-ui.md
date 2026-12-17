# ScamShield Chat-first UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `/app`, one chat-first ScamShield app (Focus default; Classic and Report selectable) that runs the staged check and the chat skills as conversations, with verdict, confidence and ripeness visible at every moment.

**Architecture:** The server normalizes indicators and report sections in two pure Python modules (`indicators.py`, `report_sections.py`). These are attached to the existing job and chat payloads, plus a merged `/api/history`. The front end is vanilla ES modules with no build step: pure render modules (unit-tested with `node --test`), an app shell, and flow controllers, verified end-to-end with Playwright against a demo-mode server.

**Tech Stack:** FastAPI · Python 3 · pytest 9 · FastAPI `TestClient` · Playwright for Python (Chromium) · vanilla JS ES modules · Node 26 `node:test` · existing UDL (`udl.json` → `/udl.css`) · marked + DOMPurify (existing SRI-pinned CDN tags from `check.html`).

**Spec:** [`docs/superpowers/specs/2026-12-17-chat-first-ui-design.md`](../specs/2026-12-17-chat-first-ui-design.md) · visual reference [`docs/mockups/ui-redesign-chat-wave3.html`](../../mockups/ui-redesign-chat-wave3.html)

## Global Constraints

- Every test runs with `SCAMSHIELD_FORCE_DEMO=1` and a temp `DATA_DIR`. No test ever calls z.ai.
- No new runtime dependencies (`requirements.txt` unchanged). Dev-only: pytest and playwright, already installed. Record them in `app/requirements-dev.txt`.
- No build step. Front-end files are ES modules under `app/static/app/`, loaded with `<script type="module">`.
- Verdict bands and plain labels exactly: 🔴 "Likely a scam" (rubric "Scam pattern match") · 🟠 "Several red flags" ("Multiple red flags") · 🟡 "Be careful" ("Caution") · 🟢 "No warning signs found" ("No adverse findings"). Never "legitimate", "safe" or "verified".
- Glyph shapes: red octagon "!", orange triangle "!", yellow diamond "?", green circle ✓. Shape + word + color, always.
- Indicator levels are `low|medium|high|null`. `null` renders "Not reported" and is never guessed.
- Gauge mapping: 🟢 or ≥75 → high · 🟡 or 50–74 → medium · 🟠/🔴 or <50 → low · `"not rendered"` → low, basis "Closed by direct observation."
- localStorage keys: `ss.view` (`focus|classic|report`, default `focus`) · `ss.size` (`16|18|20`, default `18`) · `ss.theme` (`dark|light|auto`, default from `udl.json` mode).
- Copy is verbatim from spec §4–§8 (recommendation sentences, definitions, Right now sentences, disclaimers).
- Accessibility floor (spec §10): thread `role="log" aria-live="polite"`; targets ≥ 44 px (≥ 52 px quick replies in Focus); 3 px focus rings; `prefers-reduced-motion` stops spinners and shimmer.
- CSS is mobile-first: base styles target 390 px, larger layouts use `min-width` media queries.
- Commit after every task on branch `feature/ui-redesign-accessibility` and end every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Malformed or missing model output** (no AGENTMETA, gauge text like "🟡 n/a", no Confidence line) → indicators show "Not reported" and the page never crashes. Pinned by `test_missing_everything_is_null` and `test_gauge_garbage` (Task 1) and `test_chat_skill_reply_without_ripeness` (Task 9).
2. **Reload or re-open a running check** from history mid-stage → the UI resumes polling and lands on the right moment (checking or gate). Pinned by `test_reload_mid_check_resumes` (Task 8).
3. **Double-click on a gate reply** → exactly one decision is sent, and a 409 from a stale gate shows a gentle message instead of an error wall. Pinned by `test_gate_double_click_sends_once` (Task 8).
4. **Hostile or huge content**: `<img onerror>` in a reply, or a 2,000-character unbroken URL in the input → nothing executes and nothing overflows horizontally. Pinned by `test_render_escapes_html` (Task 6) and `test_long_url_no_overflow` (Task 11).
5. **localStorage blocked or corrupted** (`ss.view="banana"`, or `getItem` throws in private mode) → defaults apply and there is no crash. Pinned by `test_prefs_fallbacks` (Task 6).

---

### Task 1: Force-demo switch, test harness, and indicator normalization

**Files:**
- Modify: `app/orchestrator.py:28`
- Create: `app/indicators.py`
- Create: `app/requirements-dev.txt` (`pytest>=9`, `playwright>=1.40`)
- Create: `app/tests/conftest.py`, `app/tests/test_indicators.py`

**Interfaces:**
- Produces:
  - `orchestrator.DEMO = os.getenv("SCAMSHIELD_FORCE_DEMO") == "1" or "ZAI_API_KEY" not in os.environ`
  - `indicators.BANDS: dict[str, dict]`: `{"red": {"emoji": "🔴", "label": "Likely a scam", "rubric": "Scam pattern match"}, ...}` for the four bands
  - `indicators.band(text: str | None) -> str | None`: first of 🔴🟠🟡🟢 in the text, mapped to `red|orange|yellow|green`
  - `indicators.level(text: str | None) -> str | None`: case-insensitive High/Medium/Low → `high|medium|low`
  - `indicators.ripeness_from_gauge(gauge: str | None, content: str = "") -> dict`: `{"level", "basis", "score"}`
  - `indicators.from_stage(meta: dict, content: str, gate: dict | None, final: bool) -> dict`: the spec §5.1 shape
  - `indicators.from_reply(text: str, final: bool = False) -> dict`: the spec §5.1 shape
- `conftest.py` sets `SCAMSHIELD_FORCE_DEMO=1` and `DATA_DIR=<tmp_path_factory dir>` in `os.environ` **before** any app import, and puts `app/` on `sys.path`. It exposes a `client` fixture (a `TestClient(main.app)` used as a context manager).

- [ ] **Step 1: Write the failing tests** in `app/tests/test_indicators.py`:

```python
import indicators as ind

def test_bands_and_labels():
    assert ind.band("🟠 Multiple red flags") == "orange"
    assert ind.BANDS["green"]["label"] == "No warning signs found"
    assert ind.band("no emoji") is None

def test_levels():
    assert ind.level("HIGH") == "high" and ind.level("Medium") == "medium" and ind.level("?") is None

def test_gauge_mapping():
    assert ind.ripeness_from_gauge("🟢 80/100")["level"] == "high"
    assert ind.ripeness_from_gauge("🟡 58/100") == {"level": "medium", "basis": None, "score": 58}
    assert ind.ripeness_from_gauge("🔴 exhausted")["level"] == "low"
    snap = ind.ripeness_from_gauge("not rendered")
    assert snap["level"] == "low" and snap["basis"] == "Closed by direct observation."

def test_gauge_basis_from_overall_line():
    c = "**OVERALL: 🔴 15/100** — exhausted; consolidation recommended."
    assert ind.ripeness_from_gauge("🔴 15/100", c)["basis"] == "exhausted; consolidation recommended."

def test_gauge_garbage():
    assert ind.ripeness_from_gauge("🟡 n/a")["level"] == "medium"
    assert ind.ripeness_from_gauge("???") == {"level": None, "basis": None, "score": None}

def test_from_stage_snap_recommends_wrap():
    meta = {"snap": True, "verdict_band": "🔴", "verdict": "Scam pattern match",
            "confidence": "High", "overall_gauge": "not rendered", "recommend": "consolidate"}
    out = ind.from_stage(meta, "", {"kind": "post_snap"}, final=False)
    assert out["verdict"] == {"band": "red", "label": "Likely a scam", "rubric": "Scam pattern match"}
    assert out["confidence"]["level"] == "high" and out["recommend"] == "wrap" and out["final"] is False

def test_from_stage_pushback_and_dig():
    base = {"verdict_band": "🟠", "confidence": "Medium", "overall_gauge": "🟢 80/100"}
    assert ind.from_stage(base, "", {"kind": "post_stage", "pushback": False}, False)["recommend"] == "dig"
    assert ind.from_stage(base, "", {"kind": "post_stage", "pushback": True}, False)["recommend"] == "wrap"

def test_from_reply_bold_lines_and_blockquote():
    t = "> **Verdict:** 🔴 Scam pattern match\n> **Confidence:** High — tier-1 record\n> **Ripeness:** LOW — closed by direct observation"
    out = ind.from_reply(t)
    assert out["confidence"] == {"level": "high", "basis": "tier-1 record"}
    assert out["ripeness"]["level"] == "low" and out["ripeness"]["basis"] == "closed by direct observation"

def test_from_reply_inline_confidence():
    out = ind.from_reply("> **Provisional verdict:** 🟠 Multiple red flags — Medium confidence *(provisional)*")
    assert out["verdict"]["band"] == "orange" and out["confidence"]["level"] == "medium"
    assert out["ripeness"]["level"] is None and out["recommend"] == "dig"

def test_missing_everything_is_null():
    out = ind.from_reply("hello")
    assert out["verdict"]["band"] is None and out["confidence"]["level"] is None and out["ripeness"]["level"] is None
    assert ind.from_stage({}, "", None, False)["confidence"]["level"] is None
```

- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/test_indicators.py -q`. Expected: FAIL, `ModuleNotFoundError: No module named 'indicators'`.
- [ ] **Step 3: Implement `app/indicators.py`** to the interfaces above, and change `orchestrator.py:28` to the force-demo expression.
  - Regexes: confidence `\*\*Confidence:\*\*\s*(High|Medium|Low)\s*(?:[—–-]\s*(.+))?` and the inline fallback `(High|Medium|Low) confidence`. Ripeness `\*\*Ripeness:\*\*\s*(HIGH|MEDIUM|LOW)\s*(?:[—–-]\s*(.+))?`. Overall `OVERALL:\s*\S+\s*\d+/100\**\s*[—–-]\s*(.+)`. All `re.I | re.M`; strip a trailing `*` and whitespace from captured bases.
  - `recommend` (spec §5.1): `wrap` if ripeness is low, `gate.pushback`, or `gate.kind == "post_snap"`; otherwise `dig`.
  - `verdict.label`/`rubric` come from `BANDS[band]`, or `None` when band is `None`.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests/test_indicators.py -q`. Expected: `10 passed`.
- [ ] **Step 5: Commit**: `git add app/indicators.py app/orchestrator.py app/requirements-dev.txt app/tests && git commit -m "Add indicator normalization and force-demo switch"`

### Task 2: Attach indicators to jobs and chat

**Files:**
- Modify: `app/orchestrator.py` (`_close_stage` ~L87–115; `consolidate` ~L266–305)
- Modify: `app/jobs.py` (`public_view`)
- Modify: `app/chatstore.py` (`add_message`)
- Modify: `app/main.py` (`chat` ~L260–355)
- Test: `app/tests/test_payloads.py`

**Interfaces:**
- Consumes: `indicators.from_stage`, `indicators.from_reply` (Task 1)
- Produces:
  - each `job["verdict_history"][i]["indicators"]` (spec §5.1 shape)
  - `public_view(job)` adds `"indicators"` (the last history entry's indicators, or `None`) and `"gate_indicators"` (indicators of the last history entry whose `label != "final"`, or `None`)
  - `chatstore.add_message(conv, role, content, sources=None, indicators=None)`, which stores `indicators` on the message when given
  - the `/api/chat` JSON adds `"indicators": indicators.from_reply(reply)`

- [ ] **Step 1: Write the failing tests** in `app/tests/test_payloads.py`. Use the `client` fixture and a helper `wait(client, jid, statuses, timeout=15)` that polls `GET /api/jobs/{jid}` every 0.2 s.

```python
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
```

- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/test_payloads.py -q`. Expected: FAIL with `KeyError: 'indicators'`.
- [ ] **Step 3: Implement.** `_close_stage` computes the gate dict first, then appends `indicators=from_stage(meta, entry["content"], job["gate"], final=False)` to the history entry. `consolidate` appends `final=True` and `gate=None`. Update `public_view`, `add_message` and `chat` as listed under Interfaces.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests -q`. Expected: all pass. Then run `python smoke_test.py` against `SCAMSHIELD_FORCE_DEMO=1 uvicorn main:app --port 8111`; expected: no FAIL lines.
- [ ] **Step 5: Commit**: `git commit -am "Attach normalized indicators to job and chat payloads"`

### Task 3: Report sections

**Files:**
- Create: `app/report_sections.py`
- Modify: `app/jobs.py` (`public_view`), `app/main.py` (`chat` response)
- Test: `app/tests/test_report_sections.py`

**Interfaces:**
- Produces:
  - `report_sections.split(md: str) -> dict`: `{"against": [str], "for": [str], "todo": [str], "sources": [{"n": int, "title": str, "url": str | None}], "rest": str}`. List items stay inline markdown; `rest` is the leftover markdown, including any unmatched sections.
  - `public_view` adds `"sections"`: `split(last stage_log content)` when `status == "done"`, else `None`
  - `/api/chat` adds `"sections": split(reply)`

- [ ] **Step 1: Write the failing tests**:

```python
from report_sections import split

MD = """# Final
## Red flags → technique mapping
- Domain 9 days old [1]
- 85% off pricing [2]
## Gray-zone and mitigating evidence
- Has HTTPS (free for everyone)
## Recommended actions
1. Don't pay.
2. Report to reportfraud.ftc.gov.
## Sources
- [WHOIS record](https://who.is/x)
- Nike price page
## Gaps & caveats
Thin record.
"""

def test_split_maps_headings():
    s = split(MD)
    assert s["against"] == ["Domain 9 days old [1]", "85% off pricing [2]"]
    assert s["for"] == ["Has HTTPS (free for everyone)"]
    assert s["todo"] == ["Don't pay.", "Report to reportfraud.ftc.gov."]
    assert s["sources"][0] == {"n": 1, "title": "WHOIS record", "url": "https://who.is/x"}
    assert s["sources"][1] == {"n": 2, "title": "Nike price page", "url": None}
    assert "Gaps & caveats" in s["rest"] and "Red flags" not in s["rest"]

def test_split_no_headings_all_rest():
    s = split("just a paragraph")
    assert s["against"] == [] and s["rest"] == "just a paragraph"
```

- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/test_report_sections.py -q`. Expected: FAIL, `ModuleNotFoundError`.
- [ ] **Step 3: Implement `split`** with the heading keywords from spec §4.4. A section runs from its `#`–`###` heading to the next heading of the same or higher level. List items are `-`, `*` or `n.` lines.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests -q`. Expected: all pass.
- [ ] **Step 5: Commit**: `git commit -am "Split final reports into against/for/todo/sources sections"`

### Task 4: History API, `/app` route, redirects, dark UDL tokens

**Files:**
- Modify: `app/main.py` (`_PAGES`, `_PAGE_FLAGS`, new routes), `app/udl.json`
- Create: `app/static/app.html` (placeholder shell: `<main id="app">ScamShield</main>`, completed in Task 7)
- Test: `app/tests/test_routes.py`

**Interfaces:**
- Produces:
  - `GET /api/history?limit=50` → `{"items": [{"kind": "check"|"chat", "id", "title", "created", "status", "indicators"}]}`, newest first. The check `title` is the job subject; the chat `title` is the conversation title; `indicators` is the last known indicators or `None`. For chats, `status` is `"done"`.
  - `GET /app` serves `static/app.html`, or returns 503 when neither the `check` nor the `chat` flag is effective.
  - `GET /check` and `GET /chat` → 307 to `/app` (query string preserved). `GET /check/classic` and `/chat/classic` serve the old `check.html` / `chat.html`.
  - In `udl.json`, `"mode": "dark"` and the dark palette values come verbatim from spec §9.

- [ ] **Step 1: Write the failing tests**:

```python
def test_history_merges(client):
    client.post("/api/chat", json={"mode": "skill:corpcheck", "text": "Acme Corp"})
    client.post("/api/jobs", json={"text": "shop.example", "worry": "legitimacy"})
    items = client.get("/api/history").json()["items"]
    assert {i["kind"] for i in items} == {"check", "chat"}
    assert items == sorted(items, key=lambda i: i["created"], reverse=True)

def test_app_and_redirects(client):
    assert client.get("/app").status_code == 200
    r = client.get("/chat?mode=skill:corpcheck", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/app?mode=skill:corpcheck"
    assert client.get("/check/classic").status_code == 200

def test_udl_dark_tokens(client):
    css = client.get("/udl.css").text
    assert "#a3abff" in css and "#1f1f1e" in css
```

- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/test_routes.py -q`. Expected: 3 failures.
- [ ] **Step 3: Implement.** Register `/app`, the redirects and the classic routes **before** the static mount, and remove `check`/`chat` from the `_PAGES` loop. Build `/api/history` from `jobs.list_jobs` (extend its items with `indicators` taken from the last history entry) and `chatstore.list_conversations` (add `indicators` from the last assistant message).
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests -q`. Expected: all pass. Also run `python cli.py status`; it still reports the flags.
- [ ] **Step 5: Commit**: `git commit -am "Add /app, /api/history, legacy redirects and dark indigo UDL tokens"`

### Task 5: E2E harness

**Files:**
- Create: `app/tests/e2e/conftest.py`, `app/tests/e2e/test_smoke.py`

**Interfaces:**
- Produces fixtures `server_url` (session) and `page` (function).
  - `server_url` starts `python -m uvicorn main:app --port <free>` with `cwd=app`, `SCAMSHIELD_FORCE_DEMO=1` and a temp `DATA_DIR`, polls `/api/health` (timeout 20 s), and yields the base URL.
  - `page` is a Playwright Chromium page at 390×844 by default, using `reduced_motion="reduce"`. It fails the test on any `pageerror`.
  - Helper `goto_app(page, server_url, view=None, size=None)` seeds localStorage through `page.add_init_script` and opens `/app`.

- [ ] **Step 1: Write `test_smoke.py::test_app_loads`.** It opens `/app` and asserts `page.title()` contains "ScamShield" and no page errors occurred.
- [ ] **Step 2: Run it.** Run: `cd app && python -m pytest tests/e2e -q`. Expected: `1 passed` (the placeholder from Task 4 satisfies it).
- [ ] **Step 3: Commit**: `git commit -am "Add Playwright e2e harness against demo-mode server"`

### Task 6: Pure front-end modules

**Files:**
- Create: `app/static/app/prefs.js`, `app/static/app/glyphs.js`, `app/static/app/indicators-view.js`, `app/static/app/sections-view.js`
- Test: `app/tests/js/prefs.test.mjs`, `app/tests/js/indicators-view.test.mjs`, `app/tests/js/sections-view.test.mjs`

**Interfaces:**
- Produces (every render function returns an HTML string and escapes all model or user text with `esc`):
  - `prefs.js`: `getPref(key: "view"|"size"|"theme", storage = globalThis.localStorage) -> string`, which validates against the allowed values and falls back to defaults on bad values or a throwing storage; `setPref(key, value, storage)`; `applyPrefs(root: HTMLElement, prefs)`, which sets `data-view` and `--fs`, and sets `data-mode` (the attribute `/udl.js` already uses) only when `ss.theme` was explicitly stored
  - `glyphs.js`: `esc(s)`, `icon(name, label?)`, `verdictGlyph(band, cls?)` (octagon, triangle, diamond, circle per Global Constraints; a dashed ring for `null`)
  - `indicators-view.js`: `indicatorCards(ind, {phase, gateInd, narrow})` where `phase` is `"checking"|"gate"|"final"`; `compactRow(ind, {phase, compact})`; `gateCard(ind, {cost, could})`; `RIPE_COPY`, `DEFS`, `REC_COPY` with the spec §5.2/§5.4/§8 strings verbatim
  - `sections-view.js`: `evidenceCards(sections)`, `todoList(sections)`, `sourcePills(sections)`, `citeChips(text)` (turns `[n]` into `<a class="cite">`)

- [ ] **Step 1: Write the failing tests** (`node:test` + `node:assert/strict`). Key assertions:
  - `test_prefs_fallbacks`: `getPref("view", {getItem:()=>"banana"}) === "focus"`; `getPref("size", {getItem(){throw new Error()}}) === "18"`.
  - `indicatorCards(ind,{phase:"gate"})` contains `SO FAR` three times and `aria-label="Confidence Medium, 2 of 3"`.
  - With `phase:"final"` and `gateInd` confidence medium vs final high, the output contains `Was <b>Medium</b> at your call`.
  - A null ripeness renders `Not reported` and no `rscale`.
  - `gateCard` with ripeness low → the "No, wrap up now" button has class `pri` and contains `Recommended`; with medium → "Yes, dig deeper" contains `Optional`.
  - Green band label renders `No warning signs found`, and the output never matches `/legit|safe|verified/i`.
  - `test_render_escapes_html`: a basis of `<img src=x onerror=alert(1)>` renders as `&lt;img`.
  - `evidenceCards({against:["a"],for:[]})` contains "We looked for signs in its favor and found none."
- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && node --test tests/js/`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement the four modules.** Port the markup and class names from the mockup functions `confViz`, `ripeViz`, `indCard`, `irow` and `gateCard` (in `docs/mockups/ui-redesign-chat-wave3.html`), using the 4-band glyphs and spec copy.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && node --test tests/js/`. Expected: all pass.
- [ ] **Step 5: Commit**: `git commit -am "Add pure render modules for indicators, sections and prefs"`

### Task 7: App shell — views, switcher, drawer, settings, empty state, composer

**Files:**
- Modify: `app/static/app.html` (full shell: skip link, `nav#sidebar`, `header`, `main#thread[role=log]`, composer form, `aside#report`, `dialog#sheet`; links `/udl.css`, `/udl.js`, the marked/DOMPurify tags copied from `check.html`, `app/app.css`, and `app/main.js` as a module)
- Create: `app/static/app/app.css` (mobile-first; mockup classes; tokens from UDL vars plus `--side: #181817` in dark and `color-mix` derivatives)
- Create: `app/static/app/shell.js`, `app/static/app/composer.js`, `app/static/app/main.js`
- Test: `app/tests/e2e/test_shell.py`

**Interfaces:**
- Consumes: `prefs.js`, `glyphs.js` (Task 6); `GET /api/features`, `GET /api/history`, `GET /api/health` (`demo_mode`)
- Produces:
  - `shell.js`: `mountShell(root, {prefs, demo}) -> {setView(view), openDrawer(), closeDrawer(), setTitle(text), setPinned(html|null), openSheet(html)}`. The view switcher is a `role="radiogroup"` of `button[role=radio][data-view]` with arrow-key navigation, and a click persists `ss.view`.
  - `composer.js`: `mountComposer(form, {onSend({text, images, mode, worry}), onStop()}) -> {setRunning(bool), setMode(mode), focusWith(placeholder), prefill(text, mode, worry)}`, with Enter to send, Shift+Enter for a new line, auto-grow to 8 rows, and the mic/Worry chips per spec §9
  - `main.js`: boot only. It reads prefs, mounts the shell and composer, renders history and the empty state, and routes `?c=check:<id>` / `?c=chat:<id>` to the controllers built in Tasks 8–9.

- [ ] **Step 1: Write the failing e2e tests** in `test_shell.py`:
  - `test_focus_is_default`: fresh storage → `html[data-view="focus"]`; the sidebar is hidden; the header radio "Focus" has `aria-checked="true"`.
  - `test_view_persists`: at 1280×800, clicking "Classic" shows `nav#sidebar`; after a reload it is still Classic. "Report" shows `aside#report`.
  - `test_phone_offers_two_views`: at 390×844, the drawer's switcher has exactly the Focus and Classic radios; a stored `ss.view=report` renders as Classic.
  - `test_empty_state`: the visible label "What would you like to check?" is tied to the textarea (`get_by_label`); there are 4 suggestion cards; clicking "Has this product been recalled?" prefills "Has this been recalled? " and the skill chip reads "Product recall".
  - `test_demo_badge`: the header shows "Demo mode".
  - `test_theme_override`: by default `html[data-mode="dark"]` (from udl.json); Settings → Light sets `data-mode="light"` and it survives a reload.
  - `test_accessible_names_and_targets`: every visible `button, input, select, textarea` has a non-empty accessible name (`el.ariaLabel || labels || textContent`), and every visible button's bounding box is ≥ 44×44.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/e2e/test_shell.py -q`. Expected: failures.
- [ ] **Step 3: Implement** the shell, composer and boot to the interfaces, porting the mockup's layout CSS (`.sb`, `.top`, `.col`, `.composer`, `.hero`, `.sugs`, `.vsw`, `.drawer`) mobile-first.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests/e2e -q`. Expected: all pass.
- [ ] **Step 5: Commit**: `git commit -am "Build /app shell: Focus default, view switcher, drawer, composer"`

### Task 8: Staged check conversation

**Files:**
- Create: `app/static/app/api.js`, `app/static/app/check-flow.js`
- Modify: `app/static/app/main.js` (route `check:` ids, send for the staged mode)
- Test: `app/tests/e2e/test_check_flow.py`

**Interfaces:**
- Consumes: `indicators-view.js`, `sections-view.js`, `shell.js`, `composer.js`; the job payload fields `status`, `stage`, `created`, `gate{kind,pushback}`, `indicators`, `gate_indicators`, `sections`, `verdict_history`, `stage_log[].sources`, `error`
- Produces:
  - `api.js`: `startCheck({text, images, worry}) -> {id}`, `getJob(id)`, `sendGate(id, decision, text?)`, `sendChat({mode, text, images, conversation_id})`, `getConversation(id)`, `history()`. All throw `Error(detail)` on non-2xx.
  - `check-flow.js`: `runCheck(ctx, {jobId})`, where `ctx = {thread, shell, composer}`. It polls every 2000 ms while `queued|running` and stops on `awaiting_gate|done|error|stopped`. It renders the moments from spec §4.2–§4.5 (Right now copy from §6.4; elapsed `m:ss` from `created`), maps replies per §6.3, and updates the URL to `?c=check:<id>`.

- [ ] **Step 1: Write the failing e2e tests** (390×844 unless noted):
  - `test_check_to_snap_gate`: send "is dealznike-outlet.shop legit?"; the user bubble appears; the tracker shows a "Right now:" line in `[role=status]` and the "So far — these will change as we check" row with a "Still forming" pill; then the gate card appears with "No, wrap up now" as `.pri` containing "Recommended" and the ripeness card "No, it's settled" with SO FAR; the pinned row is visible under the header, and at 390 px its verdict pill is icon-only with `aria-label="Likely a scam"`.
  - `test_wrap_up_answer`: click "No, wrap up now" → a user bubble "No, wrap up now"; the answer shows the verdict card "Likely a scam", three indicator cards without SO FAR, "These three are scored separately on purpose", the against and for cards, "What to do now", source pills, and "Jump to answer" in the pinned row (at 1280×800).
  - `test_dig_deeper_document`: on the snap gate, click "Yes, dig deeper" → a new tracker, then a gate again (the demo document pass).
  - `test_custom_direction`: click "Look at something specific…" → the composer placeholder becomes "What should we look at?"; sending posts the decision `custom` (assert via `page.expect_request` on `/gate` with the JSON body `decision == "custom"`).
  - `test_gate_double_click_sends_once`: `dblclick` "No, wrap up now" → exactly one `/gate` request is observed.
  - `test_reload_mid_check_resumes`: start a check, reload immediately → the same `?c=check:` URL restores the user bubble and continues to the gate.
  - `test_stop_button_states`: while running before the first gate, Stop is disabled with the title "Stopping is available at the next checkpoint".
  - `test_error_message`: route-mock `GET /api/jobs/*` to return `status: "error", error: "z.ai is busy"` → "Something went wrong on our side: z.ai is busy" and a "Try again" button.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/e2e/test_check_flow.py -q`. Expected: failures.
- [ ] **Step 3: Implement** `api.js` and `check-flow.js`. Disable all gate replies on the first click (this is the double-submit guard). Treat a 409 from `/gate` by re-fetching the job and re-rendering.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests/e2e -q && node --test tests/js/`. Expected: all pass.
- [ ] **Step 5: Commit**: `git commit -am "Staged check as a conversation: tracker, so-far row, gate, answer"`

### Task 9: Chat-skill conversations, history, message actions

**Files:**
- Create: `app/static/app/chat-flow.js`, `app/static/app/history.js`, `app/static/app/actions.js`
- Modify: `app/static/app/main.js`
- Test: `app/tests/e2e/test_chat_flow.py`

**Interfaces:**
- Consumes: `api.sendChat`, `api.getConversation`, `api.history`, `api.sendGate`; the render modules
- Produces:
  - `chat-flow.js`: `runChat(ctx, {conversationId?, mode})`. Each reply renders as an assistant bubble: verdict block + indicator cards (`phase: "gate"` unless `ripeness == low`, otherwise `"final"`), sections, and quick replies "Yes, dig deeper" (sends `go`), "No, wrap up now" (sends `stop`), "Look at something specific…". A 409 turn cap shows "This conversation is full — start a new check." with a New check button.
  - `history.js`: `renderHistory(listEl, items, {activeId})`. It groups by Today/Yesterday/Previous 7 days/Older, shows the second line "Sure: X · Dig more: Y" ("Not reported" for null), and adds the `Re-check` badge for finished items with ripeness high.
  - `actions.js`: `messageActions(el, {text, reportUrl, onDelete})`: Read aloud (hidden without `speechSynthesis`), Share with family, Copy, Helpful (`aria-pressed`), More (Download report, Delete check), plus the follow-up chips per spec §4.4.

- [ ] **Step 1: Write the failing e2e tests**:
  - `test_chat_skill_reply_without_ripeness`: pick "Company background", send "Acme Corp" → the assistant bubble shows "Several red flags", confidence "Medium", and the ripeness card "Not reported".
  - `test_chat_go_sends_go`: click "Yes, dig deeper" → the `/api/chat` request body has `text == "go"` and the same `conversation_id`.
  - `test_history_second_line`: after one check and one chat, the drawer history shows two items with "Sure:" lines.
  - `test_recheck_badge`: route-mock `GET /api/history` with one finished item whose `indicators.ripeness.level == "high"` → its row shows a `Re-check` badge, and a `low` item shows none.
  - `test_followup_chip_starts_chat`: after a staged-check answer, clicking "How do I report this?" posts `/api/chat` with `mode == "quick:scamshield"` and a `text` that starts with the quoted verdict summary.
  - `test_open_from_history`: clicking a history item loads `?c=chat:<id>` and shows its messages.
  - `test_actions`: Copy writes the answer text (grant `clipboard-read`); Helpful toggles `aria-pressed`; More → Delete check removes the item from history after a confirm dialog.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/e2e/test_chat_flow.py -q`. Expected: failures.
- [ ] **Step 3: Implement** to the interfaces. Delete calls `DELETE /api/conversations/{id}` (chats only; for checks, More hides Delete).
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests/e2e -q`. Expected: all pass.
- [ ] **Step 5: Commit**: `git commit -am "Chat skills, history with indicator lines, message actions"`

### Task 10: Report view panel and phone bottom sheet

**Files:**
- Create: `app/static/app/report-panel.js`
- Modify: `check-flow.js`, `chat-flow.js` (feed the panel), `app.css`
- Test: `app/tests/e2e/test_report_view.py`

**Interfaces:**
- Produces: `report-panel.js`: `renderPanel(el, {phase, ind, gateInd, sections, sources})` with Summary · Evidence · Sources tabs (`role="tablist"`, arrow keys). The checking moment shows the indicators-so-far cards plus the found-so-far items; the gate shows the preliminary verdict and cards; the final moment shows everything. The same HTML feeds `shell.openSheet()` on phones via "View full report".

- [ ] **Step 1: Write the failing e2e tests**:
  - `test_report_view_builds_live` (1280×800, `ss.view=report`): during checking the panel shows "Indicators so far"; at the gate it shows "PRELIMINARY"; after wrap-up the chat shows only the compact row (no `.inds` in the thread) while the panel shows three cards.
  - `test_phone_sheet`: at 390×844 after wrap-up, "View full report" opens `dialog#sheet` (open), focus moves inside it, and Esc closes it and returns focus to the button.
  - `test_report_falls_back_under_1100`: at 1024×768 with `ss.view=report` there is no `aside#report` and a "View full report" button.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/e2e/test_report_view.py -q`. Expected: failures.
- [ ] **Step 3: Implement** `renderPanel` and wire it in.
- [ ] **Step 4: Run them to verify they pass.** Run: `cd app && python -m pytest tests/e2e -q`. Expected: all pass.
- [ ] **Step 5: Commit**: `git commit -am "Report view panel and phone bottom sheet"`

### Task 11: Link-up, responsive and accessibility sweep, docs

**Files:**
- Modify: `app/static/app.js` (`NAV`: replace the "Check" and "Chat" entries with one "Check" → `/app`), `app/static/index.html` (CTAs → `/app`), `README.md` (surfaces table: `/app`, `/check/classic`, `/chat/classic`), `docs/mockups/UI-REDESIGN-DIRECTIONS-2026-12-17.md` §5 (status → implemented)
- Test: `app/tests/e2e/test_sweep.py`

- [ ] **Step 1: Write the failing e2e tests**:
  - `test_no_overflow`: for widths 1280, 1024, 768 and 390 × each view × moments (empty, gate, final), `document.documentElement.scrollWidth <= innerWidth` and no `.col *` extends past `main`'s right edge.
  - `test_long_url_no_overflow`: send a 2,000-character unbroken URL; at 390 there is no horizontal overflow (bubbles use `overflow-wrap: anywhere`).
  - `test_reduced_motion`: with `reduced_motion="reduce"`, the computed `animation-name` of `.spin` is `none`.
  - `test_nav_points_to_app`: on `/home`, the nav "Check" link `href` is `/app`.
  - `test_reading_sizes`: Settings → 20 px sets `--fs:20px` on the root, and it persists after a reload.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd app && python -m pytest tests/e2e/test_sweep.py -q`. Expected: the nav, overflow and size tests fail until fixed.
- [ ] **Step 3: Implement** the link and doc changes, and fix any overflow or size issues the sweep reports.
- [ ] **Step 4: Run the whole suite.** Run: `cd app && python -m pytest tests -q && node --test tests/js/`. Expected: all pass. Then run a Lighthouse accessibility audit (Chrome DevTools MCP `lighthouse_audit`) on `/app` in Focus, Classic and Report. Expected: score ≥ 95 in each. Record the scores in the directions doc §5.
- [ ] **Step 5: Commit**: `git commit -am "Point site at /app; responsive and accessibility sweep; docs"`
