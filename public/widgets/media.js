// Widget: Now playing — media metadata & transport controls.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  A.widgets.register('media', {
    needs: ['media'],
    mount(root, ctx) {
      const opts = ctx.options || {};
      root.classList.add('w-media');

      const header = document.createElement('div');
      header.className = 'w-media-head';
      const titleEl = document.createElement('div');
      titleEl.className = 'w-widget-title';
      titleEl.textContent = opts.title || 'Now playing';
      const sourceEl = document.createElement('div');
      sourceEl.className = 'w-media-source';
      header.appendChild(titleEl);
      if (opts.showSource !== false) header.appendChild(sourceEl);

      const trackEl = document.createElement('div');
      trackEl.className = 'w-media-track';
      trackEl.textContent = 'Nothing playing';

      const artistEl = document.createElement('div');
      artistEl.className = 'w-media-artist';
      artistEl.textContent = '';

      root.appendChild(header);
      root.appendChild(trackEl);
      root.appendChild(artistEl);

      if (opts.showControls !== false) {
        const controls = document.createElement('div');
        controls.className = 'w-media-controls';
        const buttons = [
          ['previous', '⏮', 'Previous track'],
          ['play-pause', '⏯', 'Play / Pause'],
          ['next', '⏭', 'Next track']
        ];
        for (const [cmd, icon, label] of buttons) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'w-media-btn';
          btn.textContent = icon;
          btn.title = label;
          btn.setAttribute('aria-label', label);
          btn.addEventListener('click', () => {
            ctx.action('mediaControl', { command: cmd });
          });
          controls.appendChild(btn);
        }
        root.appendChild(controls);
      }

      function apply(data) {
        if (!data || typeof data !== 'object') {
          trackEl.textContent = 'Waiting for media…';
          artistEl.textContent = '';
          sourceEl.textContent = '';
          return;
        }
        if (data.available === false) {
          trackEl.textContent = 'No media metadata';
          artistEl.textContent = 'Use transport buttons to control playback';
          sourceEl.textContent = 'Unavailable';
          return;
        }
        sourceEl.textContent = data.source || data.status || '';
        trackEl.textContent = data.title || 'Nothing playing';
        artistEl.textContent = [data.artist, data.album].filter(Boolean).join(' · ');
      }

      apply(ctx.data('media'));
      return {
        update(payload) {
          if (payload && payload.channel === 'media') apply(payload.data);
        }
      };
    }
  });
})();
