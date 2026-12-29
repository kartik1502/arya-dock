# AI Agent Remote Approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Emit AI agent approval requests from the host system to connected Arya Dock clients (including read-only `operator` clients) so they can approve or deny them remotely and unblock the host agent.

**Architecture:** A minimal in-memory approval broker (`lib/approvals.js`) holds pending requests in a `Map` with server-generated UUIDs, bounded queue size, TTL timeouts, and single-winner resolution. Host agents submit approvals via `POST /api/approvals` (editor/localhost-only, blocking long-poll with `res.on('close')` abort/cancel cleanup), `lib/ws.js` broadcasts `APPROVAL_REQUEST` / `APPROVAL_RESOLVED` (and `INIT.pendingApprovals`) to authenticated clients, and `public/app.js` renders `#aiApprovalOverlay` where either `operator` or `editor` can tap Approve or Deny.

**Tech Stack:** Node.js (`http`, `ws`, `crypto`), vanilla HTML/CSS/JS frontend, `node:test` + Reticle verification.

## Global Constraints

- Zero new npm dependencies.
- Both `operator` and `editor` authenticated WebSocket clients must be able to receive and resolve AI agent approvals; `POST /api/approvals` requires `editor` privilege (`requireEditor: true`) so remote operators cannot spoof prompts.
- Every SonarCloud gate must stay green: 0 bugs, 0 vulnerabilities, 0 code smells, 0 security hotspots, >80% coverage, <3% duplicated lines density.
- All user-supplied text rendered in DOM must use `textContent` (never `innerHTML`), and all logged IDs/agent names must strip control characters (`[\r\n\x00-\x1f\x7f]`).

---

### Task 1: In-Memory Approval Broker (`lib/approvals.js`)

**Files:**
- Create: `lib/approvals.js`
- Test: `test/approvals.test.js`

**Interfaces:**
- Produces: `createApprovalBroker({ maxPending = 50, defaultTimeoutMs = 120000, maxTimeoutMs = 240000, onEmit, onResolve })`
  - `createRequest(input)` -> `{ ok: true, request }` or `{ ok: false, code: 'TOO_MANY_PENDING' | 'INVALID_INPUT', message }`.
    - `input`: `{ agent?, title?, command?, description?, risk?, timeoutMs? }`.
    - Server-generates `id = crypto.randomUUID()`.
    - Sanitizes strings (`agent` max 64, `title` max 140, `command` max 2000, `description` max 1000; `risk` in `['low', 'medium', 'high']` default `'medium'`; `timeoutMs` clamped to `[1000, maxTimeoutMs]`).
    - Attaches `waitForDecision` BEFORE calling `onEmit(request)` (no emit-before-waiter race).
  - `resolveRequest(id, { decision, decidedBy })` -> `{ ok: true, result }` or `{ ok: false, code: 'INVALID_DECISION' | 'NOT_FOUND' | 'ALREADY_RESOLVED', message }`.
    - `decision` must be `'approve'` or `'deny'`, mapping to `status: 'approved' | 'denied'`.
  - `cancelRequest(id, reason)` -> resolves pending request with `status: 'cancelled'`, `decision: null`, `decidedBy: reason || 'cancelled'`.
  - `listPending()` -> array of pending request snapshots.
  - `waitForDecision(id, signal)` -> Promise resolving to `{ id, status, decision, decidedBy, decidedAt }` (immediately resolves if already settled; rejects/cleans up on `signal` abort).
  - `clear()` -> cancels all pending requests and clears all `unref()`ed timers.

---

### Task 2: HTTP API Endpoints (`lib/http.js` & `server.js`)

**Files:**
- Modify: `server.js` (instantiate `createApprovalBroker` with `wsManager?.wss` guards, pass `approvalBroker` into `createHttpHandler` & `wsContext`, call `approvalBroker.clear()` in `close()`)
- Modify: `lib/http.js` (extract shared `readJsonBody(req, res, { maxBytes })` helper; add `POST /api/approvals` and `GET /api/approvals`)
- Test: `test/approvals-http.test.js`

**Interfaces:**
- `POST /api/approvals`: guarded by `guardApiRoute(['POST'], { requireEditor: true })`. Reads JSON body (max 64 KB) via `readJsonBody`. Calls `req.setTimeout(0)` and `res.setTimeout(0)`. Attaches `res.on('close', ...)` (when `!res.writableEnded`) to abort and call `approvalBroker.cancelRequest(reqRecord.id, 'client_disconnected')`. Waits on `waitForDecision` and responds `200` with `{ id, status, decision, decidedBy, decidedAt }`.
- `GET /api/approvals`: guarded by `guardApiRoute(['GET', 'HEAD'])`. Responds `200` via `sendJsonNoCache({ pending: approvalBroker.listPending() })`.

---

### Task 3: WebSocket Broadcast & Operator Decision (`lib/ws.js` & `server.js`)

**Files:**
- Modify: `lib/ws.js` (include `pendingApprovals` in `sendClientState` only when `messageType === 'INIT'`; export `broadcastApprovalEvent(wss, type, payload)`; handle `APPROVAL_DECISION` for both `operator` and `editor`)
- Test: `test/approvals-ws.test.js`

**Interfaces:**
- Server -> Client: `INIT.pendingApprovals`, `APPROVAL_REQUEST` (`{ type: 'APPROVAL_REQUEST', request }`), `APPROVAL_RESOLVED` (`{ type: 'APPROVAL_RESOLVED', id, status, decision, decidedBy, decidedAt }`).
- Client -> Server: `APPROVAL_DECISION` (`{ type: 'APPROVAL_DECISION', id, decision: 'approve' | 'deny' }`), deriving `decidedBy = "${ws.role}:${clientIp}"`. On failure, responds with `{ type: 'ERROR', code, message }`.

---

### Task 4: Operator & Editor Approval UI (`public/index.html`, `public/style.css`, `public/app.js`)

**Files:**
- Modify: `public/index.html` (add `#aiApprovalOverlay` with `#approvalAgentBadge`, `#approvalQueueBadge`, `#approvalTitle`, `#approvalCommand`, `#approvalDescription`, `#btnApprovalApprove`, `#btnApprovalDeny`)
- Modify: `public/style.css` (tactile, swipe-safe `touch-action: manipulation`, high-contrast operator/editor modal)
- Modify: `public/app.js` (FIFO `pendingApprovals` queue, `INIT.pendingApprovals` + `APPROVAL_REQUEST` + `APPROVAL_RESOLVED` handlers, reuse `sendWsMessage()`, `triggerHaptic()`, `emitDeckSignal()`, `textContent`-only rendering)
- Modify: `test/public-app.test.js`

---

### Task 5: Host CLI Helper (`scripts/request-approval.js`) & Full Verification

**Files:**
- Create: `scripts/request-approval.js` (uses `getDefaultAuthPath()` from `lib/auth.js`, supports `--agent`, `--title`, `--command`, `--description`, `--risk`, `--timeout`, `--url`, `--token`, plus optional `stdin` JSON; exits `0` on `approved`, `2` on `denied`, `3` on `expired`/`cancelled`/error)
- Create: `test/request-approval.test.js`
- Verify: `npm run lint`, `npm test`, `npm run test:reticle`, LCOV >80%, Reticle live UI verification, commit, push, and confirm CI + SonarCloud green.
