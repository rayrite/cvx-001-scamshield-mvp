# ScamShield UI redesign — audit & four hi-fi directions

**Date:** 2026-12-17 · **Branch:** `feature/ui-redesign-accessibility` (from `main` @ 81c1124)
**Interactive preview:** [ui-redesign-playground.html](ui-redesign-playground.html) — open in a browser;
pick a direction, screen, frame, theme and reading size, then copy the implementation prompt.
**Wave 2 showcase:** [ui-redesign-showcase-wave2.html](ui-redesign-showcase-wave2.html) — four more
directions (Crosswalk, The Fact Check, Fraud Desk, Case File) as themed bands with light+dark screens.
**Backups of the pre-redesign state:** `../../backups/scamshield-mvp_backup_2026-12-17_81c1124/`
(full working copy) and `../../backups/scamshield-all-refs_2026-12-17.bundle` (all git refs).

## 1. What the current UI gets wrong (audit of 81c1124)

Usability:

- **Developer language in consumer surfaces.** `/check`'s page head names the skill and models
  (`rdw-scamshield-check-v2`, `glm-5.3-flash`); gates say "Go — run the default plan" /
  "Stop — consolidate & finish"; "ripeness", "gauge", "pushback" are internal vocabulary.
  The documented ICP-1 ("The Cautious Consumer", `../USER-JOURNEYS-2026-09-20.md`) asks for *zero jargon*.
- **The verdict is a chip, not the answer.** `check.html` renders verdict/confidence as one small
  `.chip` in a status row; the moment the whole product exists for is visually quieter than the metadata.
- **Eight nav destinations** mix consumer surfaces (Check, Quick, Learn) with operator surfaces
  (Theme, Apps); on mobile the nav is a hidden-overflow swipe row (discoverability cost).
- **Results are a raw markdown dump** (`.md` panel) with a dashed micro-timeline; no plain-language
  "what is happening right now" sentence while stages run 1–5 minutes.

Accessibility (concrete, fixable):

- `check.html:46` — the main textarea has **no `<label>`**, only a placeholder; the worry `<select>`
  has a `title` but no visible label.
- `check.html:154-217` — polling rewrites status/timeline/gate with **no `aria-live` region**;
  screen-reader users get silence while a check runs, and gate arrival is unannounced.
- `app.css:46-47` — thumbnail remove buttons are **22×22 px** (target ≥ 44 px).
- `app.css:17,25,42` — nav 14.7 px, page head 14.7 px, hints 13.4 px; most secondary text is 12.8–14 px.
- Timeline dots are color-only state; emoji icons (📷, ⚠️, ▶, ■) carry meaning without text alternatives.
- Good already: focus outlines, `prefers-reduced-motion` on the beacon, light/dark token system (`udl.json`).

## 2. Principles every direction follows

1. **Open with the job, not the marketing.** Home leads with the check input; the verdict screen leads
   with the verdict. No hero wall of jargon.
2. **Plain language, stable vocabulary.** "Check it", "Your call: dig deeper?", "Yes, dig deeper /
   No, wrap up now / Look at something specific". Model ids and skill names move behind "How we check".
3. **Three independent indicators stay three** (standing mandate): *What we found* (verdict),
   *How sure we are* (confidence), *Is more digging worth it?* (ripeness) — separate cards, plain
   primary label, original term as a secondary mono label, each with a "what does this mean?" disclosure.
4. **Fairness mandate visible:** "What counts for it" gets the same card weight as "What counts
   against it", with the padlock/processor caveat written out.
5. **Status = shape + word + color**, never color alone. Demo mode stays honestly labeled.
6. **Accessibility floor:** visible labels; `aria-live="polite"` stage tracker and gate region;
   ≥ 44 px targets; 3 px focus rings; ≥ 4.5:1 for all text incl. secondary; 16 px body floor scaling
   to 21 px with every caption scaling along; skip link + landmarks; reduced-motion honored.
7. **Map onto the existing UDL** (`udl.json` → `/udl.css`): each direction is a token set (light + dark),
   so `/theme` keeps working and the wikis inherit the redesign.

## 3. The four directions

| | Personality | Memorable element | Type | Best for |
|---|---|---|---|---|
| **Plain Sight** | Civic clarity: paper white, black 2 px rules, one functional blue, no shadows | Verdict as an official **stamp** (thick rule + shape glyph); indicators as ruled rows | Verdana body+display (low-vision legibility), Consolas metadata | Low-vision / older readers; trust-as-institution |
| **Harbor** | Calm guardian: mist green, deep pine, soft 18 px cards, one shadow level | Verdict card with a quiet **harbor-light glow** behind a shield glyph; serif headline | Georgia display + Candara/Trebuchet body | Anxious first-time shoppers; the default recommendation |
| **Night Watch** | Focus console: blue-slate dark, signal teal, mono ids/timestamps, dashed ledger | **Pinned verdict pane** beside a streaming evidence ledger on desktop | Segoe UI + Cascadia Mono for data only | Evening use; evidence-first readers |
| **Pocket Shield** | Mobile companion: ultramarine, 22 px corners, pill CTAs, bottom tab bar | **Full-bleed shareable verdict card** (screenshot-able answer for a family member) | Segoe UI Variable Display/Text | One-handed phone use; quick checks |

All four ship light **and** dark token sets, a high-contrast variant, and three reading sizes.
Presets in the playground: Everyday shopper · Low-vision reader · Night researcher ·
Quick mobile check · Showcase front door.

## 4. Wave 2 — four directions borrowed from familiar languages (showcase)

Wave 1 explored tone; wave 2 explores **where the visual language comes from** — patterns users
already know before they arrive:

| | Borrows from | Verdict moment | Strongest for | Honest trade-off |
|---|---|---|---|---|
| **Crosswalk** | Traffic/pedestrian signals | 96 px signal disc wearing stop-octagon / caution-triangle / go-circle | Stress, low literacy, cognitive access | Austere; power users tap once for evidence |
| **The Fact Check** | Newsroom fact-checking | Five-tick rating meter + "our ruling" prose with numbered citations | Skeptics who want the work shown | Reads longer than it is |
| **Fraud Desk** | Banking fraud alerts | Critical severity banner + resolve actions ("Don't pay — block sender" / "It looks fine to me") | Acting fast on a live threat | Blue-bank familiarity can over-promise power |
| **Case File** | Detective dossiers | Rotated rubber stamp on a manila case card; clipped evidence cards | Sharing & brand memory | Theatrical; wrong note mid-panic |

Showcase recommendation: **Crosswalk** as the consumer default, **Fraud Desk**'s resolve pattern for
the gate and history, **The Fact Check** as the evidence view behind "See the reasons", **Case File**
for marketing/share surfaces. All four keep the §2 principles and map onto `udl.json`.

## 5. Status & next step

**Implemented on branch `feature/ui-redesign-accessibility`.** The chat-first direction (§6) shipped as `/app`:
Focus is the default view, with Classic and Report one tap away, a pinned indicator row, the report panel (a
bottom sheet on phones), reading sizes 16 / 18 / 20 px and the dark palette from `udl.json`. The site nav and
landing page point to it, `/check` and `/chat` redirect (307) there, and the old pages stay at `/check/classic`
and `/chat/classic`. The pytest, Playwright and node suites cover it, including no horizontal overflow at 1280,
1024, 768 and 390 px and a name and a 44 px target on every control.

Lighthouse scores: Accessibility 100 / Best Practices 100 on /app in Focus (desktop + mobile), Classic and
Report (finished answer), Chrome Lighthouse via DevTools, 2026-12-17; SEO 75–90 (no meta description).
`/app` has had a meta description since (not re-measured).

## 6. Wave 3 — chat-first (ChatGPT / Claude-style)

**Interactive preview:** [ui-redesign-chat-wave3.html](ui-redesign-chat-wave3.html)

Waves 1–2 restyled the existing form-and-report page. Wave 3 changes the layout itself: **every check
is a conversation**. The question, link, pasted message or screenshot is a user message. The staged
skill's progress, gates and verdict arrive as rich assistant messages. Users already know this shape
from ChatGPT and Claude, so it is the lowest-learning-curve option.

| Layout idea | Shape | Best for | Trade-off |
|---|---|---|---|
| **Classic thread** | History sidebar (New check, the four skills as "Start with", checks grouped by day with status glyphs) + centered 760 px thread + docked composer | Default for everyone | Long answers scroll the verdict away (pin it, or add a "Jump to answer" button) |
| **Thread + live report** | Claude artifacts-style 400 px Report panel (Summary · Evidence · Sources) that fills in live as the check runs: placeholder bars → findings → verdict | Evidence-first readers, sharing | Needs ≥ 1100 px; becomes a bottom sheet below that |
| **Focus** | No sidebar, 700 px column, visible composer label, large quick-reply buttons only | Anxious / older users, 18–20 px reading sizes | History sits behind the menu button |

Conversation moments, all shown in the preview with three scenarios (Jordans store ad = likely scam, USPS text = scam
caught by the quick scan, Etsy seller = looks legitimate):

- **New chat:** headline, centered composer with a visible label, four suggestion cards, a privacy line.
- **Checking:** a "Right now: …" sentence in an `aria-live` status, elapsed time and estimate, and a step list where
  each state has a shape and a word (✓ Done / spinner Working… / dashed ring Next or Asks you first). Send turns into Stop.
- **Your call:** early findings, "Leaning: … · not final yet", then three quick replies (Yes, dig deeper / No, wrap up now /
  Look at something specific…) with the time cost. Clicking one posts it as a user message.
- **Answer:** verdict (card, solid banner, or plain sentence), the three independent indicator cards, equal-weight
  for/against evidence with numbered citations, "What to do now", source pills, Read aloud / Share with family,
  and follow-up chips.

The eight-item nav collapses into the sidebar: Theme, Apps and Video move under Settings → More.
Presets: ChatGPT-like · Claude-like + report · Calm & large · Night researcher · Phone, one-handed.
Verified: 10 preset × moment × scenario renders, desktop and phone, light and dark, with no script errors.

### 6.1 Decision: Focus is the default; Classic and Report are user-selectable views

Every new user starts in **Focus**. A three-option **View** switcher (Focus · Classic · Report) sits in
the header next to Share. It shows icons plus labels, and icons with tooltips only when space is tight.
The same switcher is mirrored in Settings, and the choice is saved per user (localStorage for now,
the account later). On phones only Focus and Classic are offered, in the menu drawer; the report
opens as a bottom sheet. The playground's "Focus (default)" preset is the reference.

### 6.2 Confidence and ripeness throughout the conversation

The scales match the skills' rubrics (`app/content/prompts/system-prompt-*.md`). Each indicator
stays independent, with no combined score.

| | Confidence | Ripeness |
|---|---|---|
| Question | How well the evidence backs the finding | Would more research pay off? |
| Levels | Low / Medium / High | LOW / MEDIUM / HIGH |
| Visual | 3-segment meter with Low·Medium·High captions | 3-step segmented scale, active step filled in the accent color |
| Plain headline | the level word | "No, it's settled" / "Maybe, a loose end or two" / "Yes, likely to find more" |

- **Checking:** a "So far: these will change as we check" row inside the stage tracker. The verdict shows
  "Still forming"; confidence and ripeness carry a dashed SO FAR tag. Screen readers hear updates politely.
- **Your call:** **ripeness drives the recommendation.** HIGH → "Yes, dig deeper" (Recommended);
  MEDIUM → the same button tagged Optional; LOW → "No, wrap up now" (Recommended). Buttons come first,
  followed by the ripeness and confidence-so-far cards, including what digging could change ("could raise
  confidence to High").
- **Answer:** three cards with each level's one-line reason visible, a "Was Medium at your call" line when a
  level changed, and a note explaining why the three are scored separately. The Report view keeps a compact
  row in chat and the full cards in the panel.
- **Everywhere:** from the gate onward, the compact row is pinned under the header with "Jump to answer", so the
  answer can't scroll away. History items show "Sure: High · Dig more: Low", and any finished check with HIGH
  ripeness gets a **Re-check** badge.

Verified: 72 preset × moment × scenario renders (desktop and phone, light and dark): no script errors and
no horizontal overflow in the conversation column.
