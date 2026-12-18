# ScamShield chat-first UI — design spec

**Date:** 2026-12-17 · **Branch:** `feature/ui-redesign-accessibility`
**Visual reference:** [`docs/mockups/ui-redesign-chat-wave3.html`](../../mockups/ui-redesign-chat-wave3.html)
configured as: Focus view, bubble messages, dark theme, indigo accent, 18 px, phone first · **Background:** [`UI-REDESIGN-DIRECTIONS-2026-12-17.md`](../../mockups/UI-REDESIGN-DIRECTIONS-2026-12-17.md) §6

## 1. Goal

Replace the form-and-report `/check` page and the separate `/chat` page with **one chat-first app at `/app`**.
Every check is a conversation. The user's question is a user message, and the skill's progress, gates and
answer arrive as rich assistant messages. The three independent indicators (verdict, confidence,
ripeness) are visible at every moment of a check.

Non-goals: changing the research pipeline, prompts or skills; changing the landing, map, price,
learn, apps, video, theme or models pages (beyond pointing their links at `/app`); user accounts.

## 2. Users and principles

The primary user is ICP-1, "The Cautious Consumer" (`docs/USER-JOURNEYS-2026-09-20.md`): zero jargon, often
anxious, sometimes older or low-vision. Principles carried over from the directions doc §2:

1. Open with the job: the first screen is the input, and the answer screen leads with the answer.
2. Plain language. Model ids, skill names and stage jargon never appear in the main UI.
   Rubric terms appear only as small secondary mono labels.
3. Verdict, confidence and ripeness are **three independent indicators**: never combined, and none
   inflates another.
4. Fairness: "What counts for it" gets the same weight as "What counts against it".
5. Status is always **shape + word + color**, never color alone.
6. Demo mode stays honestly labeled.

## 3. Views

| View | Layout | Default? |
|---|---|---|
| **Focus** | No sidebar; 700 px conversation column; history behind a menu button (slide-in drawer); composer label visible; indicator cards stacked full width | **Yes**, for every new user |
| **Classic** | 264 px sidebar (New check, Search, "Start with", history, Learn, Settings) + 760 px column | Selectable |
| **Report** | Sidebar + 680 px column + 400 px report panel (Summary · Evidence · Sources tabs) | Selectable |

- A **View switcher** (radiogroup, 3 options with icons and labels: Focus · Classic · Report) sits in the header
  next to Share. It goes icons-only with tooltips and `aria-label`s when space is tight (always in Report view).
  The same control appears in Settings.
- The choice persists in `localStorage["ss.view"]` (`focus|classic|report`; anything else falls back to `focus`).
- At viewports under 1100 px, Report renders as Classic plus a "View full report" button that opens the panel
  as a bottom sheet. Under 768 px only Focus and Classic are offered (in the drawer), and Report falls back to
  Classic.

## 4. Conversation moments

### 4.1 New chat (empty state)
Headline "What would you like to check today?" (Focus) or "Not sure about something? Let's check it together."
(Classic/Report). Then the lead line, the composer with a **visible** label "What would you like to check?", four
suggestion cards, and the privacy line "We never open links on your device. Screenshots are shrunk before they
leave your browser." The suggestion cards prefill the composer and select the matching skill (table in §7).

### 4.2 Checking
A user message (text plus screenshot thumbnails), then an assistant message containing the **stage tracker**:
- Header: "Checking <short subject>" with elapsed `m:ss` measured from `job.created`.
- A **Right now** sentence in `role="status" aria-live="polite"`, taken from the job stage (§6.4).
- A step list in which each state has shape + word: ✓ "Done", spinner "Working…", dashed ring "Next", or
  "Asks you first" (steps past the next gate).
- The **So far** row: "So far — these will change as we check", with three compact pills (§5.3). Each pill
  carries a dashed **SO FAR** tag.
- The send button becomes **Stop** (calls the gate `stop` decision when a gate is open; otherwise it is
  disabled with the tooltip "Stopping is available at the next checkpoint").

### 4.3 Your call (gate)
In this order: the collapsed tracker ("First pass done — n of m steps"), early findings, the "Leaning: … · not
final yet" line, then the **gate card**:
1. "Your call: dig deeper?" plus the **recommendation sentence** (§5.4).
2. Reply buttons: **Yes, dig deeper** · **No, wrap up now** · **Look at something specific…**. The
   recommended one is primary and tagged "Recommended", or "Optional" when ripeness is Medium.
3. The cost line (the plan text from the stage, else "Usually 1–5 minutes").
4. Two cards side by side, ripeness and confidence-so-far, each with its basis. The confidence card adds what
   digging could change.

Clicking a reply posts it as a user message and sends the decision (§6.3). "Look at something specific…" focuses
the composer with the placeholder "What should we look at?"; the next send becomes a `custom` decision.

### 4.4 Answer
The collapsed tracker ("Checked n things · k sources read"), the **verdict block** (card by default; banner and
sentence variants are out of scope), the **three indicator cards** (§5.2) with the line "These three are scored
separately on purpose: a scam can be certain *and* settled; a good shop can still have loose ends." Then the
against/for evidence, "What to do now", source pills, the snapshot caveat ("This is a snapshot of public
evidence on <date>, not a guarantee."), message actions (Read aloud, Share with family, Copy) and up to three
follow-up chips. In Report view, the chat shows the verdict block plus the compact row, and the panel holds the
full cards and evidence.

**Structured sections.** The server splits the final markdown (the staged check's last `stage_log` content, or the
chat reply) into sections by heading keyword, case-insensitively:

| Section | Matching headings |
|---|---|
| `against` | "red flag", "against", "concern", "adverse" |
| `for` | "mitigating", "in its favor", "for it", "positive", "gray-zone" |
| `todo` | "recommended action", "what to do", "do / don't", "do/don't" |
| `sources` | "sources" (list items become numbered source pills; `[n]` markers in the text become citation chips) |

`against` and `for` render as two **equal-weight** cards side by side (stacked on phones), `todo` as a numbered "What
to do now" list, and `sources` as pills. Anything that matched no section renders as sanitized markdown under
"Full report" in a `<details>`, open by default when no section was found. If `for` is empty while `against` has
items, its card reads "We looked for signs in its favor and found none." The UI never drops the card.

Message actions: Read aloud (`speechSynthesis`; hidden if unsupported) · Share with family (`navigator.share`,
else copy a link) · Copy · Helpful (`aria-pressed` toggle, stored locally only) · More (menu: Download report,
Delete check). Follow-up chips are fixed per mode: staged check "How do I get my money back?", "How do I report
this?", "Write a message to warn my family"; chat skills "Dig into one finding", "What should I do next?", "Explain
this in simpler words". Clicking a chip sends it as a message: on a staged check it starts a chat in
`quick:scamshield` mode with the verdict summary quoted as context.

### 4.5 Pinned indicator row
From the gate onward (Focus and Classic), a compact row sits under the header with the three pills. In the
answer moment it adds a "Jump to answer" button. On phones the verdict pill is icon-only with an `aria-label`
and the "How sure" key shortens to "Sure".

### 4.6 History
Grouped Today / Yesterday / Previous 7 days / Older. Each item shows the verdict glyph (a spinner while running),
the title, and a second line "Sure: High · Dig more: Low". A running check reads "Checking… sure so far: Low", and
one at a gate reads "Waiting for your call". A finished item with ripeness **High** gets a **Re-check** badge.

## 5. Indicators

### 5.1 Data model (server-normalized)

```json
{
  "verdict":    {"band": "red|orange|yellow|green|null", "label": "plain label", "rubric": "original rubric label"},
  "confidence": {"level": "low|medium|high|null", "basis": "string|null"},
  "ripeness":   {"level": "low|medium|high|null", "basis": "string|null", "score": 0-100|null},
  "final": true|false,
  "recommend": "dig|wrap"
}
```

`null` levels mean "not reported". The UI shows "Not reported" in muted text with no meter, and never invents a
level.

**Verdict bands** (`verdict-rubric.md`). Plain label and glyph shape:

| Band | Rubric label | Plain label | Shape |
|---|---|---|---|
| 🔴 red | Scam pattern match | Likely a scam | octagon with "!" |
| 🟠 orange | Multiple red flags | Several red flags | triangle with "!" |
| 🟡 yellow | Caution | Be careful | diamond with "?" |
| 🟢 green | No adverse findings | No warning signs found | circle with ✓ |

The UI never says "legitimate", "safe" or "verified" for 🟢 (rubric honest ceiling).

**Confidence** comes from `AGENTMETA.confidence` (staged check) or the reply line `**Confidence:** <High|Medium|Low> — <basis>`
(chat skills), mapped case-insensitively to `low|medium|high`.

**Ripeness:**
- Chat skills: the reply line `**Ripeness:** <HIGH|MEDIUM|LOW> — <basis>`.
- Staged check: `AGENTMETA.overall_gauge`, e.g. `"🟡 58/100"`. 🟢 or score ≥ 75 → high; 🟡 or 50–74 → medium;
  🟠/🔴 or < 50 → low. `"not rendered"` (snap verdicts) → low, with the basis "Closed by direct observation." The
  basis is the stage content's `OVERALL:` line text after the dash, when present. `score` keeps the number for
  the mono label (`gauge 58/100`).

**recommend:** `wrap` if ripeness is low, or the staged gate has `pushback: true`, or it is a `post_snap` gate.
Otherwise `dig`.

### 5.2 Card rendering
Each card has a plain question as its label ("What we found", "How sure we are", "Worth digging more?") with the
rubric term as a small mono label (`verdict`, `confidence`, `ripeness`). It also has the value, the visual, the
basis paragraph, and a "What does this mean?" `<details>` holding the definition copy (§8).
- Confidence visual: a 3-segment meter with Low · Medium · High captions, `role="img"` and the `aria-label`
  "Confidence <Level>, <n> of 3".
- Ripeness visual: a 3-step segmented scale (Low | Medium | High) with the active step filled in the accent color,
  `role="img"` and the `aria-label` "Ripeness <Level> on a scale of Low, Medium, High". Its headline is "No, it's
  settled" / "Maybe, a loose end or two" / "Yes, likely to find more".
- Before the final answer, every card carries the dashed **SO FAR** tag.
- In the answer, when confidence or ripeness differs from its value at the last gate, show "Was <Level> at your
  call".

### 5.3 Compact row
Three pills: the verdict glyph + plain label (or "Still forming" with a dashed ring); "How sure: <Level>" with a
3-cell mini meter; and "Dig more? <Level>" with a 3-dot scale plus "· settled / loose ends / more to find".

### 5.4 Gate recommendation copy
- high: "We suggest digging deeper: there are open threads likely to change or firm up the answer."
- medium: "Either choice is reasonable: one loose end is left, but the picture is fairly clear."
- low: "We suggest wrapping up: the answer is already settled, so more digging is unlikely to change it."

## 6. Data flow

### 6.1 Which back end
| "Start with" item | Mode | Back end |
|---|---|---|
| Store, ad or message | staged check | `POST /api/jobs` → poll `GET /api/jobs/{id}` every 2 s while `queued|running` |
| Product recall | `skill:recall-check` | `POST /api/chat` |
| Company background | `skill:corpcheck` | `POST /api/chat` |
| Product deep-dig | `skill:product-dig` | `POST /api/chat` |

The composer's "Worry" chip appears only for the staged check: legitimacy · counterfeit · non-delivery ·
payment-safety, with the plain labels "Is it legit?", "Is it fake?", "Will it arrive?" and "Is paying safe?".

### 6.2 Server additions
- `indicators.py`: pure normalization (§5.1) from AGENTMETA + stage content, and from chat reply text.
- `verdict_history` entries gain `indicators`, and `public_view` gains `indicators` (the latest) and
  `gate_indicators` (the latest entry recorded while awaiting a gate, for "Was … at your call").
- `/api/chat` responses and stored assistant messages gain `indicators`.
- `GET /api/history?limit=50` merges jobs and conversations, newest first:
  `{"items":[{"kind":"check|chat","id","title","created","status","indicators"|null}]}`.
- The `/app` page route is enabled when either the `check` or `chat` flag is effective, and returns 503
  otherwise. `/check` and `/chat` return 307 to `/app` (preserving `?mode=`). The old pages stay reachable at
  `/check/classic` and `/chat/classic` for one release.

### 6.3 Gate decisions
| Reply | `post_stage` gate | `post_snap` gate | chat skills |
|---|---|---|---|
| Yes, dig deeper | `go` | `document` | sends the message "go" |
| No, wrap up now | `stop` | `stop` | sends "stop" |
| Look at something specific… | `custom` + composer text | `custom` + text | sends the composer text |

### 6.4 "Right now" sentences by `job.stage`
intake "Reading your screenshot and message." · smoke "Quick scan for known scam signs." · triage "Sweeping
complaint sites, reviews and public records." · verify "Following up the most promising leads." · document
"Writing up the evidence." · consolidate "Putting your final answer together."

### 6.5 Errors
`job.status == "error"`: an assistant message "Something went wrong on our side: <job.error>" with a **Try
again** button that re-posts the original input. Chat 4xx/5xx: the API `detail` text in an inline error
message. Turn cap reached (409): "This conversation is full — start a new check." plus a New check button.

## 7. Suggestion cards
| Card | Prefill | Mode |
|---|---|---|
| Is this online store legit? | "Is this store legit? " | staged check, worry legitimacy |
| Is this text or email a scam? | "Is this message a scam? " | staged check, worry payment-safety |
| Has this product been recalled? | "Has this been recalled? " | `skill:recall-check` |
| Can I trust this company? | "Can I trust this company? " | `skill:corpcheck` |

## 8. Copy
- Definitions: verdict "Our overall reading of the evidence. A snapshot, not a certificate." · confidence "How
  well the evidence backs up the finding. High means several independent sources agree, including at least one
  official record. Low means thin or single-source evidence." · ripeness "Whether more research would likely turn
  up something new. It is separate from how bad things look: a scam can be certain and settled, and a fine shop
  can still have loose ends."
- Composer footer: "ScamShield gives evidence, not guarantees. Not legal or financial advice."
- Demo badge: "Demo mode" (tooltip "No live research — canned demo answers").

## 9. Visual system
- Build on the UDL variables (`/udl.css`): `--bg --card --ink --muted --line --accent --accent-ink --accent-soft
  --good --good-soft --warn --warn-soft --bad --bad-soft --font-* --radius`. Add `--side`, `--surface2`, `--bubble`
  and `--hover` as `color-mix()` derivatives inside `app.css`, so `/theme` keeps restyling the app. 🟠 uses
  `--bad` at 75 % mixed with `--warn`.
- Reading size: Settings offers 16 / 18 / 20 px (`localStorage["ss.size"]`, default 18). All sizes are in `em`, so
  captions scale with the base.
- **Phone first.** CSS is written mobile-first (390 px is the base, desktop is added with `min-width` queries). Phone
  layout: a top bar with menu + new check; history, view and settings in a slide-in drawer; a full-width composer
  above the home indicator (`env(safe-area-inset-bottom)`); stacked indicator cards; and in the answer, a "View full
  report" button that opens the report panel as a bottom sheet (`<dialog>`, focus-trapped, Esc closes).
- Messages: **messenger-style bubbles**. User bubbles are right-aligned and filled with the accent color (text in
  the on-accent ink `--on-accent`, `#121212` in dark); assistant replies are left-aligned bordered `--card` bubbles. On desktop they carry a 32 px shield
  avatar; on phones there is no avatar.
- **Tokens.** The `udl.json` dark palette becomes the app look, and `"mode"` becomes `"dark"`. The light palette
  stays, and users can still pick light or auto in Settings (`localStorage["ss.theme"]`):
  `bg #1f1f1e · card #262625 · ink #ececea · muted #aaaaa4 · line #3b3b38 · accent #a3abff · accent_ink #a3abff (the site-wide link colour) ·
  accent_soft #262a45 · good #86d79e · good_soft #1b3424 · warn #f5c260 · warn_soft #3a3018 · bad #ff8f85 ·
  bad_soft #3b201e`, with the sidebar/drawer at `#181817` (`--side`). Text drawn on the accent (send
  button, primary reply, user bubbles, Recommended tag) uses a separate on-accent ink, `--on-accent`: `#121212` in
  dark (8.8:1 on the accent) and `#fff` in light (6.7:1 on `#0b5cad`); `accent_ink` is never ink on the accent
  (ruling R33). Every status color is paired with a shape and a word.
- **Base font 18 px** in every view (Settings offers 16 / 18 / 20), comfortable spacing.
- **Composer:** 24 px pill radius; auto-growing textarea (1–8 rows); chips "Add screenshot" (up to 4 images,
  downscaled by the existing `readImages`), the skill picker and the Worry picker (staged check only); a mic button
  (Web Speech `SpeechRecognition`, appends to the textarea, hidden if unsupported); a 44 px round send button
  (Enter sends, Shift+Enter adds a new line). Footer disclaimer under it.

## 10. Accessibility floor
- Skip link; `nav`, `main` and `aside` landmarks; the thread is `role="log" aria-live="polite"`; the tracker's
  Right now line and the gate card are announced.
- Every control has a visible or sr-only label. Targets are ≥ 44 px (≥ 52 px quick replies in Focus). Focus rings
  are 3 px. All text, secondary included, is ≥ 4.5:1.
- `prefers-reduced-motion` stops the spinners and shimmer.
- The view switcher and settings are fully keyboard-operable (arrow keys move within the radiogroup).

## 11. Acceptance
- A demo-mode walk-through (no `ZAI_API_KEY`) covers: new chat → staged check → snap gate (wrap recommended) →
  wrap up → answer with three indicators. And: a chat skill → reply with indicators → "go".
- The view persists across reloads. All three views render the same conversation.
- Indicator normalization has unit tests for every band, level, gauge format, missing field and snap case.
- No horizontal overflow at 1280, 1024, 768 and 390 px wide.
- The Lighthouse accessibility score (Chrome DevTools) is ≥ 95 on `/app` in all three views. The e2e suite asserts
  that every button, input and select has an accessible name, and that interactive targets are ≥ 44 px.
- Tests never call z.ai: `SCAMSHIELD_FORCE_DEMO=1` forces demo mode even when `app/.env` holds a key.
