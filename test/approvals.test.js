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

test('Approvals broker: multi-option answers, custom reply, history ring buffer, and withdrawBySession', () => {
  const broker = createApprovalBroker({ maxHistory: 2, defaultTimeoutMs: 5000 });
  try {
    const q = broker.createRequest({
      agent: 'Claude Code',
      kind: 'question',
      title: 'Choose framework',
      session: 'sess-1',
      alwaysPattern: 'Bash(npm test:*)',
      custom: true,
      options: [
        { value: 'allow_once', label: 'Allow Once', style: 'primary' },
        { value: 'allow_always', label: 'Allow Always', description: 'npm test', style: 'secondary' },
        { value: 'deny', label: 'Deny', style: 'danger' }
      ]
    });
    assert.equal(q.ok, true);
    assert.equal(q.request.options.length, 3);
    assert.equal(q.request.alwaysPattern, 'Bash(npm test:*)');

    // Invalid value rejected
    const badVal = broker.resolveRequest(q.request.id, { decision: 'answer', value: '', decidedBy: 'op' });
    assert.equal(badVal.ok, false);
    assert.equal(badVal.code, 'INVALID_VALUE');

    // Valid option answer
    const goodVal = broker.resolveRequest(q.request.id, { decision: 'answer', value: 'allow_always', decidedBy: 'operator:192.168.1.4' });
    assert.equal(goodVal.ok, true);
    assert.equal(goodVal.result.status, 'answered');
    assert.equal(goodVal.result.value, 'allow_always');

    // Custom typed answer when custom: true
    const q2 = broker.createRequest({ agent: 'Antigravity', kind: 'question', title: 'Custom prompt', custom: true, session: 'sess-2' });
    const customAns = broker.resolveRequest(q2.request.id, { decision: 'answer', value: 'Use PostgreSQL', decidedBy: 'operator:192.168.1.4' });
    assert.equal(customAns.ok, true);
    assert.equal(customAns.result.value, 'Use PostgreSQL');

    // Withdraw by session (PC answered)
    const q3 = broker.createRequest({ agent: 'Claude Code', title: 'Run ls', session: 'sess-3' });
    const withdrawn = broker.withdrawBySession('sess-3', 'Claude Code', 'pc_answered');
    assert.equal(withdrawn.length, 1);
    assert.equal(withdrawn[0].status, 'withdrawn');
    assert.equal(broker.listPending().length, 0);

    // History ring buffer capped at maxHistory (2)
    const hist = broker.listHistory();
    assert.equal(hist.length, 2);
    assert.equal(hist[0].id, q3.request.id);
    assert.equal(hist[0].status, 'withdrawn');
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

test('Approvals broker: multi-option answers, custom reply, history ring buffer, and withdrawBySession', () => {
  const broker = createApprovalBroker({ maxHistory: 2, defaultTimeoutMs: 5000 });
  try {
    const q = broker.createRequest({
      agent: 'Claude Code',
      kind: 'question',
      title: 'Choose framework',
      session: 'sess-1',
      alwaysPattern: 'Bash(npm test:*)',
      custom: true,
      options: [
        { value: 'allow_once', label: 'Allow Once', style: 'primary' },
        { value: 'allow_always', label: 'Allow Always', description: 'npm test', style: 'secondary' },
        { value: 'deny', label: 'Deny', style: 'danger' }
      ]
    });
    assert.equal(q.ok, true);
    assert.equal(q.request.options.length, 3);
    assert.equal(q.request.alwaysPattern, 'Bash(npm test:*)');

    // Invalid value rejected
    const badVal = broker.resolveRequest(q.request.id, { decision: 'answer', value: '', decidedBy: 'op' });
    assert.equal(badVal.ok, false);
    assert.equal(badVal.code, 'INVALID_VALUE');

    // Valid option answer
    const goodVal = broker.resolveRequest(q.request.id, { decision: 'answer', value: 'allow_always', decidedBy: 'operator:192.168.1.4' });
    assert.equal(goodVal.ok, true);
    assert.equal(goodVal.result.status, 'answered');
    assert.equal(goodVal.result.value, 'allow_always');

    // Custom typed answer when custom: true
    const q2 = broker.createRequest({ agent: 'Antigravity', kind: 'question', title: 'Custom prompt', custom: true, session: 'sess-2' });
    const customAns = broker.resolveRequest(q2.request.id, { decision: 'answer', value: 'Use PostgreSQL', decidedBy: 'operator:192.168.1.4' });
    assert.equal(customAns.ok, true);
    assert.equal(customAns.result.value, 'Use PostgreSQL');

    // Withdraw by session (PC answered)
    const q3 = broker.createRequest({ agent: 'Claude Code', title: 'Run ls', session: 'sess-3' });
    const withdrawn = broker.withdrawBySession('sess-3', 'Claude Code', 'pc_answered');
    assert.equal(withdrawn.length, 1);
    assert.equal(withdrawn[0].status, 'withdrawn');
    assert.equal(broker.listPending().length, 0);

    // History ring buffer capped at maxHistory (2)
    const hist = broker.listHistory();
    assert.equal(hist.length, 2);
    assert.equal(hist[0].id, q3.request.id);
    assert.equal(hist[0].status, 'withdrawn');
  } finally {
    broker.clear();
  }
});
