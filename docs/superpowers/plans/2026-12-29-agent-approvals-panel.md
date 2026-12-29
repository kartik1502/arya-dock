# Agent Approvals Panel & Multi-Option Approvals Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an **Agent Approvals** panel (connecting local AI agents and reflecting live pending/resolved approval status) and upgrade the approval flow to support multi-option choices, optional custom replies, high-risk two-tap confirmation, and PC-side withdrawal.

**Architecture:** Extend `lib/approvals.js` with `kind`, `options[]`, `alwaysPattern`, `custom`, `highRisk`, `withdrawRequest`, and a bounded `history` ring buffer. Add `lib/agents.js` to inspect and safely configure local agent hooks (Claude Code `~/.claude/settings.json`, Codex `~/.codex/hooks.json`, plus Antigravity/HTTP status). Expose `/api/approvals/withdraw`, `/api/agents`, and `/api/agents/configure` in `lib/http.js`, sync `approvalHistory` & `agentsStatus` over `lib/ws.js`, and build the multi-option overlay + `#agentApprovalsModal` in `public/`.

**Tech Stack:** Node.js (`fs`, `path`, `os`, `http`, `ws`), vanilla HTML/CSS/JS, `node:test`, Reticle.

## Global Constraints

- Zero new npm dependencies.
- `operator` clients can view live pending approvals, agent connection status (read-only, no secrets/tokens exposed), and approval history, and can submit any decision (`approve`, `deny`, `answer` + `value`).
- `editor` privilege (`requireEditor: true`) is required for `POST /api/approvals`, `POST /api/approvals/withdraw`, `GET /api/agents`, and `POST /api/agents/configure`.
- All DOM rendering of untrusted/agent fields must use `textContent` (never `innerHTML`).
- Keep SonarCloud green: 0 bugs, 0 vulnerabilities, 0 code smells, 0 security hotspots, >80% coverage, <3% duplicated lines density.

---

### Task 1: Multi-Option & History Upgrade in `lib/approvals.js`

**Files:**
- Modify: `lib/approvals.js`
- Modify: `test/approvals.test.js`

**Interfaces:**
- `createRequest(input)` supports `kind` (`'permission' | 'question'`), `options` (up to 8 `{ value, label, description?, style? }`), `alwaysPattern` (string <=160), `custom` (boolean), `highRisk` (boolean), `session` (string <=80).
- `resolveRequest(id, { decision, value?, decidedBy })`:
  - `decision` in `['approve', 'deny', 'answer']`. When `options` are present, `value` is validated against `options[].value` (or non-empty sanitized text <=500 if `custom === true`).
  - Returns `{ id, status, decision, value, decidedBy, decidedAt }` and appends to bounded `history` (max 25).
- `withdrawRequest(id, reason = 'pc_answered')` -> settles pending entry with `status: 'withdrawn'`, `decision: null`, `value: null`, appends to `history`.
- `listHistory()` -> returns array copy of recent resolved entries.

---

### Task 2: Agent Hook Connectors (`lib/agents.js`)

**Files:**
- Create: `lib/agents.js`
- Create: `test/agents.test.js`

**Interfaces:**
- `getAgentsStatus({ claudeSettingsPath?, codexHooksPath?, url? })` -> `{ agents: [{ id, name, kind, connected, canConfigure, detail, commandHint }] }` (no secrets/tokens in output).
- `configureAgentHook(agentId, enable, { claudeSettingsPath?, codexHooksPath?, port? })` -> safely reads/creates/updates `~/.claude/settings.json` (`PermissionRequest` + `PostToolUse` pointing to `scripts/request-approval.js` / `/api/approvals/withdraw`) or `~/.codex/hooks.json` (`PermissionRequest`), preserving existing user keys and writing atomically.

---

### Task 3: HTTP & WebSocket Routes (`lib/http.js`, `lib/ws.js`, `server.js`)

**Files:**
- Modify: `lib/http.js` (add `POST /api/approvals/withdraw`, `GET /api/agents`, `POST /api/agents/configure`; update `GET /api/approvals` to return `{ pending, history }`)
- Modify: `lib/ws.js` (include `approvalHistory` and `agentsStatus` in `INIT`; handle `APPROVAL_DECISION` with optional `value`)
- Modify: `server.js` (wire `getAgentsStatus` / `broadcastApprovalEvent`)
- Modify: `test/approvals-http-ws.test.js`

---

### Task 4: Multi-Option Overlay & Agent Approvals Panel UI (`public/index.html`, `public/style.css`, `public/app.js`)

**Files:**
- Modify: `public/index.html` (upgrade `#aiApprovalOverlay` with `#approvalOptions`, `#approvalAlwaysPattern`, `#approvalCustomWrap`/`#approvalCustomInput`/`#btnApprovalSendCustom`; add `#btnOpenApprovals` in topbar, `#pbOpApprovals` in `#pbOperatorBar`, and `#agentApprovalsModal`)
- Modify: `public/style.css` (multi-option choice buttons, high-risk 2-tap state, `#agentApprovalsModal` sections for Pending, Connected Agents, and History)
- Modify: `public/app.js` (render dynamic `options[]`, 2-tap `highRisk` confirmation, custom text reply, live `pendingApprovals` + `approvalHistory` + `agentsStatus`, Editor connect/disconnect toggle via `POST /api/agents/configure`)
- Modify: `test/public-app.test.js`

---

### Task 5: Full Verification & CI/SonarCloud Gate

- Run `npm run lint`, `npm test` (with LCOV coverage >80%), `npm run test:reticle`.
- Commit, push to `main`, and verify `CI`, `Security Scan`, `SonarQube Cloud`, and `SonarCloud` (`0` issues, `>80%` coverage, `<3%` duplication).
