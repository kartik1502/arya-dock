# PhoneBox Reverse-Engineering & Arya Dock Porting Blueprint

Status: research complete, porting not started
Date: 2026-12-20
Source snapshot: `E:/phonebox` at commit `de505ff0` ("Panel: remember a closed outdated-WebView notice on the device (#2107) (#2118)")
Target snapshot: `E:/arya-dock` on `main` at commit `bc7f8d9`, with existing uncommitted Windows work preserved

Companion inventory: [`phonebox-widget-catalog.md`](./phonebox-widget-catalog.md) (all 167 widgets and 36 templates).

---

## 1. Purpose, scope and method

The request was to reverse engineer PhoneBox "so that we can bring all its features and design to the arya-dock." This document is the porting contract: what PhoneBox is, how it is built, what Arya Dock already has, what can be ported directly, what needs re-implementation on Node/browser, and in what order to do it without destabilizing Arya Dock.

PhoneBox is source-available, so this is a source-repository architecture analysis rather than binary reverse engineering (REA is not the right tool here). Evidence used:

- PhoneBox product docs: `README.md`, `GUIDE.md`, `DEVELOPMENT.md`, `APPEARANCE.md`, `CONTROL-DECK.md`, `SETTINGS-REDESIGN.md`, `PLUGINS-DESIGN.md`, `FULL-SYSTEM-AUDIT.md`.
- PhoneBox panel source: `android/app/src/main/assets/www/main.js`, `grid.js`, `registry.js`, `appearance.js`, `appearance.css`, `style.css`, `widgets/*.js`, theme stylesheets.
- PhoneBox editor/agent: `agent/PhoneBox.Agent/settings.html`, `widgets.json`, `templates.json`, `config.default.json`, and the C# file inventory.
- PhoneBox demo: `python tools/demo-server.py`, inspected at `http://127.0.0.1:8790/panel/` (780×360) and `/settings/` (1440×1000) with Playwright, plus `docs/screenshots/`.
- Arya Dock docs and source: `README.md`, `DESIGN.md`, `AGENTS.md`, `BACKLOG.md`, `server.js`, `lib/*.js`, `platform/*.js`, `public/*`, `test/*.js`, `docs/*`.
- Baseline checks run in Arya Dock before any change: `npm test` → **142 tests, 142 passed, 0 failed**; `npm run lint` → **40 JavaScript files validated**.

No PhoneBox or Arya Dock files were modified by this study. Only documentation was added under `docs/research/`.

### Boundaries

- PhoneBox's live services (Spotify, OBS, Discord, printers, NAS, AI providers, Android USB/Wi-Fi transport) were not exercised; integration behavior is taken from source and docs.
- The PhoneBox demo was inspected for design and UX only, using made-up data.
- Reticle verification is not applicable to documentation-only changes. Any user-visible Arya Dock port must follow `AGENTS.md` and produce a Reticle verdict (or explicitly report that Reticle could not run).

---

## 2. Executive summary

1. **PhoneBox is two products in one.** It is a data-driven phone/tablet dashboard with a visual layout editor (167 widgets, 36 templates, scoped theming) *and* a large desktop automation platform (.NET 10 agent, 277 C# files, native audio/OS integrations, rules, webhooks, AI approval prompts, plugins). Porting only the look would miss most of the product; porting only the backend would miss the reason people use it.
2. **The portable core is small and clean.** The panel is plain ES modules with one widget contract: `W[type] = { needs, bare?, create(box, ctx) → { update(kind), destroy() } }`, a 12×6 responsive grid, and a catalog/option schema in JSON. This architecture can be reproduced in Arya Dock's no-build Node + vanilla JS stack.
3. **Arya Dock already has strengths PhoneBox lacks or treats differently.** It has a hardened auth/role model (operator vs editor), schema-validated config with atomic writes and backups, first-class workspaces, folder sub-decks, per-client navigation, active-window auto-switching, onboarding/preset detection, and import/export. These should be kept, not replaced.
4. **Do not replace Arya Dock's tactile keypad.** The cockpit keypad is Arya Dock's identity and its existing pages/buttons/folders are already mature. The lowest-risk target model is **two page kinds in the same workspace**: existing `keypad` pages stay untouched, and new PhoneBox-style `canvas` pages use a coordinate widget grid. Both share workspaces, navigation, auth, and persistence.
5. **The first vertical slice should prove the whole pipeline, not chase widget count.** Recommended Phase 1: additive schema support for canvas pages, widget registry/runtime, a desktop "Studio" layout editor with live preview, core appearance tokens/presets, page templates, and ~8–10 dependency-free widgets (clock, label, note, checklist, counter, countdown, stat tile, shortcut grid, big button, basic chart). Keep all existing keypad behavior and tests green.
6. **Host data is the second big milestone.** Build one server-side data hub with capability-gated collectors and active-page subscriptions, delivered over the existing WebSocket. Linux first (Arya Dock's stated platform), Windows behind the in-progress adapter, external tools optional and explicit.
7. **Late phases are genuinely large.** Control Deck (65 widgets), AI quotas/sessions/approvals, and external integrations depend on host-native APIs or external accounts. They are port-able, but should be capability-gated, fixture-tested, and scheduled after the canvas/runtime/editor foundation is stable.
8. **Some features are not purely portable.** Android-only behavior (torch, installed-app launching, phone media, native screen capture, USB reverse proxy, AOD/brightness) needs browser-API equivalents, an optional native wrapper, or should be marked out of scope. .NET-only APIs need Linux equivalents (CLI/system interfaces) or optional helper binaries.

---

## 3. PhoneBox system model

### 3.1 Topology

```mermaid
flowchart LR
  subgraph Phone["Android / browser panel"]
    UI["Panel UI (ES modules)<br/>main.js + widgets/*.js"] -->|"/agent/*"| Proxy["Native proxy (ADB reverse / pinned HTTPS)"]
    UI -->|public APIs| Web["Open-Meteo, Frankfurter, CoinGecko, HN, ..."]
  end
  subgraph Host["Windows / Linux / macOS"]
    Agent["PhoneBox.Agent (.NET 10)"]
    Settings["Settings & layout editor<br/>settings.html"]
    Agent --- Sys["OS, GPU, audio, media,<br/>processes, AI sessions, quotas"]
    Agent --- Services["Rules, webhooks, plugins,<br/>integrations, hooks"]
  end
  Proxy -->|SSE /api/stream + polling fallback| Agent
  Settings -->|local HTTP :8765| Agent
  Hooks["Scripts, CI, Home Assistant, MQTT"] -->|scoped webhooks| Agent
  Demo["tools/demo-server.py + tools/pages/demo.js"] -.->|same panel source| UI
```

- The panel is plain ES modules, no bundler, no framework: `main.js` (348 KB, 5,784 lines), `style.css` (316 KB), `appearance.js`, `registry.js`, `grid.js`, theme CSS files, and 45 files in `widgets/`.
- A separate desktop editor (`agent/PhoneBox.Agent/settings.html`, currently 813 KB / 10,648 lines in one file) edits the same `config.json` the agent serves to the panel.
- The Android app proxies `/agent/*` over ADB reverse (USB) or pinned HTTPS over Wi-Fi/Tailscale. The panel never talks to the PC directly for agent data.
- Browser PWA-style panel support exists (`browser.js`), and the web demo runs the exact panel source with simulated data (`tools/pages/demo.js`). This demoability is a major reason PhoneBox is easy to iterate on and should be copied.

### 3.2 Panel runtime and widget contract

Core pieces:

| Module | Responsibility |
|---|---|
| `registry.js` | `W[type]` registry; resolves plugin type `plugin:<plugin>:<widget>`. |
| `grid.js` | 12×6 phone grid; tablet rows up to 18 based on aspect; portrait auto-pack into 6 columns (or 12 on tablet); optional explicit `upright` positions; `landscapeHidden`. |
| `main.js` | Config, data store `D`, polling + SSE events, timers, page build/lifecycle, data fan-out, navigation, shortcuts, media, approvals, night/AOD, notifications, i18n, preview mode. |
| `widgets/*.js` | Self-registering widget definitions; all DOM creation and widget-specific interaction. |
| `appearance.js` / `appearance.css` | Scoped appearance resolution (global → page → widget) and token application. |
| `theme-*.css` | Terminal, Instrument, Neumorphism, Depth themes layered over base CSS variables. |

The widget contract (see `registry.js` and `widgets/basic.js`):

```js
W.clock = {
  bare: true,                       // optional: no card surface
  needs: ['tick', 'state', 'weather', 'quotas', 'work'],
  create(box, ctx) {                // ctx: { page, w, o, box, appearance, at, reflow, attention }
    return {
      needs: [...],                 // optional narrower override based on options
      update(kind) { /* render from shared D when data changes */ },
      destroy() { /* cleanup listeners/timers */ },
    };
  },
};
```

Key properties of this design:

- **Needs-driven updates.** Data kinds currently include `tick`, `fast` (4 Hz, dropped to e-ink cadence when enabled), `state`, `weather`, `quotas`, `work`, `procs`, `push`, `notes`, plus widget-specific fetches.
- **Active-page focus.** `emit(kind)` updates widgets on the current page and its immediate neighbours; other pages are marked dirty and catch up when navigated to via `setActive()`. Widgets marked `always` still receive `tick` off-screen so timers/pomodoros fire.
- **Server sampling is also focus-gated.** Timers check `anyNeeds('quotas')`, `anyNeeds('work')`, `pageOf('procs')`, etc., so the agent only samples what a visible page needs.
- **Rebuild on layout change.** `buildLayout()` keys on config/pages/display/theme/i18n/viewport; on change it calls `destroy()`, clears the pager, and recreates every page/widget. Within a page, `reflowPage()` lets widgets respond to size changes.
- **Composite widget.** `stack` (Smart Stack) instantiates up to 12 child widgets inside one grid tile, with rotation, swipe, pause, and "attention only" cards.
- **Sandboxed custom content.** Custom HTML runs in `srcdoc` iframe with `sandbox="allow-scripts"`, a per-frame token, and a narrow `window.phonebox` API (`on`, `data`, `run`, `goto`, `attention`); URL widgets run in their own origin with no panel access.
- **Live preview.** The editor's embedded panel posts `phonebox-preview` messages with unsaved config and renders with night/idle disabled.

### 3.3 Layout model

- Base grid: 12 columns × 6 rows, coordinates measured from the left/top, widget sizes in cells.
- Widgets save `{ id, type, x, y, w, h, options, appearance?, upright?, landscapeHidden? }`.
- Tablet rows grow from aspect ratio up to 18 rows; widgets that start outside a smaller grid are simply not placed.
- Portrait: either explicit `upright` placements (6×12 grid, page flag `upright: true`) or automatic packing in reading order into 6 columns (12 on a tablet with more rows), preserving approximate area when a wide widget is narrowed.
- `Smart Stack` composes multiple widgets into one tile; `pagebuttons` and `shortcuts` bring keypad-like interaction into canvas pages.

### 3.4 Data transport, state and events

- **Live stream:** one server-sent-events stream (`/api/stream`) carries page switches, notifications, permission prompts and refresh events.
- **Polling fallback:** `/api/state` every ~1 s when no stream or an event replay is pending; exponential backoff up to 10 s on failures.
- **Event replay and dedupe:** each event has a sequence number; the client tracks `evSeq`, replays from `?ev=0` after agent restart, holds live events during replay, and orders/dedupes them.
- **State snapshot:** `D.state` (`pc`, `audio`, `media`, `ping`, etc.), `D.quotas`, `D.work`, `D.procs`, `D.push`, `D.weather`, `D.calendar`, `D.notes`; history ring buffers (`hist`, 90 samples) advance once per `pc.seq`.
- **Approvals:** dedicated approval store and overlay for AI-agent permission prompts (Allow / Always / Deny / custom answer, countdown, risk display), polled every 5 s and pushed via events.
- **Idle/visibility awareness:** `idle()` suspends polling and ticks when night screen/AOD is up or panel hidden; timers are skipped while hidden.
- **Public-data fallback:** weather/rates/crypto/HN are fetched directly by the panel; if that fails over USB, a proxy endpoint on the agent retries allowed HTTPS feeds.

### 3.5 Configuration and persistence

- `config.default.json` has 66 top-level sections: display, weather, night, shortcuts, pages, rules, charge, device/USB/Wi-Fi, and per-integration config blocks (AI tools, media, Home Assistant, MQTT, printers, NAS, Jellyfin, mail, Trello, Gitea, Steam, websites, Slack, Discord, Obsidian/Hermes, etc.).
- Default install ships 9 page entries referencing templates: 7 enabled (`home`, `ai`, `work`, `system`, `procs`, `deck`, `music`) and 2 disabled (`focus`, `world`). Pages can also come from `templates.json` (`{ "template": "home" }`) or inline widgets.
- `pages[]` contain `{ id, title, icon, enabled, widgets[], appearance?, photoBg?, upright?, ... }`.
- `display` holds display behavior (themes, font, e-ink, no shadows, widget fill, page bar/side, swipe, ring pages, idle return, night, pixel shift, custom font weights, wallpaper, standby/rotation, etc.) and `display.appearance` holds global appearance overrides.
- Per-device pages: a phone id can select which pages it sees and its home page.
- Appearance overrides are optional at `display.appearance`, `pages[].appearance`, and `pages[].widgets[].appearance`, so existing layouts keep their original look.
- Rules, shortcuts, plugins, and integration credentials live in the same config/adjacent secret files; config is managed by the agent and edited by `settings.html`.

### 3.6 Settings and layout-editor UX

Current structure (from markup and `SETTINGS-REDESIGN.md`):

- Six top sections: **Pages**, **Shortcuts**, **Rules**, **General**, **Webhooks**, **Advanced**.
- A left index groups settings into areas (Layout, Widgets & data, Connections, Device, AI agents, System, plus "All sections"), with a **Filter settings** box and one-entry-open-at-a-time focus (`#s/<area>/<slug>`). Entries show their current value while closed.
- **Pages editor:**
  - Page tabs with `Shown`/home state, add/duplicate/clear/replace-from-template/delete, export/import.
  - Compact page bar + collapsible **Page settings** (photo background, appearance, back-home timing, move earlier/later) — redesigned in stage 3 to bring the canvas into the first screen.
  - Canvas with phone/tablet/wide/upright views; drag to move (cell snapping), corner resize, drop-on-same-size swap; numeric inspector (x, y, w, h), options, duplicate/remove; page-specific options.
  - Widget palette with search, category chips, recent, size labels, keyboard navigation (stage 1); needs/setup badges were planned but are not in the current snapshot.
  - **Live preview** renders unsaved config in the real panel via postMessage; preview does not save.
- **First-run guide** (stage 2) walks through USB/Wi-Fi connection, look/template selection, and setup.
- **Known gaps in PhoneBox's own plan (stages 4–6 not built):**
  - No undo/redo; only Revert-all. No multi-select. Canvas not keyboard-operable. Palette drag-to-canvas is a trap: entries are draggable but only Smart Stack targets accept drops; click-to-add places in the first free cell.
  - Catalog entries lack `needs`, `setup`, `keywords`, `group`; search is substring/word based without "what does it need" hints.
  - `changed()` compares whole JSON strings at ~190 call sites; adding undo needs care.
  - `settings.html` is a single 813 KB file with ~251 top-level functions; maintainability is a warning for Arya Dock to split the editor into modules from day one.

### 3.7 Appearance and visual design

PhoneBox's design is a dark, low-chrome tablet dashboard (`--bg: #06080b`, glassy cards `rgba(255,255,255,.045)`, thin lines `rgba(255,255,255,.08)`, text `#eef2f6`, muted `#8a94a3`, per-metric accent colors, ambient glow behind pages, 8 px grid gap, 14/10/17 px page padding). Unlike Arya Dock's cockpit/keycap identity, PhoneBox is widget-card-first and theme-heavy.

**Scoped appearance object** (resolved by `appearance.js` at global → page → widget layers):

| Key | Range / values | Scope |
|---|---|---|
| `style` | `default` (Original), `cards`, `flat`, `borderless` (Content only), `seamless`, `glass` | Global, page, widget |
| `font` | `default`, `sans`, `rounded`, `condensed`, `serif`, `mono`, `custom` | Global, page, widget |
| `fontScale` | 50–200% | Global, page, widget |
| `radius` | 0–32 px | Global, page, widget |
| `gap` | 0–24 px | Global, page (ignored on widget) |
| `padding` | 0–24 px | Global, page, widget |
| `pagePadding` | 0–32 px | Global, page |
| `border`, `shadow` | boolean / inherit | Global, page, widget |
| `textColor`, `elementColor`, `controlColor`, `sliderColor` + `controlFill`, `sliderFill` | hex / 0–100% | Global, page, widget |

- **Presets:** Original, Rounded cards (18 px radius, 12 px spacing/padding, border on, shadow off), Flat surfaces, Content only (transparent, square), Seamless panel (0 gap, square, 12 px padding, border on), Glass (translucent card, rim, top sheen, soft shadow, 20 px radius, 10 px gap/padding, colorful static mesh behind pages with glass widgets, no live backdrop blur for performance).
- **Themes:** dark default; `amoled` (true black), `midnight`, `warm`, `graphite`; quiet themes `umber`, `slate`, `paper` (light palette with White-theme rules); showcase themes **Terminal** (phosphor green, bundled monospace fonts, scanlines, block bars, prompt glyphs), **Instrument**, **Neumorphism** (raised/recessed graphite relief), **Depth** (frosted layers, lit room, two depth levels, page-transition step-back).
- **Album-art tint:** off / subtle / vivid / immersive; palette derived from cover art, contrast-clamped (4.5:1), fades in over ~1 s, disabled with e-ink/night/reduced motion.
- **Wallpaper and page backgrounds:** global wallpaper (JPEG/PNG/WEBP ≤4 MB) with dim/blur and crop/zoom; per-page `photoBg` from photo slideshow or a page-specific image with dim/blur/crop.
- **Device-aware modes:** e-ink mode (5 s refresh, no shadows/glow/scanlines, list fallbacks), reduced motion, safe graphics mode, OLED pixel shift / idle dim, night screen & AOD, light/dark system theme following.
- **Typography:** panel font choice (system/rounded/serif/mono) + per-widget font/font scale + optional uploaded custom font with variable-weight mapping.
- **Icons:** inline SVG icon set in `main.js` plus emoji fallback; per-widget keys/shortcut icons and custom cover images.

### 3.8 Widget catalog and templates

At this snapshot: **167 widgets**, **36 templates**, **479 options**, **8 categories** (full table in the companion catalog doc):

| Category | Widgets | Portability note |
|---|---:|---|
| Control Deck | 65 | Heaviest native/OS dependency (audio sessions, OBS, Spotify, window/power controls, input injection). |
| Computer | 35 | Mostly host telemetry/media/processes (Node/platform adapters feasible); several input/voice/screen widgets need native or browser support. |
| Web & data | 24 | Mostly HTTP/public APIs or agent-side integration (weather feeds, Home Assistant, MQTT, printers, NAS, Jellyfin, mail, feeds, finance, custom HTML, push, notifications). |
| Time | 15 | Mostly client-side; calendar/alarm/prayer/focus history depend on data or platform. |
| Personal | 12 | Notes/checklists/counters/quotes are client-local; phone apps/battery/photo frame/computers depend on browser or server. |
| AI & code | 9 | Requires hooking local AI tools/providers (quotas, sessions, approvals, GitHub/Gitea, llama-swap, CodexBar, Hermes). |
| Weather & sky | 5 | Public APIs; easy early port after runtime exists. |
| Layout | 2 | Smart Stack and Page buttons; foundational composites. |

Templates cover single-purpose pages (Home, System, Music, Focus, Clock, Feeds, Markets, Daily, Status, Nightstand, Planner, Automation, DevOps, Deep work, Weather, TrueNAS, …) and Control Deck starters (Audio deck, Streaming deck, Meeting deck, Development deck, Music deck, Computer controls, …). Each is `{ id, title, icon, desc, widgets[] }` with the same widget/placement schema the editor uses.

**Plugin system (stage 1, declarative):** a plugin is a folder with strict `plugin.json` (api 1, id, semver, permissions `reads.push` and `reads.state` from a fixed vocabulary `pc`, `audio`, `ping`, `media`), static HTML/CSS/JS widgets served as `plugin:<id>:<widget>`, sandboxed, no network, no exec, no secrets, no shortcuts. It reuses the catalog, option schema, push API and MQTT; the phone/panel and agent refuse unsupported manifests. This is a good model for Arya Dock to adopt only after its own widget contract is stable.

### 3.9 Backend agent and integration surface

The `PhoneBox.Agent` is a .NET 10 app (277 C# files; Windows + portable TFM). Major subsystems visible in source/docs:

- **Transport/device:** ADB auto-connect/reverse, USB trust, Wi-Fi/Tailscale HTTPS, pairing, device registry, battery reports, app install/update, phone proxy header rules.
- **Host telemetry:** CPU/GPU/RAM/disk/network/ping, temperatures, power, fans, clocks, GPU details, per-process list and kill, battery devices (Logitech/Razer/Corsair/Sonix/VGN/Linux receivers), process/network sampling gated by what pages need.
- **Media and audio:** now playing (Windows media session, Linux MPRIS via D-Bus/CLI helpers), Spotify (PKCE, queue/library/playlists), volume/mute, spectrum capture, radio/soundboard, audio profiles, per-app mixer (Windows Core Audio, Linux `pactl`/PipeWire), microphone selection/mute, push-to-talk, ducking, emergency mute, app routing (SoundVolumeView on Windows, `pactl` on Linux), Voicemeeter, MIDI/OSC, PC-audio streaming, sleep timer.
- **Control Deck:** OBS via obs-websocket (scenes/inputs/recording/streaming/replay/virtual camera), brightness/display profiles, power plans, lock/sleep/power actions with opt-in and hold nonces, virtual desktops/window layouts, app dock/hotkeys/macro pad/snippets/presentation, task runner/dev servers/services/workflows, meeting/Discord controls, Docker/Podman.
- **AI & code:** session tracking and permission approvals for Claude Code, Codex, Cursor, OpenCode, Antigravity, Pi, Gentle Shell, zcode, MiniMax Code, Command Code, Hermes, Cline, Kiro, etc.; quota providers; GitHub/Gitea review inboxes; llama-swap; CodexBar; Hermes office; hook installation.
- **Rules engine:** `RuleEngine.cs` (42 KB) evaluates when/then rules with compound groups (AND/OR/NOT, depth ≤3, ≤20 conditions), hold, rest/cooldown, schedule days/hours, priorities, countdown page switches, release thresholds, "while active" undo, and human-readable rule sentences. Conditions cover AI sessions, media, running/foreground apps, mic/camera use, calendar, OBS, CPU/temperature, phone battery, idle, time windows, pushed values, quotas, GitHub reviews, device battery/network, schedules.
- **Webhooks/push store:** localhost endpoints for push values (with TTL), notifications, page switches, demo `ask`; scoped webhook key for Wi-Fi/Tailscale on HTTPS :8766; body/size/type hardening.
- **External integrations:** Discord (voice channel, soundboard, chat via local app), Slack, Mail (IMAP counts), Trello, Gitea, TrueNAS, Jellyfin, Klipper/Moonraker, OctoPrint, Bambu Lab (MQTT/camera), Home Assistant (entities, dashboards, voice), MQTT, Steam, news feeds/OPML, websites status, weather/air/exchange/crypto/HN, cameras (RTSP via ffmpeg, screen/browser-tab capture and control), photo frame (folder/Immich), WorkBuddy, Obsidian/Hermes.
- **Editor/catalog services:** `widgets.json` catalog, templates, appearance config, uploads (wallpaper/page pictures/icons/fonts/audio), device pages, import/export, translations, plugin store/package validation.
- **Security posture:** loopback-only local API by default, account-scoped restrictions on Windows/Linux, pinned TLS over Wi-Fi, panel/device headers on proxied requests, strict plugin manifest, webhook key scoped away from phone APIs, approval prompts never log/keep answers.

---

## 4. Arya Dock today (baseline)

### 4.1 Architecture

- **Runtime:** Node ≥18, two dependencies (`ws`, `qrcode-terminal`), no build step; `server.js` composition root + `lib/{auth,config,http,ws,navigation,terminal,apps,presets,segregation,network}.js` + `platform/{index,linux,darwin,windows,fake}.js`.
- **Config schema v2:** `workspaces[]` each with `pages[]` (buttons) and `folders[]`; `CURRENT_SCHEMA_VERSION = 2`; `MAX_BUTTONS_PER_PAGE = 15`; folder max 14 buttons + synthetic back tile. Button fields: `id, label, sublabel, icon, color, actionType (shell|media|url|folder), command, terminalMode (tab|window|existing|background), workingDir, keepOpen, url, isApplication, categoryOverride, folderId, mediaAction`. Strict validation, atomic debounced saves, timestamped backups, recovery.
- **Navigation:** server-side nav reducer with workspaces, page index, pins, modes, folder stack; per-client `ws.navState`; active-window watcher auto-switches workspaces; optional segregation/lens filtering (`all`, `terminal`, `application`, `url`, `media`) with virtual sub-paging.
- **Protocol:** WebSocket `/ws?token=...`; `INIT`, `STATE_UPDATE`, `NAV_CHANGE`, `ERROR`, `PONG`; client messages `BUTTON_CLICK`, `ADD_BUTTON`, `UPDATE_BUTTON`, `DELETE_BUTTON`, `SET_BUTTONS_COUNT`, `SET_PAGE_INDEX`, `PAGE_PREV/NEXT`, `SET_WORKSPACE`/`SET_PROFILE`, `PIN/UNPIN/TOGGLE_PIN`, `LEAVE_FOLDER`, `CONTEXT_CHANGED`, `CREATE/UPDATE/DELETE_WORKSPACE`, `AUTH_EDIT`, `TOGGLE_SEGREGATION`, `COMPLETE_ONBOARDING`, `APPLY_STARTER_WORKSPACES`, `PING`. Mutations require editor role and are validated.
- **REST:** `/health`, `/api/health`, `/api/apps`, `/api/directories`, `/api/presets/catalog`, `/api/presets/detect`, `/api/presets/apply`, `/api/config/export`, `/api/config/import`; static assets with traversal guards and security headers.
- **Auth/security:** pairing token + editor key; constant-time comparison; origin checks; localhost auto-editor; operator cannot mutate; `.lnk` app discovery and Windows platform work are in progress (uncommitted).
- **Frontend (`public/`):** single-page PWA (`index.html`, `app.js` ~90 KB, `style.css` ~60 KB, `sw.js` cache `arya-dock-v4`, `manifest.json`, `reticle.js`). Dark cockpit design system (`DESIGN.md`): navy-black gradient canvas, tactile glass keycaps with colored substrate, chassis bezel, tricolor brand pills, shift paddles, telemetry status, cyan/green/amber accents, container-query dynamic grid for 1–24 keys (practically capped at 15 per page). UI includes workspace switcher, lens strip, page/folder breadcrumb, app drawer/catalog, edit modal, workspace settings modal, onboarding wizard, import/export.
- **Testing:** 20 test files; 142 tests cover auth, config/migration/import-export, HTTP, WS integration, navigation, per-client nav, active window, presets, segregation, platform/terminal, Reticle/SEO. Lint validates 40 JS files.

### 4.2 Gaps relative to PhoneBox

- No phone-box-style **widget system** (no registry, data hub, canvas grid, visual layout editor, per-widget options, live preview or templates).
- No **appearance layering** (themes/presets/page/widget overrides, wallpaper/photo backgrounds, album tint).
- No **host data plane** (CPU/GPU/RAM/disk/network/media/processes) or server-push data frames beyond state snapshots.
- No **webhooks/push store**, generic rules engine, notifications/inbox, AI sessions/quotas/approvals, external integrations or plugins.
- Navigation is keypad-oriented (15 keys, auto-fill grid); no swipe pager, overview, named page bar, ring pages, upright/tablet layout, or per-device page assignment.
- The only "tile" is the shortcut key; there is no composite widget (Smart Stack) or custom HTML/URL sandbox widget.

---

## 5. Parity matrix

Verdicts: **Keep** (Arya Dock already owns it), **Adapt** (existing concept, extend to match), **Port** (build PhoneBox capability on Arya's stack), **New surface** (additive architecture), **Native/optional** (needs browser/native/helper or is out of pure Node scope).

| # | Capability | PhoneBox | Arya Dock today | Verdict / strategy | Phase |
|---|---|---|---|---|---|
| 1 | Workspaces / profiles | Page list + per-device pages; workspaces less central | First-class workspaces, switcher, per-client nav, auto-switch | **Keep + Adapt**: canvas pages live inside workspaces; optional per-device page config later | 1 / 3 |
| 2 | Keypad / shortcut deck | Shortcuts + shortcut-grid / big-button / page-buttons widgets | Core strength: tactile keypad, edit modal, app catalog, folders, media/shell/url actions | **Keep**: remain default page kind; expose same buttons inside a `shortcut-grid` widget for canvas pages | 1 |
| 3 | Canvas dashboard grid | 12×6 coordinate grid, tablet rows, portrait/upright | None | **New surface / Port**: add `canvas` page kind; reuse nav/workspaces/auth | 1 |
| 4 | Widget runtime | `W[type]` registry, needs, update/destroy, active-page fan-out | None | **Port**: vanilla-JS registry/runtime module with same contract adapted to WS data frames | 1 |
| 5 | Visual layout editor | Separate full-page settings editor: tabs, canvas drag/resize/swap, inspector, palette, templates, live preview | Simple tile-count/edit modal; no canvas | **Port as new "Studio"** (desktop editor + preview); avoid growing `index.html` into a monolith | 1 |
| 6 | Page templates | 36 templates across dashboards/decks | Starter workspace presets only | **Port**: template library for canvas pages; keep existing workspace onboarding presets | 1 / 3 |
| 7 | Page navigation extras | Swipe pager, dots/page bar (side/top/bottom), overview, ring pages, idle return, per-page back timing | Prev/next, folder breadcrumb, lens strip, per-client nav | **Adapt**: add canvas pager navigation and page bar/overview for canvas pages without breaking keypad controls | 3 |
| 8 | Appearance / themes | Scoped tokens, 6 presets, 10+ themes, album tint, wallpaper, page photos, fonts, e-ink | Static cockpit design system | **Extend**: design tokens + global/page/widget overrides; keep **Cockpit** as default theme; add presets and selected PhoneBox themes | 1 / 3 |
| 9 | Smart Stack | Composite rotating/attention-aware widget | None | **Port**: after registry stabilizes | 4 |
| 10 | Custom HTML / web widget | Sandboxed iframe + postMessage bridge; URL frame; permissions | None | **Port (sandboxed)**: `allow-scripts` only for srcdoc, CSP, token, no credentials; URL widgets explicit opt-in | 1 / 3 |
| 11 | Host telemetry widgets | CPU/GPU/RAM/disk/net/ping, sensors, GPU details, charts, gauges, meters, top processes, processes kill | None (platform adapters only for terminal/apps/windows) | **Port** via `DataHub` + `platform` collectors; Linux first, Windows via WIP adapter; fake platform for tests | 2 |
| 12 | Media widgets | Now playing, lyrics, sources/remote, seek, queue, sleep, spectrum | Media key actions only | **Port/Adapt**: MPRIS (D-Bus or CLI helper) on Linux; Spotify as optional integration; spectrum needs audio capture opt-in | 2 / 5 |
| 13 | AI quotas / sessions / approvals | Quotas, sessions, GitHub, approvals overlay, hooks | None | **Port (large)**: server adapters read local tool usage/hooks; approvals overlay; fixtures; separate track | 4 |
| 14 | Rules engine | Generic when/then engine, groups, hold/rest, schedules, priorities, countdown, rule sentences | Active-window auto-switching only | **Adapt**: extract auto-switch into generic rules service; add night/idle/time/push/app/quota conditions incrementally | 4 |
| 15 | Webhooks / push / notify / goto | Local + scoped Wi-Fi webhook API, TTL push store, notify, goto (with countdown) | None | **Port**: Node routes, separate scoped webhook token, rate/size limits, push store, WS events | 4 |
| 16 | Notifications/inbox/feeds | Inbox widget fed by webhooks; RSS/Atom reader; external notify | None | **Port**: inbox from push store; feeds via server proxy | 4 |
| 17 | External integrations | HA, MQTT, printers, TrueNAS, Jellyfin, mail, Trello, Gitea, Slack, Discord, Steam, websites, weather/finance, cameras | None | **Port incrementally**: public-data widgets early; service adapters with fixtures + explicit setup state | 4 / 5 |
| 18 | Control Deck / audio | 65 widgets, native Core Audio/PipeWire, OBS, Spotify, routing, PTT/ducking, MIDI/OSC, input injection | None | **Port late + capability-gated**: Linux `pactl`/PipeWire/OBS/Spotify first; OS controls require explicit opt-in; helper binaries documented | 5 |
| 19 | Host command widgets | Command, dev servers, task runner, script pad, Docker/Podman | Shell buttons already run commands; presets | **Adapt**: `command-output` widget, managed child processes/dev servers with lifecycle; Docker via socket/CLI | 2 / 5 |
| 20 | Browser-specific phone features | Torch, installed apps, phone media/queue, phone battery/temp, camera, screen video, trackpad, AOD, volume keys, haptics | PWA, wake lock, haptics, responsive touch | **Native/optional**: browser API subset (vibrate, wake lock, fullscreen, media session, getUserMedia); rest via optional native wrapper or out of scope | 5 |
| 21 | Plugins | Declarative plugin folders/zip, manifest permissions, sandboxed widget docs, catalog merge | None | **Port later**: manifest + policy after widget registry/options/security are stable | 5 |
| 22 | i18n/RTL | 25 languages, shared editor/panel dictionaries, RTL | English only | **Adapt**: catalog/UI string extraction from the start; translations later | 3 / 5 |
| 23 | Accessibility / keyboard | Strong touch target design; editor keyboard gaps; reduced-motion/e-ink support | Basic buttons/focus; no formal audit | **Requirement**: keyboard-operable Studio canvas, focus states, contrast tokens, reduced motion from Phase 1 | 1 |
| 24 | Transport | SSE + poll, native proxy, pinned TLS, device headers | WS with auth/roles/origin checks, heartbeat, reconnect | **Keep**: WS is better for bidirectional data; add data-frame messages and retain state snapshot compatibility | 1 / 2 |
| 25 | Security model | Loopback local API, scoped webhook key, sandboxed plugins/widgets, approvals privacy | Role auth, tokens, origin checks, validation, import hardening | **Keep + Extend**: editor-only layout mutations; webhook token separation; sandboxed custom content; secrets server-side; audit log | 1+ |
| 26 | Persistence / migration | JSON config + backups + import/export | Schema v2, atomic debounced save, backups, recovery, export/import | **Keep + Extend**: schema v3 additive migration; canvas pages validated strictly; export/import round-trip tests | 1 |
| 27 | Demo / testability | Demo server + demo data + Playwright tests; no build step | node:test, Reticle harness, fake platform | **Extend**: fake `DataHub` fixture + Studio Playwright/Reticle flows; deterministic demo mode | 1+ |

---

## 6. Target architecture for Arya Dock

### 6.1 Guiding principles

1. **Preserve Arya Dock's identity and existing contract.** Existing keypad pages, workspaces, folders, actions, auth, roles, import/export and tests keep working. Cockpit stays the default theme.
2. **Additive schema, no big-bang rewrite.** New page kind and widget fields are optional; schema remains backward-readable; validation is strict for new fields and repairs old ones.
3. **Data-driven widgets over shared state.** Widgets are thin renderers of a server-maintained data hub; no widget owns polling or host probing. Host sampling is capability-gated and only runs when a subscribed client needs it.
4. **Server authoritative, no-build frontend.** Keep Node + vanilla JS, no framework/bundler. Split new frontend code into modules loaded by `index.html`/`studio.html`; keep `app.js` from absorbing the editor.
5. **Capability-first portability.** Every host widget declares required capabilities (e.g., `metrics.cpu`, `media.mpris`, `audio.sessions`, `obs`). The catalog shows unavailability and why; platform adapters implement capabilities or omit them.
6. **Security is part of every widget.** Editor-only edits; operator-triggerable actions restricted to configured actions; sandboxed custom content; no credentials in data frames; explicit opt-ins for microphone, screen, audio capture and OS control.
7. **Templates and tests from day one.** Each widget ships with catalog metadata, size/min-size, options schema, needs, empty/unavailable states, unit tests, and a demo fixture.

### 6.2 Config model: schema v3 with two page kinds

Recommended model: keep workspaces/pages/navigation, add `kind` to pages; existing pages default to `keypad` with untouched `buttons[]`, new pages are `canvas` with `widgets[]`.

```jsonc
{
  "schemaVersion": 3,
  "onboardingCompleted": true,
  "activeWorkspaceId": "developer",
  "appearance": {                       // global defaults (optional)
    "theme": "cockpit",                // cockpit default; phonebox themes opt-in
    "accent": "#38bdf8",
    "style": "default",                // default | cards | flat | borderless | seamless | glass
    "radius": null, "gap": null, "padding": null, "font": null, "fontScale": 100,
    "border": null, "shadow": null, "albumTint": "off"
  },
  "workspaces": [{
    "id": "developer", "name": "Developer", "icon": "…", "origin": "builtin",
    "match": { "apps": [] },
    "pages": [
      {
        "id": "dev-deck", "name": "Deck", "kind": "keypad",   // legacy pages omit kind → keypad
        "buttons": [ /* existing schema v2 buttons, unchanged */ ]
      },
      {
        "id": "dev-home", "name": "Home", "kind": "canvas",
        "enabled": true, "home": true,
        "appearance": { "style": "glass", "gap": 10 },
        "background": { "source": "none", "dim": 45, "blur": 0, "crop": { "x": 50, "y": 50, "zoom": 100 } },
        "widgets": [
          {
            "id": "w-clock", "type": "clock",
            "x": 0, "y": 0, "w": 5, "h": 3,
            "options": { "showSeconds": true, "showDate": true },
            "appearance": { "style": "cards", "padding": 14 },
            "upright": { "x": 0, "y": 0, "w": 6, "h": 4 },
            "landscapeHidden": false
          },
          { "id": "w-keys", "type": "shortcut-grid", "x": 5, "y": 0, "w": 7, "h": 3, "options": { "source": "page-buttons" } }
        ]
      }
    ],
    "folders": [ /* existing folder schema, unchanged */ ]
  }],
  "rules": [],                          // added in phase 4
  "webhooks": { "enabled": false }       // added in phase 4
}
```

Design notes:

- **Keypad pages untouched.** No coordinate conversion of existing buttons; zero regression risk for keypad/workspace/folder flows. Canvas pages are additive and can be freely mixed in a workspace's page list.
- **Canvas page limits and validation:** max 12 columns / 18 rows; widgets must have known `type` from the server catalog (or valid plugin type later), integer `x/y/w/h` within bounds, `minW/minH` respected, no full overlap unless explicitly allowed (prefer non-overlap validation on save with repair option), bounded `options` (keys/strings/arrays/lengths), max widgets per page (suggest 64), unique widget IDs, max string sizes mirroring `lib/config.js` conventions. Prototype-polluting keys rejected/stripped as today.
- **Page metadata:** `enabled`, `home`, optional `idleReturnSec`, `background`, `appearance`, `upright` flag (enable explicit portrait layout when any widget has `upright`).
- **Migration:** pure function `migrateV2ToV3(config)` sets `schemaVersion: 3`, leaves keypad pages semantically identical (`kind: 'keypad'`), initializes empty global appearance/rules only when needed. Strict import accepts v2 (migrates) and v3; export emits v3; backups keep working.
- **Compatibility:** WS `STATE_UPDATE` keeps existing fields and `buttons` for keypad pages (and for legacy clients); new fields (`pageKind`, `widgets`, `canvases`, `appearance`) are additive. `ADD_BUTTON` etc. continue operating on `buttons[]` for keypad pages; new widget messages operate on canvas pages.
- **`shortcut-grid` widget** is the bridge between worlds: it renders Arya buttons/shortcuts (page buttons, workspace shortcuts, or a selected set) with press/flash semantics and can launch folders/URL/shell/media actions through existing `BUTTON_CLICK` logic. Its interaction model can reuse the cockpit keycap CSS.
- **Per-device pages (later):** optional `devicePages` map keyed by client id, mirroring PhoneBox's per-phone page list/home; not needed for Phase 1.

### 6.3 Frontend widget layer

Add a small, testable widget layer instead of growing `public/app.js`:

```text
public/
  widget-api.js          # registry, define(), resolve(), catalog merge, option helpers
  widget-runtime.js      # canvas page mount/unmount, data subscriptions, dirty-page replay, resize observer
  widgets/
    index.js             # imports/registers built-in widget modules (or manifest list)
    clock.js, label.js, note.js, checklist.js, counter.js, countdown.js, stat.js,
    chart.js, shortcut-grid.js, button.js, command.js, media.js, ...
  canvas.css             # grid, cards, page backgrounds, widget base styles, appearance tokens
  studio.html / studio.js / studio.css   # desktop layout editor + preview (Phase 1)
```

- **No bundler:** classic scripts with an `AryaDock.widgets` namespace (or ES modules if we update `index.html` to `type="module"`; classic IIFEs are closer to the current `app.js` style and easier for `sw.js`/tests). Pick one and pin it in the ADR.
- **Contract (adapted from PhoneBox):**

```js
AryaDock.widgets.define('stat', {
  meta: {
    name: 'Metric tile', category: 'Computer', icon: '…',
    desc: 'CPU, GPU, memory, disk or network at a glance.',
    size: { w: 3, h: 2, minW: 2, minH: 1 },
    options: [ { key: 'metric', label: 'Metric', type: 'select', default: 'cpu', choices: [['cpu', 'CPU'], ...] } ],
    needs: ['metrics'],                // for catalog badges and subscriptions
    capabilities: ['metrics.cpu'],     // optional capability gating
  },
  create(box, ctx) {
    // ctx: { widget, options, appearance, page, workspace, role, canEdit, data,
    //        on(kind, fn) → unsubscribe, action(name, payload), api, haptic, i18n }
    return {
      update(kind, payload) { /* render from ctx.data / payload */ },
      resize() { /* optional reflow */ },
      destroy() { /* cleanup */ },
    };
  },
});
```

- **Data delivery:** runtime maintains a client-side `Hub` cache (latest frame per channel, history buffers). On mount, widgets render immediately from cached data and subscribe to needed kinds. The runtime sends one `SET_VIEW` message to the server whenever the active canvas page changes, listing the union of needed kinds/data channels for that page (+ immediate neighbours if preloading); server uses it to gate collectors. Off-screen pages are marked dirty and receive a catch-up update on activation, matching PhoneBox's active-page behavior.
- **Layout rendering:** canvas pages use CSS Grid with `grid-template-columns: repeat(12, minmax(0, 1fr))` and aspect-driven rows (same grid math ported from PhoneBox `grid.js`, including 600 px tablet breakpoint, max 18 rows, portrait auto-pack/6-column default and explicit `upright` placements). Existing container-query sizing patterns can scale widget text (container units on `.widget`).
- **Widget lifecycle errors:** a failing widget `create`/`update` renders an inline error card and never breaks the page (same as PhoneBox's try/catch).
- **PWA/service worker:** add new assets to `ASSETS` and bump `CACHE_NAME`; do not cache data or API endpoints.

### 6.4 Server data hub and WebSocket protocol

New modules:

```text
lib/
  widgets/catalog.js     # built-in widget metadata (single source for editor + validation)
  widgets/templates.js   # page templates (data file or JS module)
  widgets/validate.js    # canvas page/widget validators (strict + repair)
  datahub.js             # collector registry, subscriptions/refcounts, caching, history, broadcast
  collectors/            # host telemetry/media/process collectors (capability-gated)
  push-store.js          # pushed values with TTL, size/type limits (Phase 4)
  rules.js               # generic rule engine (Phase 4)
  webhooks.js            # scoped webhook HTTP routes + auth (Phase 4)
  integrations/          # external service adapters (Phase 4/5)
  studio.js?             # static serving/API helpers if needed
```

**DataHub model:**

- A collector declares `{ id, channel/kinds, capabilities, intervalMs | stream, sample(ctx) }` or is pushed by an adapter. It starts lazily when at least one client subscription references a kind it feeds (or a rule/active-window consumer needs it) and stops after a short idle grace period.
- Each frame is `{ type: 'WIDGET_DATA', channel: 'metrics', data: {...}, seq, ts }` (or kind-level channels such as `state`, `weather`, `push`, `procs`, `quotas`, `work`). Frames contain only sanitized data, never secrets or config.
- Per-client subscription: `{ type: 'SET_VIEW', pageKind, needs: ['state','metrics','procs'], history?: ['cpu','ram'] }` sent on connect/page change/nav change. Server intersects the requested needs with catalog/channel definitions and records it on the WS client. `sendClientState` includes the current canvas page widgets (only to the owning client) so the browser can render.
- Mutation protocol (editor role required; validation errors returned as `ERROR`):
  - `ADD_WIDGET { pageId, widget }` (server assigns/validates ID, checks bounds/overlap)
  - `UPDATE_WIDGET { pageId, widgetId, patch }` (layout and/or options, ID immutable)
  - `DELETE_WIDGET { pageId, widgetId }`
  - `DUPLICATE_WIDGET { pageId, widgetId }`
  - `SET_PAGE_KIND { pageId, kind }` (only empty/confirmed conversions; simpler: creating pages with kind, convert only empty keypad page)
  - `ADD_CANVAS_PAGE { workspaceId, name, templateId? }`, `UPDATE_CANVAS_PAGE`, `DELETE_CANVAS_PAGE`, `REORDER_PAGE`, `APPLY_TEMPLATE { pageId, templateId, mode: 'replace' | 'append' }`
  - `SET_APPEARANCE { scope: 'global' | 'page' | 'widget', ... }` (or via existing page/widget updates)
  - `WIDGET_ACTION { pageId, widgetId, action, payload }` for widget-originated server actions, validated against an allowlist by widget type and configured targets (mirrors buttons: operator may trigger only preconfigured actions; editor may configure).
- **REST catalog/editor helpers:** `GET /api/widgets/catalog`, `GET /api/widgets/templates` (requires auth), possibly `POST /api/studio/preview` not needed since preview can run client-side from unsaved config via iframe/postMessage like PhoneBox.
- **Broadcast semantics:** config changes broadcast `STATE_UPDATE` as today; canvas pages included per client. Data frames go only to subscribed clients. Heartbeats/reconnect/resync: on reconnect or missed `seq`, client requests a fresh snapshot via `GET /api/state` or a `SYNC_VIEW` message.

**Collectors (Linux first, then Windows):**

- Capability descriptor on platform adapters: `capabilities()` returns booleans/details (e.g., `metrics.cpu`, `metrics.gpu`, `media.mpris`, `processes`, `audio.pactl`, `window.active`, `terminal`, `shell`). Adapters expose methods (e.g., `getMetrics()`, `getProcesses()`, `killProcess(pid)`, `getMedia()`, `mediaControl(action)`); adapters that cannot support a capability return `null`/throw a typed error and the catalog shows "unavailable on this host".
- Linux telemetry: `os` + `/proc/stat`, `/proc/meminfo`, `/proc/diskstats`, `/proc/net/dev`, `df`, `ping` (rate-limited/optional), `nvidia-smi`/`/sys/class/hwmon` for GPU/temps when present, an MPRIS CLI/D-Bus bridge for media, `ps`/`/proc` for processes, `pactl`/PipeWire for audio (Phase 5). Windows: build on `platform/windows.js`, PowerShell/CIM or optional LibreHardwareMonitor/nvidia-smi; do not break uncommitted work. macOS later.
- Fake platform (`platform/fake.js`) gets deterministic metric/media/process fixtures so tests and Studio preview run without host hardware.

### 6.5 Layout editor: "Studio"

Rather than a 10k-line settings page or cramming a canvas into the existing edit modal, add a dedicated desktop editor surface served by Arya Dock (e.g., `/studio` or `studio.html`, editor role required; accessible as "Open Studio" from header/settings):

- **Information architecture** (learned from PhoneBox's redesign): left navigation + searchable settings index (`Layout / Pages`, `Widgets & data`, `Appearance`, `Connections`, `Device`, `Rules`, `Webhooks`, `System`) showing current values when collapsed; opening an entry focuses it. First-run guide card.
- **Layout workspace:** page tabs list (with shown/home badges, add/duplicate/reorder/delete), toolbar (device view: phone 12×6, tablet 12×10/12×8, wide, upright; live preview toggle; undo/redo; save/revert/dirty state), canvas first, then inspector + catalog side panel (canvas and catalog visible in the first 768 px, per PhoneBox stage 3 target).
- **Canvas interactions:** click palette or drag to a cell to add (validate fit), drag to move (cell snap, swap on same-size drop), corner resize (respect min sizes, bounds, overlap), inspector with position/size numbers, widget options generated from schema, duplicate/remove, per-widget appearance. Keyboard operation (arrows move, Shift+arrows resize, Delete, Ctrl/Cmd+D, Ctrl/Cmd+Z / Shift+Z), undo/redo stack capped (~50) only over layout/config edits, multi-select optional but designed in from the start.
- **Catalog:** searchable (diacritic-folded, word AND, ranked), category chips with counts, "recent", size badges, need/setup badges ("needs host metrics", "needs webhook key", "needs OBS"), disabled state on unsupported capabilities with reason. Metadata lives in the catalog, not the editor.
- **Live preview:** iframe of the real panel (`?preview=1&workspace=...&page=...`) receiving unsaved config via `postMessage` and rendering with data from the normal WS/data hub (or demo fixture in Studio demo mode). Save/Revert semantics identical to PhoneBox: preview never saves.
- **Templates:** apply to a page (replace) or add from template (append with first-free spot placement); page export/import as JSON, validated through the same schema.
- **Appearance panel:** presets + controls with Inherit vs explicit value states, page scope and widget scope resolution, live preview; global theme/accent, wallpaper upload/crop (server-stored next to config with revisioned URL), page photo background (later), album tint (when media exists).
- **First-run guide:** connect client, pick a starter workspace or canvas template, set up host capabilities; never deletes existing pages.
- **No monolith:** split Studio into `studio.html` + `studio.js` modules + `studio.css`; keep existing keypad modals working in the panel.

### 6.6 Design system extension

- Make Arya Dock's current CSS variables the **Cockpit** theme (existing look unchanged by default). Add a theme layer (`html[data-theme]`/`body[data-theme]`) and scoped appearance resolver modeled on `PhoneBoxAppearance` (`resolve(global, page, widget)` + `applyWidget`/`applyPage`) producing CSS custom properties per page/widget.
- Token set to add: surface/border/text/muted, per-metric colors (CPU/GPU/RAM/disk/net/temp), status colors, radius, gap, card padding, page padding, font stack/scale, card border/shadow toggles, control/slider colors.
- Presets (Original/Cockpit default, Rounded cards, Flat, Content only, Seamless panel, Glass) and optional PhoneBox themes ported as opt-in (`Terminal`, `Depth`, `Neumorphism`, `Instrument`, quiet `Umber`/`Slate`/`Paper`) — isolate each in its own CSS file (`theme-*.css`) with no effect on default rendering.
- Keep performance constraints in mind: no live backdrop blur on cards; glass uses static mesh + gradients; respect `prefers-reduced-motion`; optional e-ink flag disables shadows/glows/animations and lowers refresh cadence.
- Wallpaper/page photo storage: keep binary assets next to config (e.g., `wallpaper.<ext>`, `page-pictures/<pageId>.<ext>`) with revision query param, mime/size validation, no SVG for wallpaper/page photos; upload/remove endpoints editor-only, local-only; cleanup on page deletions.

### 6.7 Platform adapters and capability gating

- Extend `platform/index.js` contract (keeping Linux/darwin/windows/fake implementations consistent):
  - `capabilities()`: declared feature flags with details.
  - New optional methods grouped by domain: `collectMetrics()`, `getProcesses()`, `killProcess()`, `getMedia()/mediaControl()`, `getVolume()/setVolume()`, `runWidgetCommand()` if needed, `getDisplays()/setBrightness()`, etc. Missing method = capability false.
- Phase 2 implements Linux metrics/processes/media and fake fixtures; Windows implementations land in the same modules as the existing WIP but only behind capability flags and tests (no hard dependency on extra packages unless explicitly added).
- Optional external tools are never assumed: detect at startup/on demand (an MPRIS CLI helper, `nvidia-smi`, `ping`, `docker`, `ffmpeg`, `pactl`, `xdotool`, `wtype`, `obs-websocket` via lib), report missing dependency in catalog + widget empty state, and document install commands. Adding npm dependencies requires justification; prefer system tools/Node built-ins for core; heavier integrations (MQTT, IMAP, OBS WebSocket, Spotify PKCE) may add small pure-JS deps or implement protocol subsets, documented per phase.
- Browser capabilities are separate from host capabilities: runtime detects `navigator.vibrate`, Wake Lock, Fullscreen, Battery Status API (where supported), Media Session, `getUserMedia`; widgets needing them declare `clientCapabilities` and show fallback states.

### 6.8 Security and privacy model for the port

- **Roles:** all Studio/layout/widget/option/appearance/template mutations require editor; operators can press configured actions and navigate. Localhost loopback auto-editor stays as today.
- **Widget actions:** operators may only trigger predefined actions (shortcut IDs, buttons, media keys, configured widget targets). Server validates action + target against config; no arbitrary shell/command from operators. Shell execution keeps existing platform validation/translation.
- **Custom HTML/URL:** `srcdoc` iframe with `sandbox="allow-scripts"` (no `allow-same-origin`), `referrerpolicy="no-referrer"`, unique frame token for postMessage, no access to parent DOM/auth token/API; CSP defense-in-depth; URL frames only `http(s)` and an explicit opt-in, never on the panel's own origin; block when not allowed.
- **Data minimization:** data frames send only what the widget need declares; no host paths/credentials/config/secrets; AI approvals never persist answers; clipboard/media/audio/screen data only with explicit widget opt-in and capability.
- **Webhooks/push:** separate `webhookKey` (not pairing token/editor key), localhost by default, LAN exposure opt-in, body size/type/rate limits, TTL store bounds, Origin/Host checks; endpoints `/api/webhooks/...` never grant panel access.
- **Plugins (later):** folder-isolated manifests, strict allowlists, no network/exec/secrets in stage 1, declared push/state reads only, sandboxed iframe rendering.
- **Config safety:** extend existing strict validation, prototype-pollution defenses, atomic writes, backups, import confirmation; uploads validated by type/size and stored outside tracked repo; no secrets in logs or state broadcasts.

### 6.9 File-level change map (when implementation starts)

| Area | Files |
|---|---|
| Config/schema | `lib/config.js` (schema v3, validators, migration, export shape), `config/profiles.example.json`, `test/config*.test.js`, `test/config-import-export.test.js` |
| Widgets/catalog | new `lib/widgets/{catalog,templates,validate}.js`, maybe data JSONs; tests `test/widgets*.test.js` |
| Data hub/collectors | new `lib/datahub.js`, `lib/collectors/*.js`; extend `platform/{index,linux,windows,darwin,fake}.js`; `server.js` wiring; tests with fake platform |
| HTTP | `lib/http.js` (catalog/templates, uploads, webhooks later, static Studio), tests `test/http.test.js` |
| WebSocket | `lib/ws.js` (canvas state payload, `SET_VIEW`, widget mutations/actions, data broadcast), `lib/navigation.js` maybe page helpers, tests `test/ws*.test.js`/integration |
| Frontend panel | `public/widget-api.js`, `public/widget-runtime.js`, `public/widgets/*.js`, `public/canvas.css`, `public/app.js` (canvas rendering hooks, Studio entry, keep keypad), `public/index.html`, `public/style.css` (tokens), `public/sw.js` (assets/cache bump) |
| Studio editor | new `public/studio.html`, `public/studio.js`, `public/studio.css` (or split modules) |
| Docs | `docs/architecture/...` ADR for schema v3 + widget contract, `docs/guides/...`, update `docs/README.md`, this research doc |

Existing uncommitted changes in `lib/apps.js`, `lib/network.js`, `lib/presets.js`, `lib/terminal.js`, `platform/*`, `test/platform.test.js`, `test/terminal.test.js` must be preserved and integrated (especially `platform/windows.js` capability handling).

---

## 7. Phased roadmap

Each phase is independently shippable with tests and docs. User-visible phases require Reticle verification per `AGENTS.md`. Estimates are relative effort, not calendar commitments.

### Phase 0 — ADR and scaffolding (XS)

- Write ADR: schema v3 two page kinds, widget contract, WS data protocol, Studio architecture, security rules.
- Add catalog metadata structure and validation helpers; add test fixtures/demo mode plan.
- **Exit:** ADR approved; no user-visible change; baseline tests still pass.

### Phase 1 — Canvas foundation, runtime, Studio v1 (M–L; first vertical slice)

Scope:
- Additive schema v3: `canvas` pages + widgets, migration/validation/export-import, WS state payload additions, editor-only widget mutations.
- Widget registry + runtime in panel; 12×6 responsive canvas page renderer with portrait auto-pack and explicit `upright`; page pager/navigation for canvas pages (dots/page bar optional); keypad pages unchanged.
- Studio v1: dedicated desktop editor (`/studio`), page tabs, phone/tablet/wide/upright views, palette search/category/recent, click-add and drag-to-canvas, move/resize/swap, inspector with schema-driven options, duplicate/delete, save/revert, template apply, live preview, first-run guide stub.
- Global/page/widget appearance v1: Cockpit default, Original/Rounded/Flat/Content-only/Glass presets, radius/gap/padding/border/shadow/font-scale tokens; live preview; scoped resolution.
- ~8–10 dependency-free widgets: `clock`, `label` (title), `note`, `checklist`, `counter`, `countdown`/`timer`, `stat` (host CPU/RAM/uptime via `os`, basic), `shortcut-grid` (bridges existing buttons/actions into canvas), `button` (big button bound to a shortcut/action), `image`/`text`; `page-buttons` optional.
- Templates: Home, Dashboard, Clock, Deck (shortcut grid), Focus, Daily (at least 5–6).
- Data via existing WS config + minimal `metrics` channel; fake fixture for Studio demo.

**Exit criteria:** existing 142 tests + new unit/protocol/Playwright tests pass; creating/editing/saving a canvas page survives export/import/reload; keypad flows unchanged; Reticle flow proves add-widget → move/resize → save → reload → canvas renders; appearance changes preview and persist; operator cannot edit.

**Risks:** schema/validation edge cases; frontend module integration without build step; service worker cache; keeping Studio out of the panel's way on mobile.

### Phase 2 — DataHub + host telemetry/media/process widgets (M–L)

Scope:
- DataHub with lazy collectors, per-client `SET_VIEW` subscriptions, seq/resync, history buffers, fake platform fixtures.
- Linux collectors: CPU (total/per-core), memory/swap, disk usage/IO, network rates, uptime/load, ping (opt-in/rate-limited), GPU/temp when available, processes list/kill, media (MPRIS via D-Bus/CLI helper) and media controls, volume/mute via MPRIS helper/pactl.
- Widgets (~15–20): `stat` (full metrics), `gauge`, `chart`, `meters`, `gpu`, `topprocs`, `processes` + kill sheet, `media` (now playing/controls), `volume`, `computer-time`/`command-output` (polled shell output, editor-configured), `image`, `progress`, plus `system`/`status`/`music`/`procs` templates.
- Platform capability gating + Windows adapter path behind existing WIP (capability reported only if implemented/tested).
- Process lifecycle safety for managed commands (timeouts, kill own children only, opt-in).

**Exit criteria:** sampling stops when no page needs it (test with fake collector counters); widgets render live via WS data frames; kill/action authorization tested; no blocking probes on event loop (async/cached); Reticle verifies live metric/page flow; docs for required Linux tools.

### Phase 3 — Editor hardening, appearance parity, navigation extras (M)

Scope:
- Studio: undo/redo stack (50), keyboard canvas operation, multi-select if designed, drag-from-palette placement feedback, needs/setup/capability badges, empty/unsupported states, template library expansion (toward PhoneBox's 36 equivalents), page duplicate/export/import.
- Appearance: per-widget controls, wallpaper upload/crop/dim/blur with revisioned serving, page photo backgrounds, album-art tint (needs Phase 2 media), selected PhoneBox themes ported as opt-in (Terminal, Depth, Neumorphism/Instrument, quiet themes), e-ink/reduced-motion/no-shadow modes.
- Navigation: canvas pager swipe, page dots/page bar, overview grid, ring pages, idle return/home timing; optional per-device page assignment.
- i18n readiness: extract widget/catalog/Studio strings to a dictionary (English first), RTL-safe layout rules.

**Exit criteria:** undo/redo/keyboard tests; wallpaper/page photo upload security tests; theme snapshots/contrast checks; Reticle flows for editor and appearance; accessibility audit checklist.

### Phase 4 — Automation, webhooks, notifications and AI/code (L)

Scope:
- Push store + webhooks (`/api/webhooks/push/:key?ttl=`, notify, goto; separate scoped token, localhost default, LAN opt-in with auth), pushed value/notifications/inbox widgets, page-switch countdown card (Stay/Go now).
- Generic rules engine extracted alongside active-window auto-switch: conditions for push values, time windows, idle, app running/in front, media playing, CPU/temp thresholds, page switch/notify/push/run-shortcut actions; compound AND/OR/NOT, hold/rest, schedules, priorities; rule status widget; docs.
- Smart Stack (rotation/swipe/pause/attention-only) + generic attention API.
- Public-data widgets: weather/forecast/sun/air/moon, exchange/crypto/HN/feeds, website status (server-side HTTP checks), quote, world clocks, calendar/agenda adapters where data source is configured.
- AI & code track (largest): session discovery/adapters and hooks, quota providers, approval store + overlay (Allow/Always/Deny/custom answer), sessions/quotas/quotaring widget, GitHub/Gitea review inboxes.
- External service adapters starting with HTTP-token friendly ones: Home Assistant, MQTT, TrueNAS, Jellyfin, Trello, Gitea, Mail (IMAP counts), Klipper/OctoPrint/Bambu (each with fixture tests and setup-state UI).

**Exit criteria:** webhook auth/limits tests; rules unit tests mirroring PhoneBox semantics; no real credentials in tests; each integration has explicit "not validated live" boundary; Reticle flows for push → widget, rule → page switch, approval prompt.

### Phase 5 — Control Deck, remaining integrations, plugins, native-optional (XL)

Scope:
- Audio/Control Deck Linux first: device/mic volume/mute, app mixer via `pactl`/PipeWire, audio profiles, push-to-talk/ducking/emergency mute, media sources/remote/seek/modes/sleep timer/soundboard/radio, Spotify (PKCE), OBS (obs-websocket), app routing; each capability-gated and opt-in for mutations.
- OS control widgets: brightness (DDC/KDE), power plans/controls (hold-to-confirm), virtual desktops/window layouts, app dock/hotkeys/macro pad/snippets/project launcher/presentation, dev servers/services/workflows/Docker, meeting/Discord controls, MIDI/OSC, trackpad/numpad/dictation/clipboard with explicit permissions.
- Remaining integrations: Discord, Slack, Steam, cameras (RTSP/ffmpeg; screen/tab capture only if native/optional), photo frame (folder/Immich), WorkBuddy/Hermes/plugin widgets.
- Declarative plugin system (manifest, folder/zip import, permissions, sandboxed widget docs, catalog merge).
- Browser/native-only features: haptics, wake lock, fullscreen, media session, battery where available; optional companion wrapper for Android/iOS-only capabilities; otherwise document as not portable.
- Remaining Time/Personal/Weather/Web widgets and long-tail templates (all 167 catalog entries triaged: ported, browser equivalent, capability-gated, or out of scope with reason).

**Exit criteria:** capability matrix shows which widgets are available on which OS/tool setup; each mutating control has opt-in + tests; no unvetted helper binaries bundled; full catalog triage documented; regression suite green.

### Catalog coverage map (planning view)

| Phase | Widget families covered (approximate) | Count target |
|---|---|---:|
| 1 | Clock, label/title, note, checklist, counter, countdown/timer, stat (basic), shortcut grid, button, progress | 8–10 |
| 2 | Computer telemetry/media/processes/command subset (metric tile full, gauge, chart, meters, gpu, topprocs, processes, media, volume, image, command output) | +12–15 |
| 3 | Appearance/themes/navigation bring parity to existing widgets; weather/sky/time extras can begin | — |
| 4 | Web & data (weather, feeds, finance, push, inbox, HA, MQTT, printers, NAS, Jellyfin, mail, Trello, Gitea, websites, custom HTML, image/camera), AI & code (quotas, sessions, GitHub, Gitea, llama-swap, CodexBar, Hermes, approvals), remaining Time/Personal/Smart Stack | ~55–65 |
| 5 | Control Deck (65), remaining Computer (apps, OBS, trackpad, numpad, dictate, app-console, games, clipboard, steam, discord, batteries, onair, rules, chargecare), remaining integrations/plugins | remainder |

Every catalog entry must end in one of four states: **ported**, **browser-equivalent**, **capability-gated with explicit setup**, or **out of scope (native dependency)**. No entry silently disappears.

---

## 8. Verification strategy

- **Unit/contract (node:test):** schema v3 validation/migration, widget option validation, canvas geometry helpers (mirroring `grid.js`), template application, catalog integrity (every widget has type/category/size/min/options/needs; options unique keys; templates reference known widgets and fit 12×6), WebSocket handler permissions/validation, DataHub gating/lifecycle, webhook auth/limits, rule evaluation.
- **Integration:** WebSocket flows for canvas pages (add/update/delete/apply template/export-import), state payload compatibility for legacy clients, per-client `SET_VIEW` subscription changes on navigation, collector start/stop on client connect/disconnect, role enforcement for operators.
- **Browser/E2E:** Existing Playwright tooling is available; add flows for Studio editing, live preview, unsaved/saved states, undo/redo, keyboard canvas, template apply, theme switch, responsive phone/tablet/upright layouts, and panel canvas rendering at 780×360 and desktop sizes.
- **Reticle (required for user-visible work by `AGENTS.md`):** run against the running app after each user-visible phase; target elements by `testid`/role+name; require `verified: "yes"` verdicts, not `no-fault`/`unknown`. If the daemon/tools are unavailable, report that explicitly rather than claiming verification. Add stable `data-testid`s in Studio and canvas pages from Phase 1 to make flows durable.
- **Demo/fixture mode:** a deterministic fake-data mode (like PhoneBox's `tools/pages/demo.js` + demo server) so Studio/layout/theme/widget rendering can be reviewed without a full host setup; never mix demo data into real auth/config.
- **Security tests:** custom iframe cannot read parent/token; URL scheme allowlist; operator rejected on every widget/canvas mutation and privileged widget action; uploads reject oversize/wrong type/SVG wallpaper; webhook token cannot access panel APIs; state frames contain no secrets.
- **Baseline guard:** run full `npm test` and `npm run lint` before/after each phase; do not modify/revert existing uncommitted Windows work.

---

## 9. Non-portable features and explicit limits

| PhoneBox feature | Why it is not directly portable | Arya Dock path |
|---|---|---|
| Android native proxy (ADB reverse, pinned TLS, USB pairing) | PhoneBox app bridges WebView to PC; Arya Dock is browser/PWA over normal network | Keep Arya WS auth/origin model; optional native wrapper later; do not fake USB transport |
| Torch, volume keys, AOD, night brightness, keep-awake specifics | Native Android shell APIs | Browser Wake Lock/fullscreen/haptics where possible; otherwise out of scope or native wrapper |
| Apps (this device) launcher, phone media/queue, next alarm, phone battery/temp | Android package manager/media/battery APIs | Browser equivalents limited (Battery Status API not universal); optional native wrapper; otherwise omit with catalog note |
| Phone screen/tab camera, screen control, bridge | Requires Android MediaProjection/WebRTC/native input | Out of pure browser scope; optional companion app; RTSP/ffmpeg IP cameras are server-side feasible |
| Native Win32/CoreAudio/Voicemeeter/SoundVolumeView/input injection | .NET/COM/DLL specific | Linux `pactl`/PipeWire/MPRIS-helper/xdotool/wtype/ffmpeg equivalents; Windows via Node helpers if explicitly chosen; capability-gated with opt-ins |
| .NET AI hook installation and provider internals | Local tool-specific hooks/files; changing APIs | Implement adapters per tool with fixtures and version-tolerant parsing; treat as separate Phase 4 track |
| External accounts (Spotify, Discord, Slack, mail, printers, NAS, etc.) | Need credentials/hardware not available in dev | Build fixtures + explicit setup/unavailable states; never claim live validation without real credentials |
| Plugin marketplace | PhoneBox has no marketplace yet (stage 1 is declarative local plugins) | Port manifest/sandbox model later; skip marketplace |

---

## 10. Open decisions and recommended next step

Decisions to confirm before coding:

1. **Page model:** confirm additive two page kinds (`keypad` stays; new `canvas`) over rewriting existing pages into widgets. Recommended: additive — lowest risk, preserves Arya's keypad.
2. **Schema version:** confirm bumping `CURRENT_SCHEMA_VERSION` to 3 with pure v2→v3 migration (updates schema tests/export expectations). Alternative: keep v2 and treat canvas fields as optional; less clean long-term.
3. **Studio location:** dedicated `/studio` desktop editor vs embedding in existing panel. Recommended: dedicated Studio with iframe live preview, shared auth/session.
4. **Platform order and dependencies:** Linux first for collectors/control deck; Windows follows existing WIP; allow documented optional system tools (an MPRIS CLI helper, `pactl`, `nvidia-smi`, `docker`, `ffmpeg`, `xdotool`) rather than bundling/native modules in core. Confirm which optional npm dependencies are acceptable for MQTT/IMAP/OBS/Spotify.
5. **Native wrapper:** is an Android/iOS companion shell ever in scope, or should phone-native-only widgets be marked out of scope/browser-limited? Recommended for now: browser-limited, revisit later.
6. **First slice:** approve Phase 1 scope (canvas + runtime + Studio + appearance v1 + ~10 widgets) as the first implementation milestone.

Recommended immediate next step: write the schema v3 / widget contract ADR and implement Phase 1 behind additive flags/pages, starting with backend validation + geometry + runtime tests, then Studio, then widgets/templates — with a Reticle verification flow for the canvas edit/save/reload/preview journey.
