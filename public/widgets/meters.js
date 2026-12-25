// Widget: Memory & disks — RAM + mounted disk usage bars.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
    if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)} MB`;
    return `${Math.round(n / 1024)} KB`;
  }

  function makeRow(labelText, pct, detailText) {
    const row = document.createElement('div');
    row.className = 'w-meter-row';
    const top = document.createElement('div');
    top.className = 'w-meter-top';
    const label = document.createElement('span');
    label.className = 'w-meter-label';
    label.textContent = labelText;
    const val = document.createElement('span');
    val.className = 'w-meter-val';
    val.textContent = detailText;
    top.appendChild(label);
    top.appendChild(val);

    const bar = document.createElement('div');
    bar.className = 'w-bar';
    const fill = document.createElement('div');
    fill.className = 'w-bar-fill';
    fill.style.width = `${Math.max(0, Math.min(100, Number(pct) || 0))}%`;
    bar.appendChild(fill);

    row.appendChild(top);
    row.appendChild(bar);
    return row;
  }

  A.widgets.register('meters', {
    needs: ['metrics'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      root.classList.add('w-meters');

      const titleEl = document.createElement('div');
      titleEl.className = 'w-widget-title';
      titleEl.textContent = opts.title || 'Memory & disks';

      const listEl = document.createElement('div');
      listEl.className = 'w-meters-list';

      root.appendChild(titleEl);
      root.appendChild(listEl);

      function apply(data) {
        listEl.textContent = '';
        if (!data || typeof data !== 'object') {
          const empty = document.createElement('div');
          empty.className = 'w-muted';
          empty.textContent = 'Waiting for host metrics…';
          listEl.appendChild(empty);
          return;
        }
        const mem = data.memory && typeof data.memory === 'object' ? data.memory : null;
        if (mem) {
          const pct = Number(mem.usedPct) || 0;
          listEl.appendChild(makeRow('RAM', pct, `${pct.toFixed(0)}% · ${formatBytes(mem.usedBytes)} / ${formatBytes(mem.totalBytes)}`));
        }
        const maxDisks = Math.max(1, Math.min(8, Number(opts.maxDisks) || 4));
        const disks = Array.isArray(data.disks) ? data.disks.slice(0, maxDisks) : [];
        for (const d of disks) {
          const pct = Number(d.usedPct) || 0;
          listEl.appendChild(makeRow(d.mount || '/', pct, `${pct.toFixed(0)}% · ${formatBytes(d.usedBytes)} / ${formatBytes(d.totalBytes)}`));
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
