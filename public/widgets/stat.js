// Widget: Metric tile — host CPU / memory / load / uptime / host / cores.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  const METRIC_LABELS = {
    cpu: 'CPU usage',
    memory: 'Memory',
    disk: 'Primary disk',
    net: 'Network I/O',
    load: 'Load average',
    uptime: 'Uptime',
    host: 'Host',
    cores: 'CPU cores'
  };

  function formatUptime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const days = Math.floor(s / 86400);
    const hours = Math.floor((s % 86400) / 3600);
    const mins = Math.floor((s % 3600) / 60);
    if (days > 0) return `${days}d ${hours}h ${mins}m`;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m ${s % 60}s`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
    if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)} MB`;
    return `${Math.round(n / 1024)} KB`;
  }

  A.widgets.register('stat', {
    needs: ['metrics'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      const metric = Object.prototype.hasOwnProperty.call(METRIC_LABELS, opts.metric) ? opts.metric : 'cpu';
      root.classList.add('w-stat', `w-stat-${metric}`);

      const labelEl = document.createElement('div');
      labelEl.className = 'w-stat-label';
      const valueEl = document.createElement('div');
      valueEl.className = 'w-stat-value';
      valueEl.textContent = '—';
      const subEl = document.createElement('div');
      subEl.className = 'w-stat-sub';
      const barWrap = document.createElement('div');
      barWrap.className = 'w-bar w-stat-bar';
      const bar = document.createElement('div');
      bar.className = 'w-bar-fill';
      barWrap.appendChild(bar);

      root.appendChild(labelEl);
      root.appendChild(valueEl);
      root.appendChild(subEl);
      const showBarAllowed = metric === 'cpu' || metric === 'memory' || metric === 'disk' || metric === 'load';
      if (opts.showBar !== false && showBarAllowed) root.appendChild(barWrap);

      function setBar(percent) {
        const pct = Math.max(0, Math.min(100, Number(percent) || 0));
        bar.style.width = `${pct}%`;
        barWrap.setAttribute('aria-valuenow', String(Math.round(pct)));
      }

      function apply(data) {
        labelEl.textContent = opts.label || METRIC_LABELS[metric];
        if (!data || typeof data !== 'object') {
          valueEl.textContent = '—';
          subEl.textContent = 'Waiting for host metrics…';
          setBar(0);
          return;
        }
        const mem = data.memory && typeof data.memory === 'object' ? data.memory : {};
        switch (metric) {
          case 'memory': {
            const pct = Number(mem.usedPct) || 0;
            valueEl.textContent = `${pct.toFixed(1)}%`;
            subEl.textContent = mem.totalBytes > 0
              ? `${formatBytes(mem.usedBytes)} of ${formatBytes(mem.totalBytes)} used`
              : 'Memory usage';
            setBar(pct);
            break;
          }
          case 'disk': {
            const disks = Array.isArray(data.disks) ? data.disks : [];
            const first = disks[0];
            if (!first) {
              valueEl.textContent = '—';
              subEl.textContent = 'No disk data';
              setBar(0);
            } else {
              const pct = Number(first.usedPct) || 0;
              valueEl.textContent = `${pct.toFixed(1)}%`;
              subEl.textContent = `${first.mount || '/'} · ${formatBytes(first.usedBytes)} / ${formatBytes(first.totalBytes)}`;
              setBar(pct);
            }
            break;
          }
          case 'net': {
            const net = data.network && typeof data.network === 'object' ? data.network : null;
            if (!net) {
              valueEl.textContent = '—';
              subEl.textContent = 'Network rate unavailable';
            } else {
              const rx = Number(net.rxKBps) || 0;
              const tx = Number(net.txKBps) || 0;
              valueEl.textContent = `${(rx + tx).toFixed(1)} KB/s`;
              subEl.textContent = `↓ ${rx.toFixed(1)} · ↑ ${tx.toFixed(1)} KB/s`;
            }
            break;
          }
          case 'load': {
            const load = Array.isArray(data.load) ? data.load : [];
            const first = Number(load[0]) || 0;
            valueEl.textContent = first.toFixed(2);
            subEl.textContent = `1m · 5m ${(Number(load[1]) || 0).toFixed(2)} · 15m ${(Number(load[2]) || 0).toFixed(2)}`;
            const cores = Math.max(1, Number(data.cores) || 1);
            setBar((first / cores) * 100);
            break;
          }
          case 'uptime':
            valueEl.textContent = formatUptime(data.uptime);
            subEl.textContent = 'Host uptime';
            break;
          case 'host':
            valueEl.textContent = data.hostname ? String(data.hostname) : '—';
            valueEl.classList.add('is-text');
            subEl.textContent = 'Host name';
            break;
          case 'cores':
            valueEl.textContent = String(Number(data.cores) || 0);
            subEl.textContent = 'Logical CPU cores';
            break;
          case 'cpu':
          default: {
            const pct = Number(data.cpu) || 0;
            valueEl.textContent = `${pct.toFixed(1)}%`;
            subEl.textContent = `${Number(data.cores) || 0} logical cores`;
            setBar(pct);
            break;
          }
        }
      }

      apply(ctx.data('metrics'));
      return {
        update(payload) {
          if (payload && payload.channel === 'metrics') apply(payload.data);
        }
      };
    }
  });
})();
