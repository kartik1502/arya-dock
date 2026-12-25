'use strict';

/**
 * Arya Dock — DataHub (Phase 2 multi-channel lazy telemetry & state hub)
 *
 * A lazy, subscription-driven data broadcaster for canvas widgets.
 * Collectors only run while at least one connected client has requested
 * a channel via SET_VIEW. Frames are sent only to subscribed clients.
 *
 * Channels:
 *   metrics — host CPU / memory / disks / network / load / uptime (+ 30-sample history)
 *   procs   — top running processes (pid, cpuPct, memPct, name)
 *   media   — active media session metadata (playing, status, title, artist, album, source)
 */

const hostCollectors = require('./collectors/host');

const CHANNELS = Object.freeze(['metrics', 'procs', 'media']);
const HISTORY_LIMIT = 30;

function normalizeNeeds(needs) {
  const out = new Set();
  if (!Array.isArray(needs)) return out;
  for (const kind of needs.slice(0, 16)) {
    if (typeof kind === 'string' && CHANNELS.includes(kind)) out.add(kind);
  }
  return out;
}

/**
 * Create the DataHub.
 * Supports:
 * - `sampler`: legacy metrics sampler override (Phase 1 compatibility)
 * - `platformAdapter`: platform adapter providing collectMetrics / getProcesses / getMedia
 * - `collectors`: optional per-channel async/sync collector overrides for tests
 */
function createDataHub(options = {}) {
  const baseIntervalMs = (typeof options.intervalMs === 'number' && options.intervalMs >= 50)
    ? options.intervalMs
    : 2000;
  const procsIntervalMs = (typeof options.procsIntervalMs === 'number' && options.procsIntervalMs >= 50)
    ? options.procsIntervalMs
    : Math.max(baseIntervalMs, 3000);
  const mediaIntervalMs = (typeof options.mediaIntervalMs === 'number' && options.mediaIntervalMs >= 50)
    ? options.mediaIntervalMs
    : Math.max(baseIntervalMs, 2500);

  const platformAdapter = options.platformAdapter || null;
  const customCollectors = options.collectors || {};
  const fallbackMetricsSampler = typeof options.sampler === 'function'
    ? options.sampler
    : hostCollectors.createOsMetricsSampler();

  const isClientOpen = typeof options.isClientOpen === 'function'
    ? options.isClientOpen
    : (client) => Boolean(client) && client.readyState === 1;

  const clients = new Set();
  const metricsHistory = [];
  let seq = 0;

  const channelDefs = {
    metrics: {
      intervalMs: baseIntervalMs,
      collect: () => {
        if (typeof customCollectors.metrics === 'function') return customCollectors.metrics();
        if (typeof options.sampler === 'function') return options.sampler();
        if (platformAdapter && typeof platformAdapter.collectMetrics === 'function') {
          return platformAdapter.collectMetrics();
        }
        return fallbackMetricsSampler();
      }
    },
    procs: {
      intervalMs: procsIntervalMs,
      collect: async () => {
        if (typeof customCollectors.procs === 'function') return customCollectors.procs();
        const caps = platformAdapter && typeof platformAdapter.capabilities === 'function'
          ? platformAdapter.capabilities()
          : {};
        if (!platformAdapter || typeof platformAdapter.getProcesses !== 'function' || caps.processes === false) {
          return { available: false, list: [], reason: 'Process listing not supported on this host' };
        }
        const list = await platformAdapter.getProcesses();
        return {
          available: true,
          canKill: Boolean(caps.killProcess && typeof platformAdapter.killProcess === 'function'),
          list: Array.isArray(list) ? list : []
        };
      }
    },
    media: {
      intervalMs: mediaIntervalMs,
      collect: async () => {
        if (typeof customCollectors.media === 'function') return customCollectors.media();
        const caps = platformAdapter && typeof platformAdapter.capabilities === 'function'
          ? platformAdapter.capabilities()
          : {};
        if (!platformAdapter || typeof platformAdapter.getMedia !== 'function' || !caps.mediaInfo) {
          return { available: false, playing: false, status: 'Unavailable', title: '', artist: '', album: '', source: '' };
        }
        const info = await platformAdapter.getMedia();
        if (!info || typeof info !== 'object') {
          return { available: true, playing: false, status: 'Stopped', title: '', artist: '', album: '', source: '' };
        }
        return { available: true, ...info };
      }
    }
  };

  const channelState = {};
  for (const ch of CHANNELS) {
    channelState[ch] = {
      timer: null,
      inFlight: false,
      lastFrame: null
    };
  }

  function clientNeeds(client) {
    return client && client.__aryaDataNeeds instanceof Set ? client.__aryaDataNeeds : new Set();
  }

  function hasSubscribers(channel) {
    for (const client of clients) {
      if (isClientOpen(client) && clientNeeds(client).has(channel)) return true;
    }
    return false;
  }

  function sendToClient(client, frame) {
    if (!isClientOpen(client)) return;
    try {
      client.send(JSON.stringify(frame));
    } catch (_) {}
  }

  function decorateMetrics(data) {
    if (!data || typeof data !== 'object') return data;
    const net = data.network && typeof data.network === 'object' ? data.network : null;
    metricsHistory.push({
      cpu: Number(data.cpu) || 0,
      memPct: data.memory && typeof data.memory === 'object' ? (Number(data.memory.usedPct) || 0) : 0,
      netRxKBps: net ? (Number(net.rxKBps) || 0) : 0,
      netTxKBps: net ? (Number(net.txKBps) || 0) : 0,
      ts: data.ts || Date.now()
    });
    if (metricsHistory.length > HISTORY_LIMIT) {
      metricsHistory.splice(0, metricsHistory.length - HISTORY_LIMIT);
    }
    return {
      ...data,
      history: metricsHistory.slice()
    };
  }

  function finishChannelTick(channel, state, data) {
    if (!data || typeof data !== 'object') return;
    if (channel === 'metrics') {
      data = decorateMetrics(data);
    }
    seq += 1;
    const frame = {
      type: 'WIDGET_DATA',
      channel,
      data,
      seq,
      ts: Date.now()
    };
    state.lastFrame = frame;
    for (const client of clients) {
      if (isClientOpen(client) && clientNeeds(client).has(channel)) {
        sendToClient(client, frame);
      }
    }
  }

  function tickChannel(channel) {
    const state = channelState[channel];
    const def = channelDefs[channel];
    if (!state || !def) return Promise.resolve();
    if (!hasSubscribers(channel)) {
      stopChannelTimer(channel);
      return Promise.resolve();
    }
    if (state.inFlight) return Promise.resolve();
    state.inFlight = true;
    try {
      const res = def.collect();
      if (res && typeof res.then === 'function') {
        return res.then((data) => {
          finishChannelTick(channel, state, data);
        }).catch(() => {}).finally(() => {
          state.inFlight = false;
        });
      }
      finishChannelTick(channel, state, res);
      state.inFlight = false;
      return Promise.resolve();
    } catch (_) {
      state.inFlight = false;
      return Promise.resolve();
    }
  }

  function ensureChannelTimer(channel) {
    const state = channelState[channel];
    const def = channelDefs[channel];
    if (!state || !def || state.timer) return;
    state.timer = setInterval(() => {
      tickChannel(channel);
    }, def.intervalMs);
    if (typeof state.timer.unref === 'function') state.timer.unref();
  }

  function stopChannelTimer(channel) {
    const state = channelState[channel];
    if (state && state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  /**
   * Register the channels a client currently needs. Called on SET_VIEW and
   * whenever a client's active page changes.
   */
  function setClientView(client, needs) {
    if (!client) return;
    const normalized = normalizeNeeds(needs);
    client.__aryaDataNeeds = normalized;
    if (normalized.size === 0) {
      clients.delete(client);
    } else {
      clients.add(client);
    }

    for (const ch of CHANNELS) {
      if (normalized.has(ch)) {
        ensureChannelTimer(ch);
        if (!channelState[ch].lastFrame) {
          tickChannel(ch);
        } else {
          sendToClient(client, channelState[ch].lastFrame);
        }
      } else if (!hasSubscribers(ch)) {
        stopChannelTimer(ch);
      }
    }
  }

  function removeClient(client) {
    if (!client) return;
    clients.delete(client);
    for (const ch of CHANNELS) {
      if (!hasSubscribers(ch)) stopChannelTimer(ch);
    }
  }

  function refreshChannel(channel) {
    if (CHANNELS.includes(channel) && hasSubscribers(channel)) {
      return tickChannel(channel);
    }
    return Promise.resolve();
  }

  function tick() {
    return tickChannel('metrics');
  }

  function close() {
    for (const ch of CHANNELS) {
      stopChannelTimer(ch);
    }
    for (const client of clients) {
      if (client && client.__aryaDataNeeds) client.__aryaDataNeeds = new Set();
    }
    clients.clear();
  }

  return {
    channelNames: CHANNELS,
    setClientView,
    removeClient,
    refreshChannel,
    tick,
    close,
    getStatus: () => {
      const channels = {};
      let anyRunning = false;
      for (const ch of CHANNELS) {
        const running = Boolean(channelState[ch].timer);
        if (running) anyRunning = true;
        channels[ch] = {
          running,
          subscribers: Array.from(clients).filter(c => isClientOpen(c) && clientNeeds(c).has(ch)).length
        };
      }
      const activeSubscribers = Array.from(clients).filter(c => isClientOpen(c) && clientNeeds(c).size > 0).length;
      return {
        running: anyRunning,
        subscribers: activeSubscribers,
        channels,
        seq
      };
    }
  };
}

module.exports = {
  CHANNELS,
  HISTORY_LIMIT,
  createOsMetricsSampler: hostCollectors.createOsMetricsSampler,
  computeCpuPercent: hostCollectors.computeCpuPercent,
  createDataHub
};
