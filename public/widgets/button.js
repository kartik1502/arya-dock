// Widget: Action button — single large button bound to a keypad tile.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('button', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const boundId = opts.buttonId;
      const pool = Array.isArray(ctx.allButtons) && ctx.allButtons.length > 0 ? ctx.allButtons : ctx.keypadButtons;
      let bound = null;
      if (boundId !== undefined && boundId !== null && boundId !== '') {
        bound = (Array.isArray(pool) ? pool : []).find(b => b && String(b.id) === String(boundId)) || null;
      }

      root.classList.add('w-button');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'w-action-btn';
      btn.style.setProperty('--btn-accent', opts.color || '#1c69d4');

      const icon = document.createElement('span');
      icon.className = 'w-action-icon';
      icon.textContent = opts.icon || (bound && bound.icon) || '▶';

      const label = document.createElement('span');
      label.className = 'w-action-label';
      label.textContent = opts.label || (bound && bound.label) || (boundId ? `Key ${boundId}` : 'Unbound button');

      btn.appendChild(icon);
      btn.appendChild(label);

      if (opts.showSublabel !== false) {
        const sub = document.createElement('span');
        sub.className = 'w-action-sub';
        sub.textContent = bound ? (bound.sublabel || '') : 'Pick a keypad tile in Studio';
        btn.appendChild(sub);
      }

      if (!bound) {
        btn.disabled = true;
        btn.classList.add('is-unbound');
      } else {
        btn.addEventListener('click', () => ctx.pressButton(bound.id));
      }
      root.appendChild(btn);
    }
  });
})();
