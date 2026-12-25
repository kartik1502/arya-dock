// Widget: Image — image by URL or embedded data URL.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  const SAFE_IMAGE_URL = /^(https?:\/\/|\/|data:image\/(?:png|jpeg|jpg|gif|webp);base64,)/i;

  A.widgets.register('image', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const url = typeof opts.url === 'string' ? opts.url.trim() : '';
      const fit = opts.fit === 'contain' ? 'contain' : 'cover';
      root.classList.add('w-image');

      function showPlaceholder(message) {
        root.textContent = '';
        const box = document.createElement('div');
        box.className = 'w-image-empty';
        const icon = document.createElement('div');
        icon.className = 'w-image-empty-icon';
        icon.textContent = '🖼';
        const text = document.createElement('div');
        text.className = 'w-image-empty-text';
        text.textContent = message;
        box.appendChild(icon);
        box.appendChild(text);
        root.appendChild(box);
      }

      if (!url || !SAFE_IMAGE_URL.test(url)) {
        showPlaceholder(url ? 'Unsupported image URL' : 'Add an image URL in Studio');
        return;
      }

      const img = document.createElement('img');
      img.className = `w-image-img w-image-fit-${fit}`;
      img.alt = opts.alt || '';
      img.draggable = false;
      img.decoding = 'async';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => showPlaceholder('Image could not be loaded'));
      img.src = url;
      root.appendChild(img);
    }
  });
})();
