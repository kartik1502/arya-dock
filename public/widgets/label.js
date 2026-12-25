// Widget: Title / Label — heading text with an optional subtitle.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('label', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const align = ['left', 'center', 'right'].includes(opts.align) ? opts.align : 'left';
      const size = ['sm', 'md', 'lg', 'xl'].includes(opts.size) ? opts.size : 'md';

      root.classList.add('w-label', `w-label-${size}`, `w-align-${align}`);
      const title = document.createElement('div');
      title.className = 'w-label-title';
      title.textContent = opts.text || '';
      root.appendChild(title);

      if (opts.subtitle) {
        const sub = document.createElement('div');
        sub.className = 'w-label-subtitle';
        sub.textContent = opts.subtitle;
        root.appendChild(sub);
      }
    }
  });
})();
