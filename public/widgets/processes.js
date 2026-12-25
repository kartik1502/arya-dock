// Widget: Processes — full process table with editor-only End Process action.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('processes', {
    needs: ['procs'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      const sortBy = opts.sort === 'mem' ? 'mem' : 'cpu';
      const limit = Math.max(1, Math.min(15, Number(opts.limit) || 10));
      const allowKill = opts.allowKill !== false;
      root.classList.add('w-processes');

      const titleEl = document.createElement('div');
      titleEl.className = 'w-widget-title';
      titleEl.textContent = opts.title || 'Processes';

      const tableWrap = document.createElement('div');
      tableWrap.className = 'w-procs-table';

      root.appendChild(titleEl);
      root.appendChild(tableWrap);

      function apply(data) {
        tableWrap.textContent = '';
        if (!data || typeof data !== 'object') {
          const empty = document.createElement('div');
          empty.className = 'w-muted';
          empty.textContent = 'Waiting for process list…';
          tableWrap.appendChild(empty);
          return;
        }
        if (data.available === false) {
          const unavail = document.createElement('div');
          unavail.className = 'w-muted';
          unavail.textContent = data.reason || 'Unavailable on this host';
          tableWrap.appendChild(unavail);
          return;
        }
        const items = Array.isArray(data.list) ? data.list.slice() : [];
        items.sort((a, b) => sortBy === 'mem' ? (b.memPct - a.memPct) : (b.cpuPct - a.cpuPct));
        const rows = items.slice(0, limit);
        const showKill = allowKill && data.canKill && ctx.canEdit && !ctx.preview;

        for (const proc of rows) {
          const row = document.createElement('div');
          row.className = 'w-proc-row w-proc-row-full';

          const name = document.createElement('span');
          name.className = 'w-proc-name';
          name.textContent = `${proc.name || 'proc'} (${proc.pid})`;

          const cpu = document.createElement('span');
          cpu.className = 'w-proc-stat';
          cpu.textContent = `${Number(proc.cpuPct || 0).toFixed(1)}%`;

          const mem = document.createElement('span');
          mem.className = 'w-proc-stat';
          mem.textContent = `${Number(proc.memPct || 0).toFixed(1)}%`;

          row.appendChild(name);
          row.appendChild(cpu);
          row.appendChild(mem);

          if (showKill) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'w-proc-kill';
            btn.textContent = 'End';
            btn.title = `Terminate PID ${proc.pid}`;
            btn.addEventListener('click', () => {
              ctx.action('killProcess', { pid: proc.pid });
            });
            row.appendChild(btn);
          }
          tableWrap.appendChild(row);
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
