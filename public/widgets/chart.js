// Widget: Chart — live SVG sparkline/area chart from DataHub metrics history.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  const METRIC_LABELS = {
    cpu: 'CPU %',
    memory: 'Memory %',
    net: 'Network KB/s'
  };

  A.widgets.register('chart', {
    needs: ['metrics'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      const metric = Object.prototype.hasOwnProperty.call(METRIC_LABELS, opts.metric) ? opts.metric : 'cpu';
      root.classList.add('w-chart', `w-chart-${metric}`);

      const head = document.createElement('div');
      head.className = 'w-chart-head';
      const titleEl = document.createElement('div');
      titleEl.className = 'w-chart-title';
      titleEl.textContent = opts.label || METRIC_LABELS[metric];
      const valEl = document.createElement('div');
      valEl.className = 'w-chart-val';
      valEl.textContent = '—';
      head.appendChild(titleEl);
      head.appendChild(valEl);

      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 240 80');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('class', 'w-chart-svg');

      if (opts.showGrid !== false) {
        for (const y of [20, 40, 60]) {
          const line = document.createElementNS(svgNS, 'line');
          line.setAttribute('x1', '0');
          line.setAttribute('x2', '240');
          line.setAttribute('y1', String(y));
          line.setAttribute('y2', String(y));
          line.setAttribute('class', 'w-chart-grid');
          svg.appendChild(line);
        }
      }

      const area = document.createElementNS(svgNS, 'polygon');
      area.setAttribute('class', 'w-chart-area');
      const poly = document.createElementNS(svgNS, 'polyline');
      poly.setAttribute('class', 'w-chart-line');
      svg.appendChild(area);
      svg.appendChild(poly);

      root.appendChild(head);
      root.appendChild(svg);

      function apply(data) {
        titleEl.textContent = opts.label || METRIC_LABELS[metric];
        const history = data && Array.isArray(data.history) ? data.history : [];
        if (history.length === 0) {
          valEl.textContent = '—';
          poly.setAttribute('points', '');
          area.setAttribute('points', '');
          return;
        }
        const values = history.map((pt) => {
          if (metric === 'memory') return Number(pt.memPct) || 0;
          if (metric === 'net') return (Number(pt.netRxKBps) || 0) + (Number(pt.netTxKBps) || 0);
          return Number(pt.cpu) || 0;
        });
        const latest = values[values.length - 1];
        valEl.textContent = metric === 'net' ? `${latest.toFixed(1)} KB/s` : `${latest.toFixed(1)}%`;

        const maxVal = metric === 'net'
          ? Math.max(10, ...values)
          : 100;
        const n = values.length;
        const pts = values.map((v, i) => {
          const x = n === 1 ? 240 : (i / (n - 1)) * 240;
          const y = 76 - (Math.max(0, Math.min(maxVal, v)) / maxVal) * 70;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        poly.setAttribute('points', pts.join(' '));
        area.setAttribute('points', `0,78 ${pts.join(' ')} 240,78`);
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
