# HANDOFF — Arya Dock Phase 1 + Reticle setup (2026-12-25)

## Status at handoff

All changes are **uncommitted** on top of pre-existing WIP. Do not discard or reset the working tree.

Last verification on the current tree:

- `npm test` → **158 tests, 158 passed, 0 failed** (18.2s)
- `npm run lint` → **63 JavaScript files validated**
- `node --check public/studio.js` and `node --check public/app.js` → clean
- Browser smoke was done with Playwright as a supplemental check, **not** an official Reticle verdict.
- Reticle verification is **not finished**: no flow verified, no flow saved, `reticle connect` not run.

## Product work completed (Phase 1)

Implemented the additive schema v3 canvas/widget slice while preserving keypad behavior:

- Backend: `lib/widgets/catalog.js`, `appearance.js`, `validate.js`, `templates.js`; `lib/datahub.js`; v3 migration/validation/repair in `lib/config.js`; canvas/page/widget/appearance/action WS handlers and `SET_VIEW` in `lib/ws.js`; HTTP catalog/templates endpoints, `/studio` alias, v3 export in `lib/http.js`; DataHub wiring in `server.js`.
- Frontend: `public/widget-api.js`, `public/widget-runtime.js`, `public/widgets/*.js` (11 widgets), `public/canvas.css`, `public/index.html` + `public/app.js` canvas rendering, `public/studio.html` / `studio.css` / `studio.js` Studio editor, `public/sw.js` cache v5 asset list.
- Tests: `test/widgets.test.js` (7), `test/config-v3.test.js` (5), `test/canvas-ws.test.js` (4); updated `test/config.test.js`, `test/reticle.test.js`.
- Research docs: `docs/research/phonebox-reverse-engineering.md`, `docs/research/phonebox-widget-catalog.md`, linked from both docs indexes.
- Architecture/status docs have **not** yet been updated for Phase 1.

### Browser smoke findings fixed

1. `public/studio.js` `applyRole()`: palette items stayed `draggable="false"` after a later role change (including operator → editor). Fixed by re-rendering the palette when `canEdit` changes after the catalog loaded. Verified in Playwright: palette drag onto the canvas then added a note at the drop cell.
2. `public/app.js` `renderActivePage()` canvas branch: never updated the page counter/name, so canvas pages showed stale `PAGE 02 / 04`. Fixed with `updatePageInfo(state.pageNumber, state.totalPages, state.pageName)`. Verified in Playwright: `PAGE 03 / 04` and page name `Smoke Lab`.

Smoke-tested successfully in Playwright: template creation (`Home`), widget selection, clock option toggles, geometry edit, duplicate/delete, blank canvas add/rename, palette click-add and drag-add, template append and replace, page reorder, unique Home toggle, global Glass appearance preset, main panel canvas rendering with 12 shortcut-grid buttons, keypad next/previous still working.

### Open product bug from smoke

- **Studio unlock from a remote read-only client did not elevate.** Repro environment: temp server bound `0.0.0.0:3456`, Playwright opened `http://192.168.1.6:3456/studio?token=...` (no editKey). Role showed `READ-ONLY`; unlock modal accepted the editor key, reconnected, but server log showed only:
  `Client connected from 192.168.1.6 (Role: operator)` with no `elevated to editor role`, and role badge stayed `READ-ONLY`.
  - Server integration test (`test/canvas-ws.test.js`) and a direct Node WS client sending `AUTH_EDIT` immediately on `open` both elevate correctly, so the AUTH_EDIT server path works.
  - Not yet determined whether the temp server env key differed, or Studio did not send/retry AUTH_EDIT, or a client ordering issue dropped it.
  - Suggested next step: reproduce with server log + browser console visible; defensively, in Studio resend `AUTH_EDIT` if an `INIT`/`STATE_UPDATE` arrives with `canEdit:false` while `editorKey` is set, and verify the user-visible flow with Reticle.
  - Smoke server on port 3456 was stopped. Temp data remains at `C:\Users\HP\AppData\Local\Temp\opencode\arya-smoke` (`profiles.json`, `server.log`, `server.err`).

- Minor unreproduced note: the first Playwright toggle click on a clock option appeared to toggle `Show weekday` instead of `Show seconds`; subsequent clicks on options 1, 2 and 1 again behaved correctly. Possibly a Playwright/layout race, but worth checking if option edits ever mis-target.

## Reticle setup (done so far)

1. `reticle init` was run in `E:\arya-dock`. It exited 1 after starting `npm run dev` and failing to detect the URL. The dev server it started is still listening on **port 3333** (`server.js` PID 9684 / npm wrapper 11928 at handoff). Do not start a second server on 3333.
2. Init changes in the working tree:
   - `package.json` + `package-lock.json`: `@reticlehq/browser` devDependency now `4.3.0` (exact).
   - Updated Reticle agent files/hooks: `AGENTS.md`, `RETICLE.md`, `.codex/hooks.json`, `.factory/hooks.json`, `.gemini/settings.json`, `.github/hooks/reticle-prompt-capture.json`.
   - Added untracked Reticle scaffolding: `.claude/`, `.windsurf/`, `CLAUDE.md`, `.reticle/request.json` (if present).
   - Generated root `reticle.local.js` (machine pairing token, gitignored).
3. **Project ID mismatch / Reticle issue:** init printed a connect snippet with `projectId: 'arya-dock-6eb3a838'`, but `.reticle.json` still has `arya-dock-4f274f15`, existing `public/index.html` uses `arya-dock-4f274f15`, `test/reticle.test.js` asserts it, and the 14 existing saved flows live under `.reticle/flows/arya-dock-4f274f15`. Keep using `arya-dock-4f274f15` for consistency. Consider reporting this init behavior with `npx @reticlehq/server feedback --agent ...`.
4. Existing offline Reticle integration was already in the repo:
   - `public/reticle.js` is the local ReticleSdk bundle (exposes `window.ReticleSdk.reticle`).
   - `public/index.html` has `<script src="/reticle.js"></script>` and then a module that imports `/reticle.local.js` and calls `window.ReticleSdk.reticle.connect({ projectId: 'arya-dock-4f274f15', token: local.token })`.
   - `/reticle.local.js` was 404 during smoke. Fixed by copying the generated root `reticle.local.js` to gitignored `public/reticle.local.js`. This is a machine-local secret — do not commit or print it.
   - `public/studio.html` has **no** Reticle snippet yet.
5. Dev server auth for Reticle testing:
   - URL base: `http://127.0.0.1:3333/` and `http://127.0.0.1:3333/studio`.
   - Default auth file: `C:\Users\HP\AppData\Roaming\arya-dock\auth.json`. Read pairing token/editor key with Node: `require('./lib/auth').loadOrCreateAuth(getDefaultAuthPath())`; do not put secrets in committed files.
   - The dev server may have migrated the default user profile to schema v3 on startup.
6. Reticle MCP state:
   - `reticle_intent` was recorded for this task (`C:\Users\HP\.reticle\unmatched\unnamed`).
   - `reticle_session {action:"list"}` first reported a scope problem (daemon folder differs from `E:\arya-dock`).
   - A lease succeeded with explicit URL/root/projectId:
     `reticle_run({ tool: "reticle_lease", args: { action: "acquire", url: "http://127.0.0.1:3333/?token=<pairing-token>", root: "E:\\arya-dock", projectId: "arya-dock-4f274f15" } })`
     → `ready: true`, `zeroInstall: true`, `cspWidenedFor: "ws://localhost:4400"`, notice: 14 saved flows exist and should be replayed with `reticle_verify {action:"flows"}`.
   - That lease was **released** at handoff; no active lease remains. Acquire again when resuming.
   - The released lease produced: `verified: "unknown"` / `nothing was checked` report from Reticle.

## Remaining Reticle steps (user's explicit request)

1. Wire the connect snippet into `public/studio.html` too (same pattern as `index.html` using `/reticle.js` + `/reticle.local.js`; add `.catch(() => {})` around the token import so it is inert if absent). If you prefer server-side dev-only injection in `lib/http.js`, keep existing `test/reticle.test.js` expectations intact.
2. Run `reticle doctor` from `E:\arya-dock` (also possible through MCP `reticle_run`). Close every gap the app allows:
   - **signals:** call `reticle.signal(name, data)` at user-visible committed outcomes. With the offline bundle that is `window.ReticleSdk?.reticle?.signal?.(name, data)`. Add signals for canvas/widget/page/appearance/template mutations and editor unlock (e.g. `canvas:widget-added`, `canvas:widget-updated`, `canvas:widget-deleted`, `canvas:page-created`, `canvas:page-deleted`, `canvas:page-reordered`, `canvas:appearance-updated`, `canvas:template-applied`, `studio:editor-unlocked`), or at minimum the outcome(s) used by the verified flow.
   - **stable test ids:** add `data-testid` to controls used by the flow (Studio tabs, palette items, canvas host, template buttons, add-page buttons, unlock controls, etc.).
   - **file:line source mapping:** check what doctor says for this vanilla no-build HTML app; there is no bundler plugin currently. Keep/init whatever plugin is applicable only if it does not break the zero-build app.
   - **app state:** register any client store with `reticle.registerStore(...)` only if doctor reports a gap for an actual store; there is no framework store in this app today.
3. Verify one real end-to-end user flow with `reticle_act_and_wait` whose final `until` names the end state (ideally a `{ kind: "signal", name: "..." }` signal). Confirm `verified: "yes"`; `unknown` is not a pass. The flow must survive as a saved replayable flow.
4. Run `reticle doctor` again and close remaining gaps it reports.
5. Run `reticle connect` to sign in, link the project, and sync the flow. Not yet done.
6. Final response should list what changed, remaining gaps and why, the verified flow and verdict, and include the Reticle run report block.

## Useful commands

```powershell
# in E:\arya-dock
npm test
npm run lint
node --test test\canvas-ws.test.js

# check existing dev server (started by reticle init)
Get-NetTCPConnection -State Listen -LocalPort 3333

# if the 3333 server is gone, start it in the background from E:\arya-dock:
npm run dev

# read local pairing token for the URL without putting it in files
node -e "const a=require('./lib/auth'); console.log(a.loadOrCreateAuth(a.getDefaultAuthPath()).pairingToken)"
```

## Constraints to keep

- Preserve all pre-existing WIP edits listed in the conversation checkpoint; all changes stay uncommitted unless the user asks for a commit.
- Do not introduce restricted platform-specific tokens outside `platform/` (enforced by `test/platform.test.js`), including in docs/handoff files.
- Reticle verification must be honest: only `verified: "yes"` is a pass; if blocked, report the blocker rather than claiming a pass.
