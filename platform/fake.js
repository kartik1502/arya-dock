'use strict';

function createFakeAdapter(overrides = {}) {
  const calls = {
    getMediaCommand: [],
    getUrlCommand: [],
    getApplicationDirectories: [],
    getDefaultShell: [],
    getDefaultTerminal: []
  };

  return {
    name: 'fake',
    isSupported: true,
    calls,

    getDefaultShell() {
      calls.getDefaultShell.push(Date.now());
      return overrides.shell || '/bin/fake-sh';
    },

    getDefaultTerminal() {
      calls.getDefaultTerminal.push(Date.now());
      return overrides.terminal || { name: 'fake-terminal', path: '/usr/bin/fake-terminal' };
    },

    getMediaCommand(action) {
      calls.getMediaCommand.push(action);
      if (overrides.getMediaCommand) return overrides.getMediaCommand(action);
      return {
        bin: 'fake-media-bin',
        args: [action],
        options: { stdio: 'ignore', detached: true },
        mediaFallback: action
      };
    },

    getMediaFallbackCommand(action) {
      calls.getMediaFallbackCommand = calls.getMediaFallbackCommand || [];
      calls.getMediaFallbackCommand.push(action);
      if (overrides.getMediaFallbackCommand) return overrides.getMediaFallbackCommand(action);
      return null;
    },

    getUrlCommand(url) {
      calls.getUrlCommand.push(url);
      if (overrides.getUrlCommand) return overrides.getUrlCommand(url);
      return {
        bin: 'fake-browser-bin',
        args: [url],
        options: { stdio: 'ignore', detached: true }
      };
    },

    getApplicationDirectories() {
      calls.getApplicationDirectories.push(Date.now());
      return overrides.applicationDirectories || ['/fake/applications'];
    },

    capabilities() {
      return {
        activeWindow: false,
        media: true,
        applications: true,
        metrics: true,
        processes: true,
        killProcess: true,
        mediaInfo: true,
        ...(overrides.capabilities || {})
      };
    },

    collectMetrics() {
      calls.collectMetrics = calls.collectMetrics || [];
      calls.collectMetrics.push(Date.now());
      if (overrides.collectMetrics) return overrides.collectMetrics();
      return {
        cpu: 24.5,
        memory: { usedPct: 52.0, usedBytes: 8 * 1024 ** 3, totalBytes: 16 * 1024 ** 3 },
        load: [0.42, 0.38, 0.31],
        uptime: 12345,
        hostname: 'arya-fake-host',
        cores: 8,
        disks: [
          { mount: '/', usedBytes: 120 * 1024 ** 3, totalBytes: 500 * 1024 ** 3, availBytes: 380 * 1024 ** 3, usedPct: 24.0 }
        ],
        network: { rxKBps: 125.4, txKBps: 42.1 },
        ts: Date.now()
      };
    },

    getProcesses() {
      calls.getProcesses = calls.getProcesses || [];
      calls.getProcesses.push(Date.now());
      if (overrides.getProcesses) return overrides.getProcesses();
      return [
        { pid: 4001, cpuPct: 12.4, memPct: 4.2, name: 'code' },
        { pid: 4002, cpuPct: 6.1, memPct: 8.5, name: 'firefox' },
        { pid: 4003, cpuPct: 1.8, memPct: 1.1, name: 'node' }
      ];
    },

    killProcess(pid) {
      calls.killProcess = calls.killProcess || [];
      calls.killProcess.push(pid);
      if (overrides.killProcess) return overrides.killProcess(pid);
      return { ok: true, pid: Number(pid) };
    },

    getMedia() {
      calls.getMedia = calls.getMedia || [];
      calls.getMedia.push(Date.now());
      if (overrides.getMedia) return overrides.getMedia();
      return {
        playing: true,
        status: 'Playing',
        title: 'Midnight Telemetry',
        artist: 'Arya Synth',
        album: 'Cockpit Sessions',
        source: 'fake-player'
      };
    },

    mediaControl(action) {
      calls.mediaControl = calls.mediaControl || [];
      calls.mediaControl.push(action);
      if (overrides.mediaControl) return overrides.mediaControl(action);
      return { ok: true, action };
    },

    getActiveWindow() {
      return overrides.activeWindow || { app: 'fake-app', wmClass: 'fake-class' };
    },

    createActiveWindowStream(onChange, onError) {
      calls.createActiveWindowStream = calls.createActiveWindowStream || [];
      calls.createActiveWindowStream.push(Date.now());
      if (overrides.createActiveWindowStream) {
        return overrides.createActiveWindowStream(onChange, onError);
      }
      return {
        stop() {
          calls.stopActiveWindowStream = calls.stopActiveWindowStream || [];
          calls.stopActiveWindowStream.push(Date.now());
        }
      };
    }
  };
}

const defaultFake = createFakeAdapter();
defaultFake.createFakeAdapter = createFakeAdapter;

module.exports = defaultFake;
