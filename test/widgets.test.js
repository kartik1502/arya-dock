'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  WIDGET_CATEGORIES,
  getWidgetMeta,
  isKnownWidgetType,
  listWidgets,
  getOptionSpec,
  getDefaultOptions
} = require('../lib/widgets/catalog');
const {
  APPEARANCE_THEMES,
  APPEARANCE_STYLES,
  GLOBAL_APPEARANCE_DEFAULTS,
  BACKGROUND_DEFAULTS,
  validateAppearance,
  validateBackground
} = require('../lib/widgets/appearance');
const {
  GRID_COLS,
  GRID_ROWS_MAX,
  UPRIGHT_COLS,
  MAX_WIDGETS_PER_CANVAS_PAGE,
  rectsOverlap,
  findOverlap,
  findFreeSpot,
  generateWidgetId,
  validateWidget,
  validateCanvasPage
} = require('../lib/widgets/validate');
const { getTemplates, getTemplate, TEMPLATE_DEFINITIONS } = require('../lib/widgets/templates');
const { createOsMetricsSampler, computeCpuPercent, createDataHub, CHANNELS } = require('../lib/datahub');

const EXPECTED_WIDGETS = [
  'clock', 'label', 'note', 'checklist', 'counter', 'countdown',
  'stat', 'gauge', 'chart', 'meters', 'topprocs', 'processes', 'media',
  'progress', 'image', 'shortcut-grid', 'button'
];
const EXPECTED_TEMPLATES = ['home', 'dashboard', 'clock', 'deck', 'focus', 'daily', 'system', 'procs', 'music'];

test('Widget catalog: built-in widgets with complete metadata and defaults', () => {
  const widgets = listWidgets();
  assert.equal(widgets.length, EXPECTED_WIDGETS.length);
  assert.deepEqual(widgets.map(w => w.type).sort(), EXPECTED_WIDGETS.slice().sort());
  assert.ok(Array.isArray(WIDGET_CATEGORIES));
  assert.ok(WIDGET_CATEGORIES.length >= 3);
  assert.ok(WIDGET_CATEGORIES.includes('Recent') === false, 'Recent is a client-side pseudo-category');

  for (const type of EXPECTED_WIDGETS) {
    assert.equal(isKnownWidgetType(type), true);
    assert.equal(isKnownWidgetType(`${type}-bogus`), false);
    const listed = widgets.find(w => w.type === type);
    assert.ok(listed, `${type} must be listed with a type field`);
    const meta = getWidgetMeta(type);
    assert.ok(meta, `${type} metadata must exist`);
    assert.equal(listed.name, meta.name);
    assert.equal(typeof meta.name, 'string');
    assert.equal(typeof meta.description, 'string');
    assert.equal(typeof meta.icon, 'string');
    assert.ok(WIDGET_CATEGORIES.includes(meta.category), `${type} category must be listed`);
    assert.ok(meta.size && Number.isInteger(meta.size.w) && Number.isInteger(meta.size.h));
    assert.ok(meta.size.minW >= 1 && meta.size.maxW <= GRID_COLS);
    assert.ok(meta.size.minH >= 1 && meta.size.maxH <= GRID_ROWS_MAX);
    assert.ok(meta.size.w >= meta.size.minW && meta.size.w <= meta.size.maxW);
    assert.ok(meta.size.h >= meta.size.minH && meta.size.h <= meta.size.maxH);
    assert.ok(Array.isArray(meta.options) && meta.options.length > 0, `${type} must declare options`);
    assert.ok(Array.isArray(meta.needs));

    const defaults = getDefaultOptions(type);
    for (const spec of meta.options) {
      assert.equal(typeof spec.key, 'string');
      assert.equal(typeof spec.label, 'string');
      assert.ok(typeof spec.type === 'string');
      assert.ok(Object.prototype.hasOwnProperty.call(defaults, spec.key), `${type}.${spec.key} needs a default`);
      assert.equal(getOptionSpec(type, spec.key), spec);
    }
  }

  // Every widget declaring needs must only depend on valid DataHub channels.
  for (const meta of widgets) {
    for (const channel of meta.needs) {
      assert.ok(CHANNELS.includes(channel), `${meta.type} declares unknown channel ${channel}`);
    }
  }
  assert.deepEqual(getWidgetMeta('stat').needs, ['metrics']);
  assert.equal(getDefaultOptions('countdown').minutes, 5);
  assert.deepEqual(getDefaultOptions('checklist').items, ['First item', 'Second item', 'Third item']);
  assert.deepEqual(getDefaultOptions('unknown-type'), {});
});

test('Widget templates: built-in canvas templates validate strictly without overlaps', () => {
  const templates = getTemplates();
  assert.equal(templates.length, EXPECTED_TEMPLATES.length);
  assert.deepEqual(templates.map(t => t.id).sort(), EXPECTED_TEMPLATES.slice().sort());
  assert.deepEqual(TEMPLATE_DEFINITIONS.map(t => t.id).sort(), EXPECTED_TEMPLATES.slice().sort());

  for (const tpl of templates) {
    assert.equal(typeof tpl.name, 'string');
    assert.equal(typeof tpl.icon, 'string');
    assert.equal(typeof tpl.description, 'string');
    assert.deepEqual(getTemplate(tpl.id), tpl);
    assert.equal(tpl.page.kind, 'canvas');
    assert.ok(Array.isArray(tpl.page.widgets) && tpl.page.widgets.length >= 2, `${tpl.id} should have widgets`);
    assert.ok(tpl.page.widgets.every(w => isKnownWidgetType(w.type)));

    const res = validateCanvasPage({ ...tpl.page, id: `tpl-${tpl.id}` }, {
      repair: false,
      pageIndex: 0,
      pageNumber: 1,
      defaultId: `tpl-${tpl.id}`,
      seenIds: new Set()
    });
    assert.equal(res.valid, true, `${tpl.id} must validate: ${res.error || ''}`);
    assert.equal(res.changed, false, `${tpl.id} must already be normalized`);
    assert.equal(res.page.id, `tpl-${tpl.id}`);
    for (let i = 0; i < res.page.widgets.length; i++) {
      const a = res.page.widgets[i];
      assert.ok(a.x >= 0 && a.x + a.w <= GRID_COLS, `${tpl.id}:${a.id} x bounds`);
      assert.ok(a.y >= 0 && a.y + a.h <= GRID_ROWS_MAX, `${tpl.id}:${a.id} y bounds`);
      for (let j = i + 1; j < res.page.widgets.length; j++) {
        const b = res.page.widgets[j];
        assert.equal(rectsOverlap(a, b), false, `${tpl.id}: ${a.id} overlaps ${b.id}`);
        assert.notEqual(a.id, b.id);
      }
    }
  }
  assert.equal(getTemplate('missing'), null);
  assert.equal(getTemplate(null), null);
});

test('Appearance validation: global defaults, sparse page/widget scopes, and strict rejection', () => {
  assert.deepEqual(APPEARANCE_THEMES, ['cockpit', 'original']);
  assert.deepEqual(APPEARANCE_STYLES, ['default', 'cards', 'flat', 'borderless', 'seamless', 'glass']);

  const empty = validateAppearance(undefined, { scope: 'global' });
  assert.equal(empty.valid, true);
  assert.deepEqual(empty.value, GLOBAL_APPEARANCE_DEFAULTS);

  const full = validateAppearance({ theme: 'original', accent: '#ABCDEF', radius: 18, gap: 10, fontScale: 110.4, border: false }, { scope: 'global' });
  assert.equal(full.valid, true);
  assert.equal(full.value.accent, '#abcdef');
  assert.equal(full.value.radius, 18);
  assert.equal(full.value.gap, 10);
  assert.equal(full.value.fontScale, 110);
  assert.equal(full.value.border, false);
  assert.equal(full.value.shadow, true);

  // Strict rejections
  assert.equal(validateAppearance({ bogus: 1 }, { scope: 'global' }).valid, false);
  assert.equal(validateAppearance({ accent: 'red' }, { scope: 'page' }).valid, false);
  assert.equal(validateAppearance({ radius: 100 }, { scope: 'page' }).valid, false);
  assert.equal(validateAppearance({ fontScale: 10 }, { scope: 'global' }).valid, false);
  assert.equal(validateAppearance({ style: 'neon' }, { scope: 'global' }).valid, false);
  assert.equal(validateAppearance({ theme: 'original' }, { scope: 'page' }).valid, false, 'page scope cannot set theme');
  assert.equal(validateAppearance({ gap: 4 }, { scope: 'widget' }).valid, false, 'widget scope cannot set gap');
  assert.equal(validateAppearance('not-an-object', { scope: 'global' }).valid, false);

  // Sparse scopes: null/undefined -> null, unset keys omitted
  assert.equal(validateAppearance(null, { scope: 'page' }).value, null);
  assert.equal(validateAppearance({}, { scope: 'widget' }).value, null);
  assert.deepEqual(validateAppearance({ accent: '#112233', radius: null, padding: 6 }, { scope: 'page' }).value, {
    accent: '#112233',
    padding: 6
  });
  assert.deepEqual(validateAppearance({ style: 'glass', border: false }, { scope: 'widget' }).value, {
    style: 'glass',
    border: false
  });

  // Repair mode strips invalid / unknown values instead of rejecting
  const repaired = validateAppearance({ accent: 'nope', bogus: true, radius: 12 }, { scope: 'page', repair: true });
  assert.equal(repaired.valid, true);
  assert.equal(repaired.changed, true);
  assert.deepEqual(repaired.value, { radius: 12 });
  const repairedGlobal = validateAppearance({ radius: 'bad', theme: 'original' }, { scope: 'global', repair: true });
  assert.equal(repairedGlobal.valid, true);
  assert.equal(repairedGlobal.value.radius, GLOBAL_APPEARANCE_DEFAULTS.radius);
  assert.equal(repairedGlobal.value.theme, 'original');

  // Background descriptor
  assert.deepEqual(validateBackground(null).value, BACKGROUND_DEFAULTS);
  assert.equal(validateBackground({ source: 'video' }).valid, false);
  assert.equal(validateBackground({ source: 'color', color: 'blue' }).valid, false);
  assert.equal(validateBackground({ source: 'gradient', dim: 150 }).valid, false);
  const bg = validateBackground({ source: 'gradient', from: '#112233', to: '#AABBCC', dim: 55.6, blur: 4 });
  assert.equal(bg.valid, true);
  assert.equal(bg.value.from, '#112233');
  assert.equal(bg.value.to, '#aabbcc');
  assert.equal(bg.value.dim, 56);
  assert.equal(bg.value.blur, 4);
  const repairedBg = validateBackground({ source: 'color', color: 'bad', dim: -2 }, { repair: true });
  assert.equal(repairedBg.valid, true);
  assert.equal(repairedBg.value.color, BACKGROUND_DEFAULTS.color);
  assert.equal(repairedBg.value.dim, BACKGROUND_DEFAULTS.dim);
});

test('Widget validation: fills option defaults, enforces geometry, IDs, and upright placement', () => {
  const raw = { type: 'clock', x: 0, y: 0, w: 4, h: 2 };
  assert.equal(validateWidget(raw, { repair: false }).valid, false, 'strict requires id');

  const filled = validateWidget({ ...raw, id: 'clock-1' }, { repair: false, existingIds: new Set() });
  assert.equal(filled.valid, true);
  assert.equal(filled.changed, false);
  assert.equal(filled.widget.id, 'clock-1');
  assert.equal(filled.widget.appearance, null);
  assert.equal(filled.widget.landscapeHidden, false);
  assert.equal(filled.widget.options.showSeconds, false);
  assert.equal(filled.widget.options.use24Hour, true);
  assert.equal('upright' in filled.widget, false);

  // Unknown options and wrong types rejected strictly
  assert.equal(validateWidget({ ...raw, id: 'clock-1', options: { bogus: 1 } }, { repair: false }).valid, false);
  assert.equal(validateWidget({ ...raw, id: 'clock-1', options: { showSeconds: 'yes' } }, { repair: false }).valid, false);
  assert.equal(validateWidget({ ...raw, id: 'clock-1', options: { label: 5 } }, { repair: false }).valid, false);
  assert.equal(validateWidget({ ...raw, id: 'clock-1', options: null }, { repair: false }).valid, true);

  // Geometry bounds
  assert.equal(validateWidget({ type: 'clock', id: 'c', x: -1, y: 0, w: 4, h: 2 }, { repair: false }).valid, false);
  assert.equal(validateWidget({ type: 'clock', id: 'c', x: 10, y: 0, w: 4, h: 2 }, { repair: false }).valid, false);
  assert.equal(validateWidget({ type: 'clock', id: 'c', x: 0, y: 17, w: 4, h: 2 }, { repair: false }).valid, false);
  assert.equal(validateWidget({ type: 'clock', id: 'c', x: 0, y: 0, w: 1, h: 1 }, { repair: false }).valid, false, 'below min size');
  assert.equal(validateWidget({ type: 'clock', id: 'c', x: 0, y: 0, w: 12, h: 6 }, { repair: false }).valid, true, 'max size is allowed');
  assert.equal(validateWidget({ type: 'clock', id: 'c', x: 0, y: 0, w: 12, h: 7 }, { repair: false }).valid, false, 'above max height');
  assert.equal(validateWidget({ type: 'clock', id: 'bad id!', x: 0, y: 0, w: 4, h: 2 }, { repair: false }).valid, false);

  // Update lock: id is immutable
  const locked = validateWidget({ type: 'clock', id: 'other', x: 0, y: 0, w: 4, h: 2 }, { repair: false, lockId: 'clock-1', existingIds: new Set() });
  assert.equal(locked.valid, false);
  assert.match(locked.error, /immutable/i);

  // Optional upright placement uses the 6-column grid
  const upright = validateWidget({ ...raw, id: 'clock-1', upright: { x: 3, y: 1, w: 3, h: 2 } }, { repair: false });
  assert.equal(upright.valid, true);
  assert.deepEqual(upright.widget.upright, { x: 3, y: 1, w: 3, h: 2 });
  assert.equal(validateWidget({ ...raw, id: 'clock-1', upright: { x: 4, y: 0, w: 3, h: 2 } }, { repair: false }).valid, false, 'upright exceeds 6 columns');
  assert.equal(validateWidget({ ...raw, id: 'clock-1', upright: { x: 0, y: 0, w: 2, h: 2 } }, { repair: false }).valid, false, 'upright below min width');
  assert.equal(validateWidget({ ...raw, id: 'clock-1', upright: { x: 0, y: 0, w: 4, h: 2 } }, { repair: false }).valid, true);

  // Repair mode drops unknown types and relocates out-of-bounds widgets
  const dropped = validateWidget({ type: 'hologram', id: 'h1', x: 0, y: 0, w: 2, h: 2 }, { repair: true });
  assert.equal(dropped.valid, true);
  assert.equal(dropped.widget, null);
  assert.equal(dropped.dropped, true);
  const repaired = validateWidget({ type: 'clock', id: 'c', x: 11, y: 17, w: 4, h: 2 }, { repair: true });
  assert.equal(repaired.valid, true);
  assert.equal(repaired.changed, true);
  assert.ok(repaired.widget.x + repaired.widget.w <= GRID_COLS);
  assert.ok(repaired.widget.y + repaired.widget.h <= GRID_ROWS_MAX);
});

test('Canvas page validation: strict overlap rejection, repair relocation, IDs, capacity', () => {
  const base = {
    id: 'canvas-1',
    name: 'Canvas 1',
    kind: 'canvas',
    enabled: true,
    home: false,
    widgets: [
      { id: 'clock-1', type: 'clock', x: 0, y: 0, w: 4, h: 2 },
      { id: 'note-1', type: 'note', x: 4, y: 0, w: 4, h: 2 }
    ]
  };
  const ok = validateCanvasPage(base, { repair: false, pageIndex: 0, pageNumber: 1, defaultId: 'canvas-1', seenIds: new Set() });
  assert.equal(ok.valid, true);
  assert.equal(ok.changed, false);
  assert.equal(ok.warnings.length, 0);
  assert.equal(ok.page.widgets.length, 2);
  assert.deepEqual(ok.page.background, BACKGROUND_DEFAULTS);

  // Overlap: strict rejects, repair relocates the second widget
  const overlapped = {
    ...base,
    widgets: [
      { id: 'clock-1', type: 'clock', x: 0, y: 0, w: 4, h: 2 },
      { id: 'note-1', type: 'note', x: 2, y: 1, w: 4, h: 2 }
    ]
  };
  const strictOverlap = validateCanvasPage(overlapped, { repair: false, seenIds: new Set() });
  assert.equal(strictOverlap.valid, false);
  assert.match(strictOverlap.error, /overlap/i);
  const repairedOverlap = validateCanvasPage(overlapped, { repair: true, seenIds: new Set() });
  assert.equal(repairedOverlap.valid, true);
  assert.equal(repairedOverlap.changed, true);
  assert.equal(repairedOverlap.warnings.length, 1);
  assert.equal(rectsOverlap(repairedOverlap.page.widgets[0], repairedOverlap.page.widgets[1]), false);

  // Upright overlap is checked independently
  const uprightOverlap = {
    ...base,
    widgets: [
      { id: 'clock-1', type: 'clock', x: 0, y: 0, w: 4, h: 2, upright: { x: 0, y: 0, w: 2, h: 2 } },
      { id: 'note-1', type: 'note', x: 4, y: 0, w: 4, h: 2, upright: { x: 1, y: 1, w: 2, h: 2 } }
    ]
  };
  const strictUpright = validateCanvasPage(uprightOverlap, { repair: false, seenIds: new Set() });
  assert.equal(strictUpright.valid, false);
  assert.match(strictUpright.error, /upright/i);
  const repairedUpright = validateCanvasPage(uprightOverlap, { repair: true, seenIds: new Set() });
  assert.equal(repairedUpright.valid, true);
  assert.equal(rectsOverlap(repairedUpright.page.widgets[0].upright, repairedUpright.page.widgets[1].upright), false);

  // Duplicate widget IDs
  const dupes = {
    ...base,
    widgets: [
      { id: 'clock-1', type: 'clock', x: 0, y: 0, w: 4, h: 2 },
      { id: 'clock-1', type: 'clock', x: 4, y: 0, w: 4, h: 2 }
    ]
  };
  assert.equal(validateCanvasPage(dupes, { repair: false, seenIds: new Set() }).valid, false);
  const repairedDupes = validateCanvasPage(dupes, { repair: true, seenIds: new Set() });
  assert.equal(repairedDupes.valid, true);
  assert.notEqual(repairedDupes.page.widgets[0].id, repairedDupes.page.widgets[1].id);

  // Page-level errors
  assert.equal(validateCanvasPage({ ...base, id: 'Bad ID' }, { repair: false, seenIds: new Set() }).valid, false);
  assert.equal(validateCanvasPage({ ...base, id: undefined }, { repair: false }).valid, false);
  assert.equal(validateCanvasPage({ ...base, name: '   ' }, { repair: false, seenIds: new Set() }).valid, false);
  assert.equal(validateCanvasPage({ ...base, enabled: 'yes' }, { repair: false, seenIds: new Set() }).valid, false);
  assert.equal(validateCanvasPage({ ...base, home: 1 }, { repair: false, seenIds: new Set() }).valid, false);
  assert.equal(validateCanvasPage({ ...base, appearance: { theme: 'original' } }, { repair: false, seenIds: new Set() }).valid, false);
  assert.equal(validateCanvasPage({ ...base, background: { source: 'video' } }, { repair: false, seenIds: new Set() }).valid, false);
  assert.equal(validateCanvasPage({ ...base, widgets: 'nope' }, { repair: false, seenIds: new Set() }).valid, false);

  // Duplicate page id from sibling pages
  assert.equal(validateCanvasPage(base, { repair: false, seenIds: new Set(['canvas-1']) }).valid, false);
  const repairedId = validateCanvasPage(base, { repair: true, seenIds: new Set(['canvas-1']) });
  assert.equal(repairedId.valid, true);
  assert.notEqual(repairedId.page.id, 'canvas-1');

  // Page-id generation produces lowercase ids
  const reset = validateCanvasPage(null, { repair: true, pageIndex: 2 });
  assert.equal(reset.valid, true);
  assert.equal(reset.page.kind, 'canvas');
  assert.equal(reset.page.id, 'page-3');

  // Capacity cap
  const many = { ...base, widgets: [] };
  for (let i = 0; i < MAX_WIDGETS_PER_CANVAS_PAGE + 1; i++) {
    many.widgets.push({ id: `label-${i}`, type: 'label', x: i % 12, y: Math.floor(i / 12), w: 1, h: 1 });
  }
  const tooMany = validateCanvasPage(many, { repair: false, seenIds: new Set() });
  assert.equal(tooMany.valid, false);
  assert.match(tooMany.error, /maximum/i);
  // Repaired pages of 1x1 labels beyond capacity are also bounded by available grid cells
  const repairedMany = validateCanvasPage(many, { repair: true, seenIds: new Set() });
  assert.equal(repairedMany.valid, true);
  assert.ok(repairedMany.page.widgets.length <= MAX_WIDGETS_PER_CANVAS_PAGE);
});

test('Grid helpers: overlap, free spots, and unique widget ids', () => {
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 1, y: 1, w: 2, h: 2 }), true);
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0, w: 2, h: 2 }), false);
  const occupied = [{ x: 0, y: 0, w: 12, h: 2 }];
  assert.equal(findOverlap(occupied, { x: 0, y: 1, w: 2, h: 2 }), 0);
  assert.equal(findOverlap(occupied, { x: 0, y: 2, w: 2, h: 2 }), -1);
  assert.deepEqual(findFreeSpot(occupied, 4, 2, { cols: 12, rows: 18 }), { x: 0, y: 2 });
  assert.equal(findFreeSpot(occupied, 4, 17, { cols: 12, rows: 18 }), null);

  const existing = new Set();
  const first = generateWidgetId('clock', existing);
  assert.match(first, /^w-clock-\d+$/);
  existing.add(first);
  const second = generateWidgetId('clock', existing);
  assert.notEqual(first, second);
  assert.match(second, /^w-clock-\d+$/);
  assert.match(generateWidgetId('unknown type!', existing), /^w-unknown-type-\d+$/);
});

test('DataHub: CPU delta sampling, metric payload shape, and subscription lifecycle', async () => {
  assert.deepEqual(CHANNELS, ['metrics', 'procs', 'media']);
  assert.equal(computeCpuPercent([], []), 0);
  assert.equal(computeCpuPercent([{ idle: 0, total: 0 }], [{ idle: 0, total: 0 }]), 0);
  // 100 total ticks, 40 idle and 30 busy => 60% busy (nice/irq counted as busy)
  const prev = [{ idle: 100, total: 200 }];
  const next = [{ idle: 140, total: 300 }];
  assert.equal(computeCpuPercent(prev, next), 60);

  let tickState = 0;
  const fakeOs = {
    cpus() {
      const idle = 1000 + tickState * 40;
      const total = 2000 + tickState * 100;
      return [{ times: { user: total - idle, nice: 0, sys: 0, irq: 0, idle } }];
    },
    totalmem() { return 8 * 1024 * 1024 * 1024; },
    freemem() { return 2 * 1024 * 1024 * 1024; },
    loadavg() { return [0.5, 0.25, 0.125]; },
    uptime() { return 12345.9; },
    hostname() { return 'test-host'; }
  };
  const sampler = createOsMetricsSampler({ osModule: fakeOs, now: () => 424242 });
  const firstSample = sampler();
  assert.equal(firstSample.cpu, 0, 'first sample has no delta');
  tickState = 1;
  const secondSample = sampler();
  assert.equal(secondSample.cpu, 60);
  assert.equal(secondSample.memory.usedPct, 75);
  assert.equal(secondSample.memory.usedBytes, 6 * 1024 * 1024 * 1024);
  assert.equal(secondSample.memory.totalBytes, 8 * 1024 * 1024 * 1024);
  assert.deepEqual(secondSample.load, [0.5, 0.25, 0.13]);
  assert.equal(secondSample.uptime, 12345);
  assert.equal(secondSample.hostname, 'test-host');
  assert.equal(secondSample.cores, 1);
  assert.equal(secondSample.ts, 424242);

  // DataHub fan-out with fake clients
  let sampleCount = 0;
  const hub = createDataHub({
    intervalMs: 50,
    isClientOpen: (c) => c.open !== false,
    sampler: () => {
      sampleCount += 1;
      return { cpu: sampleCount, memory: { usedPct: 10, usedBytes: 1, totalBytes: 10 }, load: [0, 0, 0], uptime: 1, hostname: 'h', cores: 1, ts: sampleCount };
    }
  });
  const makeClient = () => {
    const client = { open: true, sent: [], send(raw) { this.sent.push(JSON.parse(raw)); } };
    return client;
  };
  const a = makeClient();
  const b = makeClient();

  try {
    // No subscribers yet: tick does nothing and the timer is not running.
    hub.tick();
    assert.equal(sampleCount, 0);
    assert.equal(hub.getStatus().running, false);

    // Unknown channels are ignored.
    hub.setClientView(a, ['metrics', 'nope', 42]);
    assert.equal(hub.getStatus().running, true);
    assert.equal(hub.getStatus().subscribers, 1);
    // First subscriber receives an immediate live frame.
    assert.equal(a.sent.length, 1);
    assert.equal(a.sent[0].type, 'WIDGET_DATA');
    assert.equal(a.sent[0].channel, 'metrics');
    assert.equal(a.sent[0].data.cpu, 1);
    assert.equal(a.sent[0].seq, 1);
    assert.equal(typeof a.sent[0].ts, 'number');
    assert.equal(b.sent.length, 0, 'unsubscribed clients get no frames');

    // A second subscriber immediately gets the cached frame (no new sample).
    hub.setClientView(b, ['metrics']);
    assert.equal(b.sent.length, 1);
    assert.equal(b.sent[0].seq, 1);
    assert.equal(sampleCount, 1);
    assert.equal(hub.getStatus().subscribers, 2);

    // Wait for ticker frames; both clients receive incrementing seq values.
    await new Promise(resolve => setTimeout(resolve, 140));
    assert.ok(a.sent.length >= 2, 'ticker should deliver frames');
    assert.ok(b.sent.length >= 2);
    assert.ok(a.sent[1].seq > a.sent[0].seq);
    assert.equal(a.sent[1].channel, 'metrics');

    // Unsubscribe a: only b keeps receiving, timer still runs.
    hub.setClientView(a, []);
    const aCount = a.sent.length;
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal(a.sent.length, aCount, 'unsubscribed client must stop receiving');
    assert.ok(b.sent.length >= 3);
    assert.equal(hub.getStatus().subscribers, 1);

    // Remove b: timer stops and status reflects zero subscribers.
    hub.removeClient(b);
    assert.equal(hub.getStatus().subscribers, 0);
    assert.equal(hub.getStatus().running, false);
    const bCount = b.sent.length;
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal(b.sent.length, bCount);

    // Closed clients are not counted.
    hub.setClientView(a, ['metrics']);
    a.open = false;
    assert.equal(hub.getStatus().subscribers, 0);
    hub.removeClient(a);
  } finally {
    hub.close();
    assert.equal(hub.getStatus().running, false);
    assert.equal(hub.getStatus().subscribers, 0);
  }
});
