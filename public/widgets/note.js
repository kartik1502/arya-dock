// Widget: Note — static note or scratchpad text.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('note', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const align = ['left', 'center', 'right'].includes(opts.align) ? opts.align : 'left';
      root.classList.add('w-note', `w-align-${align}`);

      if (opts.title) {
        const heading = document.createElement('div');
        heading.className = 'w-note-title';
        heading.textContent = opts.title;
        root.appendChild(heading);
      }
      const body = document.createElement('div');
      body.className = 'w-note-body';
      body.textContent = opts.text || '';
      if (!opts.text) {
        body.classList.add('w-empty-text');
        body.textContent = 'Double-click in Studio to add a note.';
      }
      root.appendChild(body);
    }
  });
})();
