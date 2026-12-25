// Widget: Counter — tap counter with configurable step and bounds.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('counter', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const min = typeof opts.min === 'number' ? opts.min : 0;
      const max = typeof opts.max === 'number' ? Math.max(min, opts.max) : 9999;
      const step = typeof opts.step === 'number' && opts.step > 0 ? opts.step : 1;

      function clampVal(v) {
        const n = Number(v);
        if (!Number.isFinite(n)) return min;
        return Math.max(min, Math.min(max, Math.round(n)));
      }

      let value = clampVal(ctx.storage.get('value', typeof opts.start === 'number' ? opts.start : 0));

      root.classList.add('w-counter');
      const title = document.createElement('div');
      title.className = 'w-widget-title';
      title.textContent = opts.title || 'Counter';
      root.appendChild(title);

      const valueRow = document.createElement('div');
      valueRow.className = 'w-counter-value-row';
      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'w-icon-btn';
      minusBtn.textContent = '−';
      minusBtn.setAttribute('aria-label', 'Decrease counter');
      const valueEl = document.createElement('div');
      valueEl.className = 'w-counter-value';
      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'w-icon-btn';
      plusBtn.textContent = '+';
      plusBtn.setAttribute('aria-label', 'Increase counter');
      valueRow.appendChild(minusBtn);
      valueRow.appendChild(valueEl);
      valueRow.appendChild(plusBtn);
      root.appendChild(valueRow);

      const unitEl = document.createElement('div');
      unitEl.className = 'w-counter-unit';
      if (opts.unit) root.appendChild(unitEl);

      function render() {
        valueEl.textContent = String(value);
        unitEl.textContent = opts.unit || '';
        minusBtn.disabled = value <= min;
        plusBtn.disabled = value >= max;
      }

      function change(delta) {
        const next = clampVal(value + delta);
        if (next === value) return;
        value = next;
        ctx.storage.set('value', value);
        render();
      }

      minusBtn.addEventListener('click', () => change(-step));
      plusBtn.addEventListener('click', () => change(step));
      render();
    }
  });
})();
