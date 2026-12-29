'use strict';

const crypto = require('node:crypto');

const ALLOWED_RISKS = new Set(['low', 'medium', 'high']);

function sanitizeText(value, maxLen, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

/**
 * In-memory broker for host AI agent approval requests resolved by connected clients.
 */
function createApprovalBroker({
  maxPending = 50,
  defaultTimeoutMs = 120000,
  maxTimeoutMs = 240000,
  onEmit = null,
  onResolve = null
} = {}) {
  const entries = new Map();

  function settleEntry(entry, result) {
    if (!entry || entry.settled) return null;
    entry.settled = true;
    entry.result = result;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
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

    const now = Date.now();
    const request = {
      id: crypto.randomUUID(),
      agent: sanitizeText(input.agent, 64, 'AI Agent'),
      title: sanitizeText(input.title, 140, 'Approval Required'),
      command: sanitizeText(input.command, 2000, ''),
      description: sanitizeText(input.description, 1000, ''),
      risk,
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

  function resolveRequest(id, { decision, decidedBy = 'client' } = {}) {
    if (decision !== 'approve' && decision !== 'deny') {
      return { ok: false, code: 'INVALID_DECISION', message: 'Decision must be "approve" or "deny"' };
    }
    const entry = typeof id === 'string' ? entries.get(id) : null;
    if (!entry) {
      return { ok: false, code: 'NOT_FOUND', message: 'Approval request not found' };
    }
    if (entry.settled) {
      return { ok: false, code: 'ALREADY_RESOLVED', message: 'Approval request already resolved' };
    }

    const result = settleEntry(entry, {
      id: entry.request.id,
      status: decision === 'approve' ? 'approved' : 'denied',
      decision,
      decidedBy: sanitizeText(String(decidedBy || 'client'), 96, 'client'),
      decidedAt: Date.now()
    });
    return { ok: true, result };
  }

  function cancelRequest(id, reason = 'cancelled') {
    const entry = typeof id === 'string' ? entries.get(id) : null;
    if (!entry) {
      return { ok: false, code: 'NOT_FOUND', message: 'Approval request not found' };
    }
    if (entry.settled) {
      return { ok: false, code: 'ALREADY_RESOLVED', message: 'Approval request already resolved' };
    }
    const result = settleEntry(entry, {
      id: entry.request.id,
      status: 'cancelled',
      decision: null,
      decidedBy: sanitizeText(String(reason || 'cancelled'), 96, 'cancelled'),
      decidedAt: Date.now()
    });
    return { ok: true, result };
  }

  function listPending() {
    const out = [];
    for (const entry of entries.values()) {
      if (!entry.settled) out.push({ ...entry.request });
    }
    return out;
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
    listPending,
    waitForDecision,
    clear
  };
}

module.exports = {
  createApprovalBroker
};
