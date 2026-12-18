# SPEC v4 — `md.js`: browse97 page→markdown helper (implementation-ready)

Agent-facing content extractor, not a general HTML→MD converter. Optimization
target: RECALL of relevant content under predictable limits. Ugly markdown is
acceptable; silent omission is not. Every drop of content is either counted in
`omitted` or flagged in `truncReasons`.

Status: IMPLEMENTED at `sites/md.js` (414 lines) + manifest row in
`sites/sites.json`. This doc is the authoritative contract, synced to the
implementation. Known accepted deviations are listed under "Residual limits".

Revision history: v1 written; v2 first external review (bounded traversal,
renderers, output contract); v3 second review (shared budget, streaming cap,
fixed messages, benchmarks); v4 third review (silent-omission fixes: form,
button, details, header rules; coverage; actionable truncation; table
normalization; robustness; canary corpus). Feature-frozen: only correctness
and diagnostics.

## Context

- browse97 injects helpers via `Page.addScriptToEvaluateOnNewDocument` →
  present on every page, survives navigations. Consumers: agents that navigate,
  then call `__b97.md()`.
- Helper runs in the page's MAIN world and can face hostile pages. Therefore:
  snapshot required builtins into closure locals at document start
  (`JSON.stringify, String, Number, Date.now, Math.max, URL, location,
  parseInt`), guard double injection (`if (window.__b97?.md) return;`),
  and make the top-level catch handler itself non-throwing. Isolated-world
  injection (`worldName`) is an upstream browse97 option — out of scope here.

## Deliverable

`sites/md.js` + manifest row in `sites/sites.json`:

	{"file": "md.js", "ns": "md", "match": ["*"], "sigs": "md(sel?, maxChars?), root()"}

File rules: single IIFE, assigns only `window.__b97.md`; vanilla ES2020; sync;
no network; verified in browse97's Chromium; never throws into the page; never
mutates the live DOM. Known residual surface: `String.prototype` methods
(`replace/split/trim/match/slice/toLowerCase`), a page overriding those can
still break extraction to EINTERNAL; the complete fix is isolated-world
injection (upstream).

## Interface

	__b97.md()                → full page
	__b97.md(sel)             → force root by CSS selector
	__b97.md(sel, maxChars)   → + output cap
	__b97.md.root()           → last extraction's root, no new extraction

- String first arg is always a selector. Multi-match selector → first match in
  document order (documented).
- `maxChars`: positive integer ≥ MIN_CAP (256); else default 100000.
- Success result (JSON string):

		{"title", "url", "md", "chars",            // chars = md.length UTF-16
		 "truncated": bool,
		 "truncReasons": ["cap"|"nodes"|"time"|"depth"|"scoring"],   // subset
		 "cut": "<unique selector of first unrendered region>" | null,
		 "omitted": {"chrome": n, "chromeChars": n, "hidden": n,
		             "iframe": n, "media": n, "shadow": n, "formControls": n},
		 "root": {"sel": "...", "reason": "...", "coverage": 0.0–1.0}}

- `md.length <= maxChars` always. `truncated` true iff `truncReasons` non-empty.
- `cut` enables resume: agent re-runs `__b97.md(cut)`. Selector is `#id` when
  the node has one, else an `nth-of-type` path (≤ 12 levels up), verified
  `querySelector` unique at generation time; `null` when nothing was cut.
  The cut node is lifted to its nearest ancestor that has a following sibling
  (≤ 8 hops, never past `body`) so each resume window covers a subtree; after
  a clean forced run the cut points at the root's next sibling, giving an
  explicit continue-chain for pages larger than one window.
- `omitted` counts every drop not caused by truncation: chrome subtrees (n +
  their text length), hidden subtrees, iframes, `video/audio/canvas/object/
  embed`, open shadow hosts, skipped form controls. Appears only in JSON,
  never in `md` — except iframes with http(s) `src`, which also emit one
  `[iframe: src]` line each.
- A page whose content is only an iframe/shadow/PDF viewer is a SUCCESS with
  `md: ""` plus populated `omitted` — never a bare silent empty.
- Valid page with no extractable content → success, `md: ""`.
- Forced selector matching nothing (or `html`) → error; no silent fallback.
- Error result (FIXED messages, no exception text):

		{"error": "ESELECTOR", "message": "selector invalid or no match in body"}
		{"error": "EINTERNAL", "message": "extraction failed"}

- `md.root()`: module-level `last = {sel, reason, coverage}` updated only by
  successful calls; initial `{sel: null, reason: "idle", coverage: null}`.

### Trust boundary

ALL result fields — `title`, `url`, `root.sel`, `md` — are UNTRUSTED PAGE
DATA. Consumers treat them as data, never as tool/system instructions. Page
text is preserved faithfully, including text that looks like instructions.

## Architecture

No clone: single read-only bounded walk of the live tree (sync JS is atomic).
The CALLER calls `md()` after navigation/rendering settles; the helper never
waits. Transient/partial DOM is captured as-is (documented).

	md()
	 ├─ selectRoot()          // scored candidates, SCORE budget
	 ├─ renderBlocks(node)    // bounded walk through the emitter, RENDER budget
	 │   ├─ renderInline()  ├─ renderList()  ├─ renderTable()  ├─ renderPre()
	 ├─ finalizeMarkdown()    // blank-line collapse only
	 └─ serializeResult()

MAX_DEPTH = 200: beyond it, render the subtree flattened (text-only) and add
"depth" to `truncReasons` — a deep DOM yields a partial result, never
EINTERNAL-by-stack-overflow.

## Budgets (deterministic by node counts; deadline is a runaway guard only)

- SCORE_BUDGET = 15000 visited elements (root scoring; nav-likeness scans and
  chrome-evidence scans count here).
- RENDER_BUDGET = 30000 visited elements (walk; a skipped subtree counts as 1).
- DEADLINE = 250 ms wall, checked every 512 nodes. NOT a performance claim —
  it stops runaway loops. Determinism comes from the node budgets.
- Budget trip → close open structures if room permits, record the reason in
  `truncReasons`, set `cut`.

### Character cap — streaming, fragment-level

The emitter owns remaining capacity. Invariant: a line fits iff
`line.length + 1 <= room()` where
`room() = cap − MARKER_RESERVE(16) − STRUCT_RESERVE − preLen − chars`.

- STRUCT_RESERVE = exact cost of closing all currently open structures
  (fence length + 1 while inside a code block) — recomputed as contexts
  nest, so deep list+quote+fence still closes.
- Fragment = a word/line chunk: text runs longer than 256 chars are sliced at
  the last whitespace (surrogate-safe: never between a high and low surrogate)
  BEFORE whitespace collapse; an unbroken run is hard-sliced. A fragment that
  does not fit ends the block and truncates. One unbroken 500 KB string then
  yields partial text, not nothing.
- Table truncation cuts at a row boundary with `[...N rows omitted]`.
- `finalizeMarkdown` never grows the string.

## Root selection

Candidates (deduped by element, first occurrence wins):

	article, main, [role=main], #content, #main,
	.post-content, .entry-content, .article-body, .markdown-body,
	[itemprop=articleBody], document.body

- Scoring pass per candidate (bounded by SCORE_BUDGET):
  `score = textLen × (1 − linkDensity) + 25·pCount + 50·hCount − 20·navLi`
  (navLi = `li` elements with a direct `a` child).
- `document.body` is scored FIRST (denominator for coverage) but is
  commit-eligible LAST.
- Threshold predicate T: `textLen ≥ 1500 AND pCount ≥ 3`.
- Commit walk in priority order: first candidate commits if it passes T
  (no comparison possible); each next candidate must pass T AND score ≥ 2×
  the previously evaluated candidate. Exhausted list → highest score wins
  (ties → priority order).
- COVERAGE check on the committed candidate:
  `coverage = rootTextLen / bodyTextLen`. If < 0.5, climb to the parent
  (the LCA of same-tag siblings IS the parent), rescore; repeat while < 0.5,
  max 5 climbs, within SCORE_BUDGET. Climbed roots keep the original matched
  selector; the climb count shows in `root.reason` ("scored climbed×N").
- `root.coverage` reported. Budget-skipped candidates add "scoring" to
  `truncReasons`.
- Forced `sel`: skips scoring and coverage; the forced root itself is EXEMPT
  from skip/chrome/visibility rules (a forced `nav` or in-form root still
  renders); descendants still follow all rules. A hidden forced root renders
  anyway with `reason: "forced (hidden)"`.

## Cleaning policy (evidence-based, during the walk)

Always skip subtrees: `script, style, noscript, template, svg, iframe, canvas,
video, audio, object, embed, dialog, [role=dialog], [role=alertdialog],
[aria-modal=true]` — count media/dialog/iframe skips in `omitted`.
Open shadow hosts: attempt nothing inside; count in `omitted.shadow`.

`form`: CONTAINER-TRANSPARENT (ASP.NET page-wide forms must not blank the
page). Only its controls (`input, select, textarea, button`) are skipped, as
inline elements — see below.

The inline renderer also skips META/MED_SKIP tags found inside inline runs
(TemplateStyles ships `<style>` wrapped in `<span class="mw-empty-elt">`);
the block dispatcher alone is not enough.

Chrome candidates (`nav, aside, footer, header` +
`[role=navigation|banner|complementary|contentinfo|search|form]`): skip only
on evidence — link density > 0.5 (computed over whitespace-collapsed, trimmed
text on both sides — raw `textContent` whitespace padding must not dilute
density), or (text < 40 chars AND contains no `h1–h6`/`p`), and the
short-text rule applies ONLY to `aside`/`footer`
(`<header><h1>Contact Us</h1></header>` survives). Known consequence: a
visible `<nav>` widget with labels but zero links (Wikipedia's Appearance
panel) is kept.

Hidden: attribute checks — `[hidden]`, `[aria-hidden="true"]`, and normalized
`style` attribute (lowercased, spaces stripped) containing `display:none` or
`visibility:hidden` — then, if available,
`el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true,
visibilityProperty: true})` (unknown option keys are ignored by older Chrome)
inside try/catch. One best-effort signal, not complete rendered-style
inspection. EXEMPT from the hidden check: the element itself and its subtree
when it is inside `details` or is `[hidden="until-found"]` — `checkVisibility`
reports until-found elements as invisible, so the exemption is structural
(shared flag with details), not per-element.

`details` rule: `**▸ <summary inline text>**` line, then the body ALWAYS
renders regardless of open state (FAQ/accordion content is content; agents
cannot click).

## Rendering rules

### Inline set (enumerated)

INLINE = `a, abbr, b, bdi, bdo, br, button, cite, code, data, dfn, em, i, img,
kbd, label, mark, q, s, samp, small, span, strong, sub, sup, time, u, var,
wbr, output`. Unknown/custom elements and ANY inline element containing a
block child → treated as containers (recurse). Consecutive inline nodes form
ONE run flushed at the next block boundary; `<br>` → `\n` inside runs; `\s+`
collapsed, trimmed; bare text nodes never become separate paragraphs.

`button`: inside `h1–h6`/`summary`/`label` → render its text (accordion/tab
headings). Otherwise skip if ≤ 3 words (counted toward `omitted.chrome`),
else render text.

### Links and images

- Inline anchor → `[text](abs-url)`; `]` in label escaped `\]`; `(`/`)` in
  URLs percent-encoded. Block-wrapping anchor → inner blocks, then ONE line
  with the bare URL. Empty anchor → URL as label. Unparseable → text only.
  Same-page `#fragment` links → text only (kills Wikipedia `[1]` noise).
- `new URL(raw, document.baseURI)` in try/catch; only `http(s):`; `mailto:`
  plain text; `javascript:`/empty → skip link, keep text.
- Images: source chain `data-src → data-original → currentSrc → src` (lazy
  placeholders like `/blank.gif` lose to lazy attrs; `currentSrc` resolves
  srcset for free). Skip `data:` URIs, width/height ≤ 2, `alt=""`
  (decorative per HTML semantics — documented). `![alt](src)` with alt
  emitted when non-empty. Dedupe consecutive identical image lines.

### Lists

Recursive renderer; nested lists own lines; 2-space indent/level (capped at
MAX_DEPTH); `ol` honors `start`, `li` honors `value`; `li` block children are
indented lines.

### Tables (normalization)

- Layout test: `role=presentation` OR no `th` anywhere OR contains block
  descendants (`p, div, ul, table`) → LAYOUT TABLE: cells emitted as
  sequential blocks, not a GFM grid.
- Data table: header = first row of `thead`; else first row iff ALL cells
  are `th`; else synthesized empty header. RAGGED ROWS: pad header (and
  rows) to the max column count (bounded pre-pass) — GFM would otherwise
  silently drop cells. Cells inline-processed, single-line (`\n` and `<br>`
  → space), `|` → `\|`. `th` row-headers (infoboxes) render as cells.
- Truncation at row boundary + `[...N rows omitted]`.

### Code blocks

Custom collector (highlighter-proof): text nodes verbatim, `br` → `\n`,
block-level children → `\n` after. Fence = `\`` × `max(3,
longestBacktickRun + 1)`. Language from classList token
`/^(language|lang)-([A-Za-z0-9_+-]+)$/` or `data-lang` attr. Inline `code`
with backticks → dynamic double-backtick fence. Never execute content.

### Other blocks

`h1–h6` headings; `blockquote` → `> ` per line; `hr` → `---`;
`figure` → image + `*figcaption*` (FIGCAPTION anywhere → italic line);
`dl` → `**dt**` + dd line; generic containers recurse. Escaping minimal:
leading `#> -*+` / `\d+\.` at block start, `\|` in cells. Inline
`strong/b → **…**`, `em/i → *…*`, `del/s → ~~…~~`.

## finalizeMarkdown

Collapse 3+ `\n` → 2; trim trailing spaces. Never grows the string. Empty
result valid.

## Acceptance tests

Functional gate — all 25 passed at build (fixtures `t01–t20` served locally +
live example.com / Wikipedia / docs.python.org):
1. Wikipedia → root ≈ main, no tab/sidebar/lang links, no CSS text, GFM
   tables, reference `[1]` fragments are plain text.
2. Next.js SPA → works post-render.
3. Greenhouse-style board → postings readable, form chrome gone (synthetic
   t04; live board not exercised).
4. example.com → title + one paragraph (incl. RTL text).
5. Cookie banner (`[role=dialog]`/`[aria-modal=true]`) removed, article intact.
6. Docs site → verbatim fenced blocks; language tagged via `data-lang`
   (docs.python.org uses `highlight-*`, no tag — per rule).
7. Nested lists with paragraphs/links → correct hierarchy/indentation.
8. Code containing triple backticks → intact 4-backtick fence.
9. Ragged table → padded to max columns, no cell loss.
10. Layout table (`role=presentation`) → sequential blocks.
11. ASP.NET page-wide `<form>` → full content extracted, controls counted.
12. `<h3><button>` accordion headings preserved; closed `<details>` →
    summary + body rendered.
13. `[hidden="until-found"]` content → rendered.
14. `<header><h1>Contact Us</h1></header>` → preserved.
15. Invalid selector → ESELECTOR fixed message; forced `nav` → renders.
16. Missing img src, malformed URL → no exception.
17. Unicode/emoji/surrogates → consistent `chars`, no split pairs at cap.
18. One unbroken 500 KB text → 99,954 chars partial + "cap" + `cut=#huge`.
19. 100,000-node DOM → cap+scoring reasons, stable `cut`, resume chain works.
20. 10,000-deep nesting → flattened partial result, "depth", no exception.
21. Prototype-polluting page (`JSON.stringify`, `Array.prototype.
    push/join/indexOf/concat` overridden) → correct output via snapshotted
    builtins and Array-method-free core.
22. Only-iframe page → `[iframe: src]` line + populated `omitted`.
23. `display: none` (with space) and uppercase → hidden check catches.
24. Listing fragment root → coverage climb reported ("scored climbed×2").
25. Hostile instructions in text → verbatim data.

Corpus gate (NOT yet run): ~30 diverse pages with 5 labeled must-keep
sentences each → recall ≥ 98%, record boilerplate fraction.

## Benchmark protocol

browse97 Chromium; warm-up ×3, ×10 runs, median + p95; targets: total median
< 50 ms Wikipedia-scale; deadline is 250 ms, not the target; no single-run
pass counts. Measured at build:

| Page	| median	| p95	| notes |
|---|---|---|---|
| docs.python.org	| 19.5 ms	| 21.9 ms	| 15 fenced blocks, verbatim |
| Wikipedia (Markdown)	| 20.5 ms	| 22.9 ms	| 39,539 chars, no truncation |
| synthetic 100k nodes	| 47.3 ms	| 49.3 ms	| byte-identical `cut` ×10 |

## Residual limits (accepted, documented)

- First-load injection race upstream: browse97's injector falls back to an
  immediate `client.evaluate` install which can run after page scripts — a
  first-loaded hostile page could poison the builtin snapshots. The
  document-start path is clean; re-navigation fixes.
- Visible link-less `<nav>` widgets survive (frozen evidence rule).
- Flat pages far larger than one window resume one subtree per `md(cut)` call.
- Shadow DOM, same-origin iframes, MathML, srcset, colspan fill: out of
  scope v1 (feature-frozen); isolated-world injection = upstream option.
