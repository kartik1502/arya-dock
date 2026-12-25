// Widget: Progress — static progress bar for goals, quotas or focus blocks.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('progress', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const rawValue = Number(opts.value);
      const value = Number.isFinite(rawValue) ? Math.max(0, Math.min(100, rawValue)) : 0;
      const unit = typeof opts.unit === 'string' ? opts.unit : '%';
      root.classList.add('w-progress');

      const header = document.createElement('div');
      header.className = 'w-progress-header';
      const title = document.createElement('div');
      title.className = 'w-widget-title';
      title.textContent = opts.title || 'Progress';
      header.appendChild(title);
      if (opts.showValue !== false) {
        const valueText = document.createElement('div');
        valueText.className = 'w-progress-value';
        valueText.textContent = `${value}${unit}`;
        header.appendChild(valueText);
      }
      root.appendChild(header);

      const barWrap = document.createElement('div');
      barWrap.className = 'w-bar w-progress-bar';
      barWrap.setAttribute('role', 'progressbar');
      barWrap.setAttribute('aria-valuemin', '0');
      barWrap.setAttribute('aria-valuemax', '100');
      barWrap.setAttribute('aria-valuenow', String(value));
      const bar = document.createElement('div');
      bar.className = 'w-bar-fill';
      bar.style.width = `${value}%`;
      barWrap.appendChild(bar);
      root.appendChild(barWrap);
    }
  });
})();
