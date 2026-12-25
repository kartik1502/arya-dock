// Widget: Shortcut grid — bridge existing Arya keypad tiles onto a canvas page.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('shortcut-grid', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const source = opts.source === 'page-buttons' ? 'page-buttons' : 'all-buttons';
      const columns = Number.isInteger(opts.columns) && opts.columns > 0 ? Math.min(12, opts.columns) : 0;
      const showLabels = opts.showLabels !== false;

      const candidates = source === 'page-buttons'
        ? (Array.isArray(ctx.keypadButtons) ? ctx.keypadButtons : [])
        : ((Array.isArray(ctx.allButtons) && ctx.allButtons.length > 0) ? ctx.allButtons : ctx.keypadButtons);
      const buttons = (Array.isArray(candidates) ? candidates : []).filter(b => b && typeof b === 'object' && b.id !== '__back__').slice(0, 60);

      root.classList.add('w-shortcut-grid');
      if (opts.title) {
        const title = document.createElement('div');
        title.className = 'w-widget-title';
        title.textContent = opts.title;
        root.appendChild(title);
      }

      if (buttons.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'w-empty-text';
        empty.textContent = 'No keypad tiles to show. Add tiles on a keypad page first.';
        root.appendChild(empty);
        return;
      }

      const grid = document.createElement('div');
      grid.className = 'w-sg-grid' + (columns > 0 ? '' : ' w-sg-auto');
      if (columns > 0) grid.style.setProperty('--sg-cols', String(columns));
      root.appendChild(grid);

      for (const button of buttons) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'w-sg-tile';
        tile.style.setProperty('--tile-accent', button.color || '#1c69d4');
        tile.title = button.sublabel ? `${button.label || 'Shortcut'} — ${button.sublabel}` : (button.label || 'Shortcut');

        const icon = document.createElement('span');
        icon.className = 'w-sg-icon';
        icon.textContent = button.icon || '⚡';
        tile.appendChild(icon);

        if (showLabels) {
          const label = document.createElement('span');
          label.className = 'w-sg-label';
          label.textContent = button.label || 'KEY';
          tile.appendChild(label);
        }

        tile.addEventListener('click', () => {
          ctx.pressButton(button.id);
        });
        grid.appendChild(tile);
      }
    }
  });
})();
