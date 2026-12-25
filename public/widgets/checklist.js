// Widget: Checklist — device-local check state with optional progress.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('checklist', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const items = Array.isArray(opts.items) ? opts.items : [];
      root.classList.add('w-checklist');

      const header = document.createElement('div');
      header.className = 'w-checklist-header';
      const title = document.createElement('div');
      title.className = 'w-widget-title';
      title.textContent = opts.title || 'Checklist';
      const countEl = document.createElement('div');
      countEl.className = 'w-checklist-count';
      header.appendChild(title);
      header.appendChild(countEl);
      root.appendChild(header);

      const list = document.createElement('div');
      list.className = 'w-checklist-list';
      root.appendChild(list);

      const barWrap = document.createElement('div');
      barWrap.className = 'w-bar w-checklist-bar';
      const bar = document.createElement('div');
      bar.className = 'w-bar-fill';
      barWrap.appendChild(bar);
      if (opts.showProgress !== false) root.appendChild(barWrap);

      let saved = ctx.storage.get('checked', {});
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};

      function refreshProgress() {
        const total = items.length;
        const done = items.filter(item => Boolean(saved[item])).length;
        countEl.textContent = total > 0 ? `${done}/${total}` : '';
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        bar.style.width = `${pct}%`;
        barWrap.setAttribute('aria-valuenow', String(pct));
      }

      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'w-empty-text';
        empty.textContent = 'No items yet. Add items in Studio.';
        list.appendChild(empty);
        refreshProgress();
        return;
      }

      for (const item of items) {
        const row = document.createElement('label');
        row.className = 'w-checklist-row';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'w-checklist-box';
        input.checked = Boolean(saved[item]);
        row.classList.toggle('is-done', input.checked);
        const text = document.createElement('span');
        text.className = 'w-checklist-text';
        text.textContent = item;
        row.appendChild(input);
        row.appendChild(text);
        input.addEventListener('change', () => {
          saved[item] = input.checked;
          row.classList.toggle('is-done', input.checked);
          ctx.storage.set('checked', saved);
          refreshProgress();
        });
        list.appendChild(row);
      }
      refreshProgress();
    }
  });
})();
