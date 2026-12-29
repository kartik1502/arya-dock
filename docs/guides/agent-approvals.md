# 🛡️ AI Agent Approvals & Hook Connectors

Arya Dock lets host AI coding agents emit permission prompts and questions to connected **Operator** and **Editor** clients so you can approve, choose options, or deny actions directly from your phone or tablet.

---

## 1. Agent Approvals Panel (`🛡️ AGENTS`)

- **Operator Mode:** Tap the **`🛡️ AGENTS`** pill in the top-right corner bar to view pending requests, connected agent status (read-only), and recent approval outcomes (`APPROVED`, `ANSWERED`, `DENIED`, `WITHDRAWN`, `EXPIRED`).
- **Editor Mode:** Click **`🛡️ AGENTS`** in the top header to view pending requests, toggle 1-click **Connect / Disconnect** for local agent hooks, and inspect recent approval history.

When an approval arrives:
- **Multi-option prompts** render each agent choice as a tactile button (for example, `Allow`, `Ask on PC`, `Deny`).
- **High-risk prompts** (`risk: "high"`) require a two-tap confirmation (`TAP AGAIN TO CONFIRM`) for non-deny actions.
- **Custom replies** (`custom: true`) display an inline text input so you can send a typed response back to the agent.

---

## 2. Supported Agent Connectors

| Agent | Config File | Events Wired |
| :--- | :--- | :--- |
| **Antigravity (`agy`)** | `~/.gemini/config/hooks.json` | `PreToolUse` & `PostToolUse` (`run_command`) |
| **Claude Code** | `~/.claude/settings.json` | `PermissionRequest` & `PostToolUse` |
| **Codex** | `~/.codex/hooks.json` (or `$CODEX_HOME/hooks.json`) | `PermissionRequest` |
| **HTTP / CLI** | Direct `POST /api/approvals` or `scripts/request-approval.js` | Custom scripts / MCP tools |

Connecting an agent writes only the hook command (`node ".../scripts/request-approval.js" --hook <agent> --url http://127.0.0.1:<port>`) atomically (`0o600`) without embedding pairing tokens or editor keys in hook config files.

---

## 3. Host CLI Helper (`scripts/request-approval.js`)

For custom scripts or CI/automation hooks:

```bash
node scripts/request-approval.js \
  --agent "Antigravity" \
  --title "Run database migration" \
  --command "npx prisma migrate deploy" \
  --risk high \
  --timeout 120000
```

Exit codes:
- `0`: `approved` or `answered`
- `2`: `denied`
- `3`: `expired`, `cancelled`, or error
