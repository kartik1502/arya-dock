'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApprovalBroker } = require('../lib/approvals');

test('Approvals broker: createRequest, waitForDecision, and single-winner resolveRequest', async () => {
  const emitted = [];
  const resolved = [];
  const broker = createApprovalBroker({
    defaultTimeoutMs: 5000,
    onEmit: (req) => emitted.push(req),
    onResolve: (res) => resolved.push(res)
  });

  try {
    const created = broker.createRequest({
      agent: 'Antigravity',
      title: 'Run database migration',
      command: 'npx prisma migrate deploy',
      description: 'Applies pending SQL migrations',
      risk: 'high'
    });
    assert.equal(created.ok, true);
    assert.ok(created.request.id);
    assert.equal(created.request.agent, 'Antigravity');
    assert.equal(created.request.risk, 'high');
    assert.equal(emitted.length, 1);
    assert.equal(broker.listPending().length, 1);

    const waitPromise = broker.waitForDecision(created.request.id);

    const invalid = broker.resolveRequest(created.request.id, { decision: 'maybe', decidedBy: 'op' });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, 'INVALID_DECISION');

    const res = broker.resolveRequest(created.request.id, { decision: 'approve', decidedBy: 'operator:192.168.1.50' });
    assert.equal(res.ok, true);
    assert.equal(res.result.status, 'approved');
    assert.equal(res.result.decision, 'approve');
    assert.equal(res.result.decidedBy, 'operator:192.168.1.50');

    const waited = await waitPromise;
    assert.equal(waited.status, 'approved');
    assert.equal(resolved.length, 1);
    assert.equal(broker.listPending().length, 0);

    // Duplicate resolution rejected
    const dup = broker.resolveRequest(created.request.id, { decision: 'deny', decidedBy: 'editor:127.0.0.1' });
    assert.equal(dup.ok, false);
    assert.equal(dup.code, 'ALREADY_RESOLVED');

    // Unknown ID rejected
    const missing = broker.resolveRequest('missing-id', { decision: 'deny', decidedBy: 'editor:127.0.0.1' });
    assert.equal(missing.ok, false);
    assert.equal(missing.code, 'NOT_FOUND');
  } finally {
    broker.clear();
  }
});

test('Approvals broker: TTL expiration, maxPending cap, cancelRequest, and abort signal', async () => {
  const broker = createApprovalBroker({ maxPending: 2, defaultTimeoutMs: 1000, maxTimeoutMs: 5000 });
  try {
    // Expiry
    const exp = broker.createRequest({ title: 'Expiring task', timeoutMs: 40 });
    assert.equal(exp.ok, true);
    const expResult = await broker.waitForDecision(exp.request.id);
    assert.equal(expResult.status, 'expired');
    assert.equal(expResult.decision, null);

    // Max pending cap
    const r1 = broker.createRequest({ title: 'One', timeoutMs: 5000 });
    const r2 = broker.createRequest({ title: 'Two', timeoutMs: 5000 });
    const r3 = broker.createRequest({ title: 'Three', timeoutMs: 5000 });
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, false);
    assert.equal(r3.code, 'TOO_MANY_PENDING');

    // Abort signal detaches waiter cleanly
    const ac = new AbortController();
    const abortWait = broker.waitForDecision(r1.request.id, ac.signal);
    ac.abort();
    await assert.rejects(abortWait, /aborted/i);

    // Cancel clears pending request
    const cancelled = broker.cancelRequest(r1.request.id, 'client_disconnected');
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.result.status, 'cancelled');
    assert.equal(broker.listPending().length, 1);

    // waitForDecision on unknown ID
    const unknownWait = await broker.waitForDecision('does-not-exist');
    assert.equal(unknownWait.status, 'not_found');
  } finally {
    broker.clear();
  }
});
