// Widget: Gauge — SVG radial arc gauge for CPU, memory, or primary disk.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  const METRIC_LABELS = {
    cpu: 'CPU',
    memory: 'Memory',
    disk: 'Disk'
  };

  A.widgets.register('gauge', {
    needs: ['metrics'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      const metric = Object.prototype.hasOwnProperty.call(METRIC_LABELS, opts.metric) ? opts.metric : 'cpu';
      root.classList.add('w-gauge', `w-gauge-${metric}`);

      const wrap = document.createElement('div');
      wrap.className = 'w-gauge-wrap';

      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 66');
      svg.setAttribute('class', 'w-gauge-svg');

      const r = 38;
      const circ = Math.PI * r; // semicircle arc length
      const track = document.createElementNS(svgNS, 'path');
      track.setAttribute('d', 'M 12 56 A 38 38 0 0 1 88 56');
      track.setAttribute('class', 'w-gauge-track');
      track.setAttribute('stroke-dasharray', String(circ));

      const arc = document.createElementNS(svgNS, 'path');
      arc.setAttribute('d', 'M 12 56 A 38 38 0 0 1 88 56');
      arc.setAttribute('class', 'w-gauge-arc');
      arc.setAttribute('stroke-dasharray', String(circ));
      arc.setAttribute('stroke-dashoffset', String(circ));

      svg.appendChild(track);
      svg.appendChild(arc);

      const valEl = document.createElement('div');
      valEl.className = 'w-gauge-value';
      valEl.textContent = '—';

      const labelEl = document.createElement('div');
      labelEl.className = 'w-gauge-label';
      labelEl.textContent = opts.label || METRIC_LABELS[metric];

      wrap.appendChild(svg);
      wrap.appendChild(valEl);
      root.appendChild(wrap);
      root.appendChild(labelEl);

      function apply(data) {
        labelEl.textContent = opts.label || METRIC_LABELS[metric];
        if (!data || typeof data !== 'object') {
          valEl.textContent = '—';
          arc.setAttribute('stroke-dashoffset', String(circ));
          return;
        }
        let pct = 0;
        if (metric === 'memory') {
          pct = data.memory && typeof data.memory === 'object' ? (Number(data.memory.usedPct) || 0) : 0;
        } else if (metric === 'disk') {
          const disks = Array.isArray(data.disks) ? data.disks : [];
          pct = disks[0] ? (Number(disks[0].usedPct) || 0) : 0;
        } else {
          pct = Number(data.cpu) || 0;
        }
        const clamped = Math.max(0, Math.min(100, pct));
        valEl.textContent = `${Math.round(clamped)}%`;
        arc.setAttribute('stroke-dashoffset', String(circ * (1 - clamped / 100)));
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
