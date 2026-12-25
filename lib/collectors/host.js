'use strict';

const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

function round(value, digits = 1) {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

function readCpuSnapshot(osModule = os) {
  const cpus = typeof osModule.cpus === 'function' ? osModule.cpus() : [];
  if (!Array.isArray(cpus)) return [];
  return cpus.map((cpu) => {
    const times = (cpu && cpu.times) || {};
    const total = (times.user || 0) + (times.nice || 0) + (times.sys || 0) + (times.irq || 0) + (times.idle || 0);
    return { idle: times.idle || 0, total };
  });
}

function computeCpuPercent(prev, next) {
  if (!Array.isArray(prev) || !Array.isArray(next) || prev.length === 0 || next.length === 0) return 0;
  let deltaTotal = 0;
  let deltaIdle = 0;
  const len = Math.min(prev.length, next.length);
  for (let i = 0; i < len; i++) {
    const dTotal = next[i].total - prev[i].total;
    const dIdle = next[i].idle - prev[i].idle;
    if (dTotal > 0) {
      deltaTotal += dTotal;
      deltaIdle += Math.max(0, Math.min(dIdle, dTotal));
    }
  }
  if (deltaTotal <= 0) return 0;
  const pct = 100 * (1 - deltaIdle / deltaTotal);
  return round(Math.max(0, Math.min(100, pct)), 1);
}

function createOsMetricsSampler(options = {}) {
  const osModule = options.osModule || os;
  const now = options.now || (() => Date.now());
  let prev = readCpuSnapshot(osModule);

  return function sampleMetrics() {
    const next = readCpuSnapshot(osModule);
    const cpu = computeCpuPercent(prev, next);
    prev = next;

    let totalMem = 0;
    let freeMem = 0;
    try { totalMem = osModule.totalmem() || 0; } catch (_) {}
    try { freeMem = osModule.freemem() || 0; } catch (_) {}
    const usedMem = Math.max(0, totalMem - freeMem);
    const memoryPct = totalMem > 0 ? round((usedMem / totalMem) * 100, 1) : 0;

    let load = [0, 0, 0];
    try {
      const rawLoad = osModule.loadavg();
      if (Array.isArray(rawLoad)) load = rawLoad.slice(0, 3).map(v => round(Number(v) || 0, 2));
    } catch (_) {}

    let uptime = 0;
    try { uptime = Math.floor(osModule.uptime() || 0); } catch (_) {}

    let hostname = '';
    try { hostname = String(osModule.hostname() || '').slice(0, 64); } catch (_) {}

    let cores = 0;
    try { cores = osModule.cpus().length; } catch (_) {}

    return {
      cpu,
      memory: {
        usedPct: memoryPct,
        usedBytes: usedMem,
        totalBytes: totalMem
      },
      load,
      uptime,
      hostname,
      cores,
      ts: now()
    };
  };
}

function parseDfPosix(stdout) {
  if (!stdout || typeof stdout !== 'string') return [];
  const lines = stdout.trim().split(/\r?\n/);
  const disks = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].trim().split(/\s+/);
    if (parts.length < 6) continue;
    const totalKb = Number(parts[1]);
    const usedKb = Number(parts[2]);
    const availKb = Number(parts[3]);
    const mount = parts.slice(5).join(' ');
    if (!Number.isFinite(totalKb) || totalKb <= 0) continue;
    if (/^\/(snap|proc|sys|dev|run)\b/.test(mount)) continue;
    disks.push({
      mount: mount.slice(0, 64),
      usedBytes: Math.max(0, usedKb * 1024),
      totalBytes: Math.max(0, totalKb * 1024),
      availBytes: Math.max(0, availKb * 1024),
      usedPct: round((usedKb / totalKb) * 100, 1)
    });
    if (disks.length >= 8) break;
  }
  return disks;
}

function parseLinuxNetDev(text) {
  if (!text || typeof text !== 'string') return null;
  let rxBytes = 0;
  let txBytes = 0;
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const iface = line.slice(0, idx).trim();
    if (!iface || iface === 'lo') continue;
    const cols = line.slice(idx + 1).trim().split(/\s+/);
    if (cols.length < 9) continue;
    rxBytes += Number(cols[0]) || 0;
    txBytes += Number(cols[8]) || 0;
  }
  return { rxBytes, txBytes };
}

function parsePsOutput(stdout, limit = 15) {
  if (!stdout || typeof stdout !== 'string') return [];
  const lines = stdout.trim().split(/\r?\n/);
  const list = [];
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const m = /^(\d+)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\S.*)$/.exec(trimmed);
    if (!m) continue;
    list.push({
      pid: Number(m[1]),
      cpuPct: round(Number(m[2]) || 0, 1),
      memPct: round(Number(m[3]) || 0, 1),
      name: String(m[4]).trim().slice(0, 64)
    });
    if (list.length >= limit) break;
  }
  return list;
}

function execFileAsync(bin, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 2500, maxBuffer: 512 * 1024, ...opts }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(stdout || '');
    });
  });
}

function readFileAsync(filePath) {
  return fs.promises.readFile(filePath, 'utf8').catch(() => null);
}

function killProcessSafe(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 1) {
    return { ok: false, error: 'Invalid process ID' };
  }
  if (num === process.pid) {
    return { ok: false, error: 'Cannot terminate Arya Dock itself' };
  }
  try {
    process.kill(num, 'SIGTERM');
    return { ok: true, pid: num };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Failed to terminate process' };
  }
}

module.exports = {
  round,
  readCpuSnapshot,
  computeCpuPercent,
  createOsMetricsSampler,
  parseDfPosix,
  parseLinuxNetDev,
  parsePsOutput,
  execFileAsync,
  readFileAsync,
  killProcessSafe
};
