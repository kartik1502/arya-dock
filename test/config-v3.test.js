'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CURRENT_SCHEMA_VERSION,
  migrateV2ToV3,
  migrateConfig,
  validateConfig,
  validateWorkspace
} = require('../lib/config');
const { GLOBAL_APPEARANCE_DEFAULTS, BACKGROUND_DEFAULTS } = require('../lib/widgets/appearance');

function makeButton(id, label) {
  return {
    id,
    label: label || `KEY ${id + 1}`,
    sublabel: 'TEST',
    icon: '⚡',
    color: '#1c69d4',
    actionType: 'shell',
    command: 'echo hi',
    terminalMode: 'background',
    workingDir: '',
    keepOpen: true,
    url: ''
  };
}

function makeV3Config() {
  return {
    schemaVersion: 3,
    activeProfile: 'developer',
    activeWorkspaceId: 'developer',
    onboardingCompleted: true,
    appearance: {
      theme: 'cockpit',
      style: 'cards',
      accent: '#38bdf8',
      radius: null,
      gap: null,
      padding: null,
      font: null,
      fontScale: 100,
      border: true,
      shadow: true
    },
    workspaces: [
      {
        id: 'developer',
        name: 'Developer',
        icon: '⚡',
        origin: 'builtin',
        match: { apps: [] },
        segregation: { enabled: false },
        folders: [],
        pages: [
          {
            id: 'page-1',
            pageNumber: 1,
            name: 'Keypad',
            kind: 'keypad',
            buttons: [makeButton(0)]
          },
          {
            id: 'canvas-main',
            pageNumber: 2,
            name: 'Main Canvas',
            kind: 'canvas',
            enabled: true,
            home: true,
            appearance: { accent: '#22d3ee' },
            background: { source: 'gradient', color: '#050811', from: '#0f172a', to: '#04060b', dim: 40, blur: 0 },
            widgets: [
              { id: 'w-clock-1', type: 'clock', x: 0, y: 0, w: 6, h: 2, options: { showSeconds: true }, appearance: null, landscapeHidden: false },
              { id: 'w-note-1', type: 'note', x: 6, y: 0, w: 6, h: 3, options: { title: 'Hi', text: 'Body', align: 'left' }, appearance: { style: 'glass' }, landscapeHidden: false }
            ]
          }
        ]
      }
    ],
    profiles: {
      developer: { name: 'Developer', icon: '⚡', pages: [{ buttons: [] }] }
    }
  };
}

test('Schema v3: validates a valid mixed keypad+canvas config and fills option defaults', () => {
  assert.equal(CURRENT_SCHEMA_VERSION, 3);
  const input = makeV3Config();
  const res = validateConfig(input, { repair: false });
  assert.equal(res.valid, true, res.error || '');
  const ws = res.config.workspaces[0];
  assert.equal(ws.pages.length, 2);
  assert.equal(ws.pages[0].kind, 'keypad');
  assert.equal(ws.pages[0].id, 'page-1');
  assert.equal(ws.pages[0].buttons.length, 1);

  const canvas = ws.pages[1];
  assert.equal(canvas.kind, 'canvas');
  assert.equal(canvas.id, 'canvas-main');
  assert.equal(canvas.home, true);
  assert.deepEqual(canvas.appearance, { accent: '#22d3ee' });
  assert.deepEqual(canvas.background, { source: 'gradient', color: '#050811', from: '#0f172a', to: '#04060b', dim: 40, blur: 0 });
  assert.equal(canvas.widgets.length, 2);

  const clock = canvas.widgets[0];
  assert.equal(clock.options.showSeconds, true);
  assert.equal(clock.options.showDate, true);
  assert.equal(clock.options.showWeekday, false);
  assert.equal(clock.options.use24Hour, true);
  assert.equal(clock.appearance, null);

  const note = canvas.widgets[1];
  assert.equal(note.options.title, 'Hi');
  assert.deepEqual(note.appearance, { style: 'glass' });

  assert.equal(res.config.appearance.style, 'cards');
  assert.equal(res.config.appearance.theme, 'cockpit');
  assert.equal(res.config.appearance.radius, null);
});

test('Schema v3: strict config validation rejects bad pages, home conflicts, overlaps and appearance', () => {
  // Missing page id (keypad page)
  const noId = makeV3Config();
  delete noId.workspaces[0].pages[0].id;
  const noIdRes = validateConfig(noId, { repair: false });
  assert.equal(noIdRes.valid, false);
  assert.match(noIdRes.error, /valid id/i);

  // Invalid page kind
  const badKind = makeV3Config();
  badKind.workspaces[0].pages[0].kind = 'weird';
  assert.equal(validateConfig(badKind, { repair: false }).valid, false);

  // Duplicate page ids
  const dupId = makeV3Config();
  dupId.workspaces[0].pages[0].id = 'canvas-main';
  const dupRes = validateConfig(dupId, { repair: false });
  assert.equal(dupRes.valid, false);
  assert.match(dupRes.error, /duplicate page id/i);

  // More than one home canvas page
  const twoHomes = makeV3Config();
  const secondCanvas = JSON.parse(JSON.stringify(twoHomes.workspaces[0].pages[1]));
  secondCanvas.id = 'canvas-second';
  secondCanvas.name = 'Second Canvas';
  secondCanvas.pageNumber = 3;
  secondCanvas.widgets = [];
  twoHomes.workspaces[0].pages.push(secondCanvas);
  const homesRes = validateConfig(twoHomes, { repair: false });
  assert.equal(homesRes.valid, false);
  assert.match(homesRes.error, /more than one home page/i);

  // Overlapping widgets on a canvas page
  const overlap = makeV3Config();
  overlap.workspaces[0].pages[1].widgets[1].x = 3;
  overlap.workspaces[0].pages[1].widgets[1].y = 1;
  const overlapRes = validateConfig(overlap, { repair: false });
  assert.equal(overlapRes.valid, false);
  assert.match(overlapRes.error, /overlap/i);

  // Unknown widget option
  const badOption = makeV3Config();
  badOption.workspaces[0].pages[1].widgets[0].options.evil = true;
  const badOptionRes = validateConfig(badOption, { repair: false });
  assert.equal(badOptionRes.valid, false);
  assert.match(badOptionRes.error, /unknown option/i);

  // Out-of-range widget placement / size
  const outOfBounds = makeV3Config();
  outOfBounds.workspaces[0].pages[1].widgets[0].x = 10;
  assert.equal(validateConfig(outOfBounds, { repair: false }).valid, false);

  // Invalid global appearance
  const badAppearance = makeV3Config();
  badAppearance.appearance.accent = 'not-a-color';
  const badAppearanceRes = validateConfig(badAppearance, { repair: false });
  assert.equal(badAppearanceRes.valid, false);
  assert.match(badAppearanceRes.error, /appearance/i);

  const unknownAppearance = makeV3Config();
  unknownAppearance.appearance.neon = true;
  assert.equal(validateConfig(unknownAppearance, { repair: false }).valid, false);

  // Invalid canvas page appearance scope
  const pageTheme = makeV3Config();
  pageTheme.workspaces[0].pages[1].appearance = { theme: 'original' };
  assert.equal(validateConfig(pageTheme, { repair: false }).valid, false);

  // Invalid background
  const badBg = makeV3Config();
  badBg.workspaces[0].pages[1].background = { source: 'video' };
  assert.equal(validateConfig(badBg, { repair: false }).valid, false);
});

test('Schema v3: repair mode heals pages, home conflicts, overlaps and appearance with warnings', () => {
  const input = makeV3Config();
  delete input.workspaces[0].pages[0].id;
  input.workspaces[0].pages[0].kind = 'weird-kind';
  const secondCanvas = JSON.parse(JSON.stringify(input.workspaces[0].pages[1]));
  secondCanvas.id = 'canvas-second';
  secondCanvas.name = 'Second Canvas';
  secondCanvas.pageNumber = 3;
  secondCanvas.widgets = [];
  input.workspaces[0].pages.push(secondCanvas);
  input.workspaces[0].pages[1].widgets[1].x = 3;
  input.workspaces[0].pages[1].widgets[1].y = 1;
  input.workspaces[0].pages[1].widgets[0].options.evil = true;
  input.appearance = { accent: 'oops', theme: 'spaceship' };

  const warnings = [];
  const res = validateConfig(input, { repair: true, emitWarning: (msg) => warnings.push(msg) });
  assert.equal(res.valid, true, res.error || '');
  assert.ok(warnings.length >= 3, `expected multiple repair warnings, got ${warnings.length}`);
  const joinedWarnings = warnings.join('\n');
  assert.match(joinedWarnings, /multiple home pages/i);
  assert.match(joinedWarnings, /assigned id/i);
  assert.match(joinedWarnings, /overlap/i);

  const ws = res.config.workspaces[0];
  assert.equal(ws.pages.length, 3);
  for (const page of ws.pages) {
    assert.equal(typeof page.id, 'string');
    assert.ok(page.id.length > 0);
    assert.ok(page.kind === 'keypad' || page.kind === 'canvas');
  }
  assert.equal(ws.pages[0].kind, 'keypad');
  assert.equal(new Set(ws.pages.map(p => p.id)).size, 3, 'page ids must be unique after repair');

  const canvas = ws.pages[1];
  const homes = ws.pages.filter(p => p.kind === 'canvas' && p.home);
  assert.ok(homes.length <= 1, 'at most one home page after repair');
  assert.equal(canvas.widgets.length, 2);
  const [a, b] = canvas.widgets;
  const overlaps = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  assert.equal(overlaps, false, 'overlapping widgets must be relocated during repair');
  assert.equal(Object.prototype.hasOwnProperty.call(a.options, 'evil'), false);

  assert.deepEqual(res.config.appearance, GLOBAL_APPEARANCE_DEFAULTS);
});

test('Schema v3: validateWorkspace accepts canvas pages and preserves legacy keypad pages', () => {
  const workspace = {
    id: 'studio-ws',
    name: 'Studio WS',
    icon: '🎨',
    origin: 'user',
    pages: [
      { pageNumber: 1, name: 'Legacy Keys', buttons: [makeButton(0)] },
      {
        id: 'canvas-1',
        pageNumber: 2,
        name: 'Canvas',
        kind: 'canvas',
        home: false,
        widgets: [{ id: 'w-label-1', type: 'label', x: 0, y: 0, w: 6, h: 1 }]
      }
    ]
  };
  const res = validateWorkspace(workspace, { repair: false });
  assert.equal(res.valid, true, res.error || '');
  assert.equal(res.workspace.pages.length, 2);
  assert.equal(res.workspace.pages[0].buttons.length, 1);
  assert.equal(res.workspace.pages[0].buttons[0].command, 'echo hi');
  assert.equal(res.workspace.pages[1].id, 'canvas-1');

  // Explicitly invalid canvas widgets array is rejected in strict mode
  const badCanvas = {
    id: 'studio-ws',
    name: 'Studio WS',
    pages: [{ id: 'canvas-1', pageNumber: 1, name: 'Canvas', kind: 'canvas', widgets: 'nope' }]
  };
  assert.equal(validateWorkspace(badCanvas, { repair: false }).valid, false);

  // Invalid kind rejected in strict mode
  const badKind = {
    id: 'studio-ws',
    name: 'Studio WS',
    pages: [{ pageNumber: 1, name: 'P1', kind: 'gallery', buttons: [] }]
  };
  assert.equal(validateWorkspace(badKind, { repair: false }).valid, false);
});

test('Schema v3: migrateV2ToV3 is pure and preserves keypad buttons while assigning ids/kinds/appearance', () => {
  const v2 = {
    schemaVersion: 2,
    activeProfile: 'developer',
    activeWorkspaceId: 'developer',
    onboardingCompleted: true,
    workspaces: [
      {
        id: 'developer',
        name: 'Developer',
        icon: '⚡',
        origin: 'builtin',
        pages: [
          { pageNumber: 1, name: 'Page 1', buttons: [makeButton(0, 'ONE'), makeButton(1, 'TWO')] },
          { pageNumber: 2, name: 'Page 2', buttons: [makeButton(2, 'THREE')] }
        ]
      },
      {
        id: 'collision',
        name: 'Collision',
        pages: [
          { id: 'page-1', pageNumber: 1, name: 'Existing', buttons: [] },
          { pageNumber: 1, name: 'Second', buttons: [] }
        ]
      }
    ],
    profiles: { developer: { name: 'Developer', pages: [] } }
  };
  const snapshot = JSON.stringify(v2);

  const migrated = migrateV2ToV3(v2);
  assert.equal(JSON.stringify(v2), snapshot, 'migrateV2ToV3 must not mutate its input');
  assert.equal(migrated.schemaVersion, 3);
  assert.deepEqual(migrated.appearance, GLOBAL_APPEARANCE_DEFAULTS);

  const devPages = migrated.workspaces[0].pages;
  assert.equal(devPages.length, 2);
  assert.equal(devPages[0].id, 'page-1');
  assert.equal(devPages[0].kind, 'keypad');
  assert.equal(devPages[1].id, 'page-2');
  assert.equal(devPages[1].kind, 'keypad');
  assert.deepEqual(devPages[0].buttons.map(b => b.label), ['ONE', 'TWO']);
  assert.deepEqual(devPages[1].buttons.map(b => b.label), ['THREE']);
  // Button objects are cloned, not shared references
  assert.notEqual(devPages[0].buttons[0], v2.workspaces[0].pages[0].buttons[0]);

  const collisionPages = migrated.workspaces[1].pages;
  assert.equal(collisionPages[0].id, 'page-1');
  assert.equal(collisionPages[1].id, 'page-1-2');
  assert.equal(collisionPages[1].kind, 'keypad');
  assert.equal(collisionPages[0].pageNumber, 1);
  assert.ok('buttons' in collisionPages[1]);

  // Corrupt appearance and non-array pages are handled defensively
  const weird = migrateV2ToV3({ schemaVersion: 2, appearance: 'nope', workspaces: [{ id: 'w', name: 'W', pages: 'nope' }] });
  assert.equal(weird.schemaVersion, 3);
  assert.deepEqual(weird.appearance, GLOBAL_APPEARANCE_DEFAULTS);
  assert.equal(weird.workspaces[0].pages, 'nope');
  assert.equal(migrateV2ToV3(null), null);
  assert.deepEqual(migrateV2ToV3([]), []);

  // Migrated v2 config passes strict v3 validation unchanged
  const migratedValid = migrateV2ToV3(v2);
  const strict = validateConfig(migratedValid, { repair: false });
  assert.equal(strict.valid, true, strict.error || '');

  // Chained v2 -> v3 via migrateConfig matches schemaVersion 3 and preserves pages
  const chained = migrateConfig(JSON.parse(snapshot));
  assert.equal(chained.schemaVersion, 3);
  assert.deepEqual(chained.appearance, GLOBAL_APPEARANCE_DEFAULTS);
  assert.equal(chained.workspaces[0].pages[0].kind, 'keypad');
  assert.equal(chained.workspaces[0].pages[0].id, 'page-1');

  // A v3 canvas page with a missing widgets array gets an empty array during migration
  const canvasV2 = {
    schemaVersion: 2,
    workspaces: [{ id: 'w', name: 'W', pages: [{ id: 'c1', kind: 'canvas', name: 'Canvas' }] }]
  };
  const canvasMigrated = migrateV2ToV3(canvasV2);
  assert.equal(canvasMigrated.workspaces[0].pages[0].kind, 'canvas');
  assert.deepEqual(canvasMigrated.workspaces[0].pages[0].widgets, []);
  assert.equal(JSON.stringify(canvasV2.workspaces[0].pages[0].widgets), undefined);
  assert.deepEqual(BACKGROUND_DEFAULTS, { source: 'none', color: '#050811', from: '#0f172a', to: '#04060b', dim: 45, blur: 0 });
});
