'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const platform = require('../platform');
const { createServer } = require('../server');
const { buildActionCommand } = require('../lib/terminal');

const rootDir = path.resolve(__dirname, '..');

test('Platform: interface exposes adapters for linux, darwin, win32, and fake', () => {
  const linux = platform.getPlatform('linux');
  assert.equal(linux.name, 'linux');
  assert.equal(linux.isSupported, true);
  assert.equal(typeof linux.getDefaultShell, 'function');
  assert.equal(typeof linux.getDefaultTerminal, 'function');
  assert.equal(typeof linux.getMediaCommand, 'function');
  assert.equal(typeof linux.getMediaFallbackCommand, 'function');
  assert.equal(typeof linux.getUrlCommand, 'function');
  assert.equal(typeof linux.getApplicationDirectories, 'function');
  assert.equal(typeof linux.capabilities, 'function');

  // Verify Linux adapter outputs
  const mediaVol = linux.getMediaCommand('vol_up');
  assert.ok(mediaVol && mediaVol.bin);
  const mediaFallback = linux.getMediaFallbackCommand('vol_up');
  assert.ok(mediaFallback && mediaFallback.bin);
  const linuxUrl = linux.getUrlCommand('https://example.com');
  assert.ok(linuxUrl && linuxUrl.bin);
  assert.deepEqual(linuxUrl.args, ['https://example.com']);
  const linuxDirs = linux.getApplicationDirectories();
  assert.ok(Array.isArray(linuxDirs) && linuxDirs.length > 0);
  assert.equal(typeof linux.capabilities().activeWindow, 'boolean');
  assert.equal(linux.capabilities().media, true);
  assert.equal(linux.capabilities().applications, true);
  assert.equal(typeof linux.getActiveWindow, 'function');
  assert.equal(typeof linux.createActiveWindowStream, 'function');

  // Darwin adapter
  const darwin = platform.getPlatform('darwin');
  assert.equal(darwin.name, 'darwin');
  assert.equal(darwin.isSupported, true);
  assert.equal(typeof darwin.createActiveWindowStream, 'function');
  const darwinUrl = darwin.getUrlCommand('https://example.com');
  assert.equal(darwinUrl.bin, 'open');
  assert.equal(darwin.getMediaFallbackCommand('vol_up'), null);

  // Windows adapter
  const win32 = platform.getPlatform('win32');
  assert.equal(win32.name, 'win32');
  assert.equal(win32.isSupported, true);
  assert.equal(platform.getPlatform('windows'), win32);
  assert.equal(typeof win32.getDefaultShell, 'function');
  assert.equal(typeof win32.getDefaultTerminal, 'function');
  assert.equal(typeof win32.getMediaCommand, 'function');
  assert.equal(typeof win32.getMediaFallbackCommand, 'function');
  assert.equal(typeof win32.getUrlCommand, 'function');
  assert.equal(typeof win32.getApplicationDirectories, 'function');
  assert.equal(typeof win32.capabilities, 'function');
  assert.equal(typeof win32.getActiveWindow, 'function');
  assert.equal(typeof win32.createActiveWindowStream, 'function');
  const winMediaVol = win32.getMediaCommand('vol_up');
  assert.ok(winMediaVol && winMediaVol.bin);
  assert.ok(Array.isArray(winMediaVol.args) && winMediaVol.args.length > 0);
  assert.equal(win32.getMediaFallbackCommand('vol_up'), null);
  const winUrl = win32.getUrlCommand('https://example.com');
  assert.equal(winUrl.bin, 'rundll32.exe');
  assert.deepEqual(winUrl.args, ['url.dll,FileProtocolHandler', 'https://example.com']);
  const winDirs = win32.getApplicationDirectories();
  assert.ok(Array.isArray(winDirs) && winDirs.length === 2);
  assert.equal(win32.capabilities().applications, true);
  assert.equal(typeof win32.translateCommand, 'function');
  assert.equal(win32.translateCommand('gnome-calculator || kcalc || xcalc'), 'calc.exe');
  assert.equal(win32.translateCommand('nautilus ~'), 'explorer.exe $HOME');
  assert.equal(win32.translateCommand('gnome-screenshot -i 2>/dev/null || grim 2>/dev/null'), 'Start-Process ms-screenclip:');
  assert.equal(win32.translateCommand('loginctl lock-session || gnome-screensaver-command -l'), 'rundll32.exe user32.dll,LockWorkStation');
  assert.equal(win32.translateCommand('echo custom'), 'echo custom');

  // Fake adapter
  const fake = platform.getPlatform('fake');
  assert.equal(fake.name, 'fake');
  assert.equal(fake.isSupported, true);
  assert.equal(typeof fake.createActiveWindowStream, 'function');
  assert.equal(fake.getDefaultShell(), '/bin/fake-sh');
  assert.equal(fake.getDefaultTerminal().name, 'fake-terminal');
  assert.equal(fake.getUrlCommand('https://example.com').bin, 'fake-browser-bin');
  assert.equal(fake.getMediaCommand('vol_up').bin, 'fake-media-bin');
});

test('Platform: selecting an unsupported platform yields a clear startup message, not a crash', () => {
  const warnings = [];
  const unsupported = platform.getPlatform('unsupported-os', {
    logger: (msg) => warnings.push(msg)
  });

  // Must not throw or crash
  assert.ok(unsupported);
  assert.equal(unsupported.name, 'unsupported-os');
  assert.equal(unsupported.isSupported, false);
  assert.match(unsupported.statusMessage, /Platform 'unsupported-os' is not supported/i);

  // Warning was surfaced
  assert.ok(warnings.length > 0);
  assert.match(warnings[0], /Platform 'unsupported-os' is not supported/i);

  // Degraded methods return safe fallbacks
  assert.equal(unsupported.getMediaCommand('vol_up'), null);
  assert.equal(unsupported.getMediaFallbackCommand('vol_up'), null);
  assert.equal(unsupported.getUrlCommand('https://example.com'), null);
  assert.deepEqual(unsupported.getApplicationDirectories(), []);
  assert.equal(unsupported.capabilities().media, false);

  // Starting server with an unsupported platform outputs clear message and runs without crash
  const serverWarnings = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-platform-unsupported-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const serverInstance = createServer({
    configPath,
    authPath,
    platform: 'unsupported-os',
    logger: (msg) => serverWarnings.push(msg),
    silent: false
  });

  try {
    assert.ok(serverInstance);
    assert.equal(serverInstance.platform.isSupported, false);
    assert.ok(serverWarnings.some(w => /Platform 'unsupported-os' is not supported/i.test(w)));
  } finally {
    serverInstance.close();
    platform.resetPlatform();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Platform: server runs with a fake adapter without real OS access', () => {
  const fakeAdapter = platform.adapters.fake.createFakeAdapter({
    shell: '/custom/fake-shell',
    terminal: { name: 'mock-term', path: '/usr/bin/mock-term' },
    applicationDirectories: ['/mock/apps']
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-platform-fake-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const serverInstance = createServer({
    configPath,
    authPath,
    platformAdapter: fakeAdapter,
    silent: true
  });

  try {
    assert.equal(serverInstance.platform.name, 'fake');
    assert.equal(serverInstance.platform.isSupported, true);

    // Verify command builder utilizes fake adapter
    const mediaCmd = buildActionCommand({
      id: 1,
      actionType: 'media',
      mediaAction: 'vol_up'
    });
    assert.equal(mediaCmd.bin, 'fake-media-bin');
    assert.ok(fakeAdapter.calls.getMediaCommand.includes('vol_up'));

    const urlCmd = buildActionCommand({
      id: 2,
      actionType: 'url',
      url: 'https://example.com'
    });
    assert.equal(urlCmd.bin, 'fake-browser-bin');
    assert.deepEqual(fakeAdapter.calls.getUrlCommand, ['https://example.com/']);
  } finally {
    serverInstance.close();
    // Reset active platform back to default
    platform.resetPlatform();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Platform: no file outside platform/ references restricted platform-specific strings', () => {
  const selfRelPath = path.relative(rootDir, __filename);
  const restrictedTokens = [
    ['process', 'platform'].join('.'),
    ['xdg', 'open'].join('-'),
    ['player', 'ctl'].join(''),
    ['wp', 'ctl'].join(''),
    ['/usr', 'share', 'applications'].join('/')
  ];

  const restrictedPatterns = restrictedTokens.map(token => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isBoundary = /^[a-zA-Z0-9_]/.test(token);
    const pattern = isBoundary ? `\\b${escaped}\\b` : escaped;
    return { name: token, regex: new RegExp(pattern) };
  });

  const targetDirs = ['lib', 'public', 'scripts', 'test', 'config', 'docs'];
  const allFiles = ['server.js', 'README.md', 'BACKLOG.md'];

  function collectFiles(dir) {
    const full = path.join(rootDir, dir);
    if (!fs.existsSync(full)) return;
    const entries = fs.readdirSync(full, { withFileTypes: true });
    for (const entry of entries) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== '.git') {
          collectFiles(rel);
        }
      } else if (entry.isFile()) {
        allFiles.push(rel);
      }
    }
  }

  for (const dir of targetDirs) {
    collectFiles(dir);
  }

  const violations = [];

  for (const file of allFiles) {
    if (file.startsWith('platform/') || file.startsWith('platform\\') || file === selfRelPath || file === 'test/platform.test.js') {
      continue;
    }
    const fullPath = path.join(rootDir, file);
    if (!fs.existsSync(fullPath)) continue;
    const content = fs.readFileSync(fullPath, 'utf8');

    for (const pattern of restrictedPatterns) {
      if (pattern.regex.test(content)) {
        violations.push(`${file} matches restricted token "${pattern.name}"`);
      }
    }
  }

  assert.deepEqual(violations, [], `Expected zero platform violations outside platform/, found:\n${violations.join('\n')}`);
});

test('Platform: windows & linux adapter commands, options, and collectors', async () => {
  const win32 = platform.getPlatform('win32');
  const linux = platform.getPlatform('linux');
  const darwin = platform.getPlatform('darwin');

  for (const action of ['play_pause', 'next', 'prev', 'vol_up', 'vol_down', 'mute']) {
    assert.ok(win32.getMediaCommand(action));
    assert.ok(linux.getMediaCommand(action));
    const dCmd = darwin.getMediaCommand(action);
    assert.ok(dCmd === null || typeof dCmd === 'object');
  }
  for (const volAction of ['vol_up', 'vol_down', 'mute']) {
    assert.ok(linux.getMediaFallbackCommand(volAction));
  }
  assert.equal(win32.getMediaCommand('unknown_action'), null);
  assert.equal(linux.getMediaCommand('unknown_action'), null);
  assert.equal(linux.getMediaFallbackCommand('unknown_action'), null);
  assert.equal(darwin.getMediaCommand('unknown_action'), null);

  assert.ok(win32.getDefaultTerminal().path);
  assert.ok(win32.getDefaultShell());
  assert.ok(linux.getDefaultTerminal().path);
  assert.ok(linux.getDefaultShell());

  // Windows command translations
  assert.equal(win32.translateCommand('systemctl status nginx'), 'systemctl status nginx');
  assert.equal(typeof win32.translateCommand('free -h'), 'string');
  assert.equal(typeof win32.translateCommand('df -h'), 'string');
  assert.equal(typeof win32.translateCommand('htop || top'), 'string');
  assert.equal(win32.translateCommand('pkill -f foo'), 'pkill -f foo');

  // Collectors & active window probes return structured data or null without throwing
  const winMetrics = await win32.collectMetrics();
  assert.ok(winMetrics && typeof winMetrics === 'object');
  const winProcs = await win32.getProcesses();
  assert.ok(Array.isArray(winProcs));
  const winMedia = typeof win32.getMedia === 'function' ? await win32.getMedia() : null;
  assert.ok(winMedia === null || typeof winMedia === 'object');
  const winActive = await win32.getActiveWindow();
  assert.ok(winActive === null || typeof winActive.appId === 'string');

  const linuxMetrics = await linux.collectMetrics();
  assert.ok(linuxMetrics && typeof linuxMetrics === 'object');
  const linuxProcs = await linux.getProcesses();
  assert.ok(Array.isArray(linuxProcs));
  const linuxMedia = typeof linux.getMedia === 'function' ? await linux.getMedia() : null;
  assert.ok(linuxMedia === null || typeof linuxMedia === 'object');
});
