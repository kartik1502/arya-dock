'use strict';

const crypto = require('node:crypto');

const ALLOWED_RISKS = new Set(['low', 'medium', 'high']);
const ALLOWED_KINDS = new Set(['permission', 'question']);
const ALLOWED_OPTION_STYLES = new Set(['primary', 'danger', 'secondary']);
const ALLOWED_DECISIONS = new Set(['approve', 'deny', 'answer']);

function sanitizeText(value, maxLen, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function sanitizeOptions(rawOptions) {
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) return [];
  const out = [];
  for (const item of rawOptions) {
    if (!item || typeof item !== 'object') continue;
    const value = sanitizeText(String(item.value ?? ''), 120, '');
    const label = sanitizeText(String(item.label ?? value), 80, '');
    if (!value || !label) continue;
    const style = ALLOWED_OPTION_STYLES.has(item.style) ? item.style : 'secondary';
    const description = sanitizeText(item.description, 160, '');
    out.push({ value, label, description, style });
    if (out.length >= 8) break;
  }
  return out;
}

/**
 * In-memory broker for host AI agent approval requests resolved by connected clients.
 */
function createApprovalBroker({
  maxPending = 50,
  maxHistory = 25,
  defaultTimeoutMs = 120000,
  maxTimeoutMs = 240000,
  onEmit = null,
  onResolve = null
} = {}) {
  const entries = new Map();
  const history = [];

  function recordHistory(entry, result) {
    const item = {
      id: result.id,
      agent: entry.request.agent,
      title: entry.request.title,
      command: entry.request.command,
      kind: entry.request.kind,
      risk: entry.request.risk,
      session: entry.request.session,
      status: result.status,
      decision: result.decision,
      value: result.value ?? null,
      decidedBy: result.decidedBy,
      decidedAt: result.decidedAt
    };
    history.unshift(item);
    if (history.length > maxHistory) {
      history.length = maxHistory;
    }
  }

  function settleEntry(entry, result) {
    if (!entry || entry.settled) return null;
    entry.settled = true;
    entry.result = result;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    recordHistory(entry, result);
    const waiters = entry.waiters.splice(0, entry.waiters.length);
    for (const w of waiters) {
      w.cleanup();
      w.resolve(result);
    }
    if (typeof onResolve === 'function') {
      try { onResolve(result); } catch (_) {}
    }
    return result;
  }

  function countPending() {
    let count = 0;
    for (const entry of entries.values()) {
      if (!entry.settled) count++;
    }
    return count;
  }

  function createRequest(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, code: 'INVALID_INPUT', message: 'Approval payload must be an object' };
    }
    if (countPending() >= maxPending) {
      return { ok: false, code: 'TOO_MANY_PENDING', message: 'Too many pending approval requests' };
    }

    const rawTimeout = Number(input.timeoutMs);
    const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0
      ? Math.max(20, Math.min(Math.floor(rawTimeout), maxTimeoutMs))
      : defaultTimeoutMs;

    const rawRisk = typeof input.risk === 'string' ? input.risk.trim().toLowerCase() : 'medium';
    const risk = ALLOWED_RISKS.has(rawRisk) ? rawRisk : 'medium';
    const rawKind = typeof input.kind === 'string' ? input.kind.trim().toLowerCase() : 'permission';
    const kind = ALLOWED_KINDS.has(rawKind) ? rawKind : 'permission';
    const options = sanitizeOptions(input.options);

    const now = Date.now();
    const request = {
      id: crypto.randomUUID(),
      agent: sanitizeText(input.agent, 64, 'AI Agent'),
      title: sanitizeText(input.title, 140, 'Approval Required'),
      command: sanitizeText(input.command, 2000, ''),
      description: sanitizeText(input.description, 1000, ''),
      kind,
      risk,
      options,
      alwaysPattern: sanitizeText(input.alwaysPattern, 160, ''),
      custom: Boolean(input.custom),
      session: sanitizeText(input.session, 80, ''),
      createdAt: now,
      expiresAt: now + timeoutMs,
      timeoutMs
    };

    const entry = {
      request,
      settled: false,
      result: null,
      waiters: [],
      timer: null
    };

    entry.timer = setTimeout(() => {
      settleEntry(entry, {
        id: request.id,
        status: 'expired',
        decision: null,
        value: null,
        decidedBy: 'timeout',
        decidedAt: Date.now()
      });
    }, timeoutMs);
    if (typeof entry.timer.unref === 'function') {
      entry.timer.unref();
    }

    entries.set(request.id, entry);

    if (typeof onEmit === 'function') {
      try { onEmit({ ...request }); } catch (_) {}
    }

    return { ok: true, request: { ...request } };
  }

  function validateDecisionValue(entry, decision, rawValue) {
    if (decision === 'deny') {
      return { ok: true, value: null };
    }
    const hasOptions = Array.isArray(entry.request.options) && entry.request.options.length > 0;
    const cleanValue = rawValue === undefined || rawValue === null ? '' : sanitizeText(String(rawValue), 500, '');

    if (decision === 'approve' && !cleanValue) {
      return { ok: true, value: null };
    }
    if (hasOptions && entry.request.options.some(o => o.value === cleanValue)) {
      return { ok: true, value: cleanValue };
    }
    if (entry.request.custom && cleanValue) {
      return { ok: true, value: cleanValue };
    }
    return { ok: false, code: 'INVALID_VALUE', message: 'Selected option or answer value is invalid' };
  }

  function resolveRequest(id, { decision, value, decidedBy = 'client' } = {}) {
    if (!ALLOWED_DECISIONS.has(decision)) {
      return { ok: false, code: 'INVALID_DECISION', message: 'Decision must be "approve", "deny", or "answer"' };
    }
    const entry = typeof id === 'string' ? entries.get(id) : null;
    if (!entry) {
      return { ok: false, code: 'NOT_FOUND', message: 'Approval request not found' };
    }
    if (entry.settled) {
      return { ok: false, code: 'ALREADY_RESOLVED', message: 'Approval request already resolved' };
    }

    const valCheck = validateDecisionValue(entry, decision, value);
    if (!valCheck.ok) {
      return valCheck;
    }

    let status = 'approved';
    if (decision === 'deny') status = 'denied';
    else if (decision === 'answer') status = 'answered';

    const result = settleEntry(entry, {
      id: entry.request.id,
      status,
      decision,
      value: valCheck.value,
      decidedBy: sanitizeText(String(decidedBy || 'client'), 96, 'client'),
      decidedAt: Date.now()
    });
    return { ok: true, result };
  }

  function cancelRequest(id, reason = 'cancelled', status = 'cancelled') {
    const entry = typeof id === 'string' ? entries.get(id) : null;
    if (!entry) {
      return { ok: false, code: 'NOT_FOUND', message: 'Approval request not found' };
    }
    if (entry.settled) {
      return { ok: false, code: 'ALREADY_RESOLVED', message: 'Approval request already resolved' };
    }
    const finalStatus = status === 'withdrawn' ? 'withdrawn' : 'cancelled';
    const result = settleEntry(entry, {
      id: entry.request.id,
      status: finalStatus,
      decision: null,
      value: null,
      decidedBy: sanitizeText(String(reason || finalStatus), 96, finalStatus),
      decidedAt: Date.now()
    });
    return { ok: true, result };
  }

  function withdrawBySession(session, agent = '', reason = 'pc_answered') {
    const targetSession = sanitizeText(session, 80, '');
    if (!targetSession) return [];
    const targetAgent = sanitizeText(agent, 64, '').toLowerCase();
    const results = [];
    for (const entry of entries.values()) {
      if (entry.settled) continue;
      if (entry.request.session !== targetSession) continue;
      if (targetAgent && entry.request.agent.toLowerCase() !== targetAgent) continue;
      const settled = cancelRequest(entry.request.id, reason, 'withdrawn');
      if (settled.ok) results.push(settled.result);
    }
    return results;
  }

  function listPending() {
    const out = [];
    for (const entry of entries.values()) {
      if (!entry.settled) out.push({ ...entry.request });
    }
    return out;
  }

  function listHistory() {
    return history.map(item => ({ ...item }));
  }

  function waitForDecision(id, signal) {
    const entry = typeof id === 'string' ? entries.get(id) : null;
    if (!entry) {
      return Promise.resolve({ id: String(id || ''), status: 'not_found', decision: null, decidedBy: null, decidedAt: Date.now() });
    }
    if (entry.settled) {
      return Promise.resolve(entry.result);
    }
    if (signal && signal.aborted) {
      return Promise.reject(new Error('Approval wait aborted'));
    }

    return new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        cleanup: () => {
          if (signal && onAbort) {
            signal.removeEventListener('abort', onAbort);
          }
        }
      };

      const onAbort = () => {
        const idx = entry.waiters.indexOf(waiter);
        if (idx !== -1) entry.waiters.splice(idx, 1);
        if (entry.waiters.length === 0 && entry.timer && typeof entry.timer.unref === 'function') {
          entry.timer.unref();
        }
        waiter.cleanup();
        reject(new Error('Approval wait aborted'));
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      if (entry.timer && typeof entry.timer.ref === 'function') {
        entry.timer.ref();
      }
      entry.waiters.push(waiter);
    });
  }

  function clear() {
    for (const entry of entries.values()) {
      if (!entry.settled) {
        settleEntry(entry, {
          id: entry.request.id,
          status: 'cancelled',
          decision: null,
          decidedBy: 'server_shutdown',
          decidedAt: Date.now()
        });
      }
    }
    entries.clear();
  }

  return {
    createRequest,
    resolveRequest,
    cancelRequest,
    withdrawBySession,
    listPending,
    listHistory,
    waitForDecision,
    clear
  };
}

module.exports = {
  createApprovalBroker
};
