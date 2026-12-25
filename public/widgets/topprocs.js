// Widget: Top processes — compact list sorted by CPU or memory.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('topprocs', {
    needs: ['procs'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      const sortBy = opts.sort === 'mem' ? 'mem' : 'cpu';
      const limit = Math.max(1, Math.min(15, Number(opts.limit) || 5));
      root.classList.add('w-topprocs');

      const titleEl = document.createElement('div');
      titleEl.className = 'w-widget-title';
      titleEl.textContent = opts.title || 'Top processes';

      const listEl = document.createElement('div');
      listEl.className = 'w-procs-list';

      root.appendChild(titleEl);
      root.appendChild(listEl);

      function apply(data) {
        listEl.textContent = '';
        if (!data || typeof data !== 'object') {
          const empty = document.createElement('div');
          empty.className = 'w-muted';
          empty.textContent = 'Waiting for process list…';
          listEl.appendChild(empty);
          return;
        }
        if (data.available === false) {
          const unavail = document.createElement('div');
          unavail.className = 'w-muted';
          unavail.textContent = data.reason || 'Unavailable on this host';
          listEl.appendChild(unavail);
          return;
        }
        const items = Array.isArray(data.list) ? data.list.slice() : [];
        items.sort((a, b) => sortBy === 'mem' ? (b.memPct - a.memPct) : (b.cpuPct - a.cpuPct));
        const top = items.slice(0, limit);
        if (top.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'w-muted';
          empty.textContent = 'No processes reported.';
          listEl.appendChild(empty);
          return;
        }
        for (const proc of top) {
          const row = document.createElement('div');
          row.className = 'w-proc-row';
          const name = document.createElement('span');
          name.className = 'w-proc-name';
          name.textContent = proc.name || `#${proc.pid}`;
          const stat = document.createElement('span');
          stat.className = 'w-proc-stat';
          stat.textContent = sortBy === 'mem'
            ? `${Number(proc.memPct || 0).toFixed(1)}% MEM`
            : `${Number(proc.cpuPct || 0).toFixed(1)}% CPU`;
          row.appendChild(name);
          row.appendChild(stat);
          listEl.appendChild(row);
        }
      }

      apply(ctx.data('procs'));
      return {
        update(payload) {
          if (payload && payload.channel === 'procs') apply(payload.data);
        }
      };
    }
  });
})();
