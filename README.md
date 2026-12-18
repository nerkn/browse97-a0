# browse97

[![A0 Lite Plugin](https://api.agent-zero.ai/lite/plugins/badge.svg?repo=nerkn/browse97-a0)](https://www.agent-zero.ai/p/lite/plugins/?repo=nerkn/browse97-a0)

Chrome browser automation for [A0 Lite](https://www.agent-zero.ai/p/lite/) — port of the pi coding-agent extension [browse97](https://github.com/nerkn/browse97-no-mcp-browser). One tool, dispatch by `action`. Control Chrome via Chrome DevTools Protocol (CDP) — open tabs, snapshot pages, click/type/hover/drag with real input, fill forms, upload files, evaluate JavaScript, auto-inject per-site helper scripts.

No external dependencies — pure Python standard library (own RFC6455 WebSocket client).

## Why

Agents should use the same browser a human uses — their own logged-in profile, the cookies, the sessions — and act on the user's behalf: `open` gives each session its own tab in the user's real Chrome, every action runs in that tab while the human keeps working around it, and `switchtab` can take over any tab already open. `click`/`type`/`drag` go through CDP input dispatch, so pages see real, `isTrusted` events — the same path as a physical mouse — which is what logged-in, React-controlled sites demand.

Sites are learned once, not per session: `sites/` holds per-site helper scripts auto-injected on matching pages (form fillers, cookie-banner dismissers, Facebook/WhatsApp drivers), so an agent doesn't rediscover a common site's DOM from scratch every time.

## Why one tool

v1 registered 9 tools lazily via `setActiveTools` on first use — the tools array changed mid-session, invalidating the provider prompt cache for the whole conversation. v2 registers everything up front; the request prefix is frozen from request #1.

## Setup

Launch Chrome with remote debugging:

```bash
google-chrome-stable --remote-debugging-port=9222 --no-first-run --user-data-dir=data/chrome-profile &
```

Chrome auto-launches with these flags if port 9222 is closed when `open` runs. Custom port via `BROWSE97_PORT`.

## Install

```bash
a0lite plugins install nerkn/browse97-a0
```

Or copy this folder into `~/.a0lite/config/.a0lite/plugins/nerkn/browse97_a0/`. `/plugins` turns it on or off; changes apply after reload.

## One Tool

`browse97 { action, ...params }`

| Action | Params | Description |
|---|---|---|
| `open` | `url` | New tab owned by this session. Call first. |
| `navigate` | `url`, `acceptDialog?` | Navigate owned tab |
| `snapshot` | `container?`, `filter?`, `allowWhole?` | List interactive elements |
| `click` | `target` or `x`,`y`; `js?`, `acceptDialog?` | Real mouse click by CSS selector, visible text, or viewport coordinates. `js: true` = synthetic `el.click()` |
| `pressKey` | `key`, `acceptDialog?` | Real key press: `Enter`, `Tab`, `Escape`, `ArrowDown`, `Ctrl+a`, `Shift+Tab`, `A` |
| `type` | `text`, `acceptDialog?` | Real typing into the focused element (key events per character) |
| `hover` | `target` or `x`,`y` | Real mouse move over an element or point |
| `drag` | `target`, `to` or `dx`,`dy` | Real press-move-release to an element or by distance (px) |
| `fill` | `fields` | Fill multiple fields by fuzzy name/id/placeholder/label match |
| `upload` | `selector`, `file`, `mode?`, `url?`, `field?`, `fields?`, `method?` | File upload (blob injection, or `mode=fetch` POST) |
| `eval` | `expression`, `allowWhole?`, `acceptDialog?` | Evaluate JS in page context |
| `evalfile` | `file` | Evaluate JS from a local file in page |
| `wait` | `target`, `timeout?` | Poll for element/text |
| `alltabs` | — | List open tabs |
| `switchtab` | `id` | Connect to tab by id |

## Usage Examples

```
Open google.com and search:
  → browse97({action:"open", url:"https://google.com"})
  → browse97({action:"snapshot", filter:"input,button"})
  → browse97({action:"fill", fields:{q:"pi coding agent"}})
  → browse97({action:"click", target:"Google Search"})

Fill a job application form:
  → browse97({action:"open", url:"https://apply.example.com"})
  → browse97({action:"snapshot", container:".application-form"})
  → browse97({action:"eval", expression:"__b97.form.cookieBanner()"})
  → browse97({action:"fill", fields:{first_name:"Erkin", last_name:"Tek", email:"me@example.com"}})
  → browse97({action:"upload", selector:"#cv", file:"assets/CV.pdf"})
  → browse97({action:"click", target:"Submit"})
  → browse97({action:"pressKey", key:"Enter"})

Log in with real typing (for React-controlled forms that reject synthetic input):
  → browse97({action:"click", target:"Email"})
  → browse97({action:"type", text:"me@example.com"})
  → browse97({action:"pressKey", key:"Tab"})
  → browse97({action:"type", text:"secret"})

Hover a menu, then drag a slider 80px right:
  → browse97({action:"hover", target:"nav .account"})
  → browse97({action:"drag", target:".slider-handle", dx:80, dy:0})

Extract data from a page:
  → browse97({action:"eval", expression:"[...document.querySelectorAll('.job-card')].map(c => c.textContent.trim()).join('\\n')"})

Connect to an already-open tab:
  → browse97({action:"alltabs"})
  → browse97({action:"switchtab", id:"ABC123"})
```

## Site Helpers (auto-injection)

Pages matching `sites/sites.json` get helper namespaces injected before page scripts run:

```json
{"file": "facebook.js", "ns": "fb", "match": ["facebook.com"], "onload": "__b97.fb.whoami()", "sigs": "whoami(), scrollFeed(n), postText(limit)"}
```

- Domain-suffix matching on hostname; `["*"]` = every page
- Injected via `Page.addScriptToEvaluateOnNewDocument` on every (re)connect + once for the current document — survives navigations
- Fail-soft: a broken helper logs `console.warn("[b97:ns]", ...)` and never breaks the page
- `open`/`navigate`/`switchtab` results append a discovery line — full signatures (`Site helpers: __b97.fb {scrollFeed(n), postText(limit)}`) only on first contact, after context compaction (`session_compact` → re-inject, also via `before_agent_start` if no browse97 call follows), or when the namespace set changes; suppressed when unchanged (context-friendly)
- Call via eval: `__b97.fb.scrollFeed(3)`
- `onload` (optional): expression evaluated after injection (retried up to 10×500ms until the page is ready); its string result is stored in `__b97.__report` and appended as a short `Site report [ns]: {...}` line to `open`/`navigate`/`switchtab`/`click` results — only when it changed (e.g. FB active identity / profile switch), so it costs no context otherwise. `__b97.awaitReport(ms)` resolves when pending onload runs finish
- `BROWSE97_SITES_DIR` overrides the sites directory (per-project helper sets)

Bundled: `__b97.detect` (page probe), `__b97.md` (page → markdown: `md(sel?, maxChars?)`, `md.root()`, truncation diagnostics + resumeable `cut` — full contract in `docs/md-spec.md`), `__b97.form` (react/vue/tom selects, checkboxes, cookie banners), `__b97.fb` (Facebook identity `whoami()` + feed), `__b97.wa` (WhatsApp Web: `listChats`, `searchContacts`, `getChatMessages`, `getContactMessages`, `sendMessage` — internal send with UI-compose fallback; opens closed chats via search, Escape back to listing after send, confirms send via message store before reporting success — reads internal Store via `window.require`, fails soft on WA updates).

## Ownership Model

- `open` creates a **new tab** → your session owns it
- All actions operate on the owned tab; `switchtab` retargets
- Tab stays open in Chrome after session ends
- Each session gets its own tab — safe for multi-project use

## Real Input

`click`, `pressKey`, `type`, `hover` and `drag` go through CDP `Input.dispatchMouseEvent` / `Input.dispatchKeyEvent`, so pages receive real events (`isTrusted: true`) — the same path as a physical mouse and keyboard. They work in background (hidden) tabs too. `fill` stays synthetic (value setter + `input`/`change` events) and remains the fastest way to fill plain fields.

- Clicking focuses the element: `click` a field, then `type`.
- A target whose centre is covered by another element is refused with the covering element named — dismiss the overlay first, or pass `js: true` for a synthetic click.
- `drag` is mouse-based (press, move, release). Native HTML5 drag-and-drop (`draggable="true"`) is not driven by it.

## Native Dialogs

`alert` / `confirm` / `prompt` / leave-page (beforeunload) dialogs block the page's JS until answered. browse97 answers them automatically:

- Default: **dismissed** (confirm returns `false`, prompt returns `null`, leave-page is cancelled).
- `acceptDialog: true` on an action accepts a dialog opened during that action.
- `navigate` accepts leave-page prompts by default (the navigation is the intent).
- Every answered dialog is reported in the result: `Dismissed confirm dialog: "Are you sure?"`.

## Target Matching

- `target` starting with `.` `#` `[` `(` or containing `>` `+` `~` `*` → CSS selector (pierces open shadow DOM)
- Otherwise text, matched case-insensitively on the element's own text, then `aria-label`, `title`, `alt`, `placeholder`, `value`; exact matches win, then the shortest substring match; clickable elements (button, link, input, label, `[role=button|option|menuitem|tab]`, `[onclick]`, `[tabindex]`) win over plain text. Open shadow roots are searched.
- Elements are scrolled into view; invisible elements are skipped.

## fill Fuzzy Matching

Field keys are matched case-insensitively against: `name`, `id`, `placeholder`, `aria-label`, associated `<label>` text.

## File Upload

Default mode injects the file as a blob into `<input type=file>` + fires events (`DOM.setFileInputFiles` doesn't work over CDP on HTTPS pages). Blob files don't survive native form submission — use `mode: "fetch"` to POST FormData directly to the endpoint, or eval a `FormData` + `fetch()` snippet.

## Truncation

`snapshot`/`eval`/`evalfile` results truncate at **5000 characters** unless `allowWhole: true`. The truncation notice suggests how to scope.

## Environment

| Var | Default | Purpose |
|---|---|---|
| `BROWSE97_PORT` | `9222` | Chrome debugging port |
| `BROWSE97_CHROME` | `google-chrome-stable` | Chrome binary |
| `BROWSE97_USER_DIR` | `~/.browse97-chrome` | Chrome profile |
| `BROWSE97_DISPLAY` | inherited | X display for auto-launched Chrome |
| `BROWSE97_XEPHYR_SCREEN` | — | e.g. `1280x800` to isolate in nested Xephyr |
| `BROWSE97_SITES_DIR` | `<ext>/sites` | Helper scripts + manifest dir |

## License

MIT
