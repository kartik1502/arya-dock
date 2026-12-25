// Widget: Countdown / Timer — start/pause/reset timer with device-local persistence.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  function formatRemaining(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  A.widgets.register('countdown', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const minutes = typeof opts.minutes === 'number' && opts.minutes > 0 ? opts.minutes : 5;
      const totalMs = minutes * 60 * 1000;

      root.classList.add('w-countdown');
      const title = document.createElement('div');
      title.className = 'w-widget-title';
      title.textContent = opts.title || 'Timer';
      root.appendChild(title);

      const timeEl = document.createElement('div');
      timeEl.className = 'w-countdown-time';
      timeEl.setAttribute('role', 'timer');
      timeEl.setAttribute('aria-live', 'off');
      root.appendChild(timeEl);

      const barWrap = document.createElement('div');
      barWrap.className = 'w-bar w-countdown-bar';
      const bar = document.createElement('div');
      bar.className = 'w-bar-fill';
      barWrap.appendChild(bar);
      if (opts.showProgress !== false) root.appendChild(barWrap);

      const controls = document.createElement('div');
      controls.className = 'w-countdown-controls';
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'w-pill-btn w-pill-primary';
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'w-pill-btn';
      resetBtn.textContent = 'Reset';
      controls.appendChild(toggleBtn);
      controls.appendChild(resetBtn);
      root.appendChild(controls);

      const saved = ctx.storage.get('timer', null);
      const hasMatchingSaved = saved && typeof saved === 'object' && saved.minutes === minutes;
      let state = {
        minutes,
        remainingMs: totalMs,
        deadline: null,
        running: false
      };
      if (hasMatchingSaved) {
        state.remainingMs = Math.max(0, Math.min(totalMs, Number(saved.remainingMs) || 0));
        state.running = Boolean(saved.running);
        state.deadline = typeof saved.deadline === 'number' ? saved.deadline : null;
        if (state.running && !state.deadline) {
          state.running = false;
        }
      }

      function persist() {
        ctx.storage.set('timer', {
          minutes,
          remainingMs: Math.round(state.remainingMs),
          deadline: state.deadline,
          running: state.running
        });
      }

      function syncRemaining() {
        if (state.running && state.deadline) {
          state.remainingMs = Math.max(0, state.deadline - Date.now());
          if (state.remainingMs <= 0) {
            state.remainingMs = 0;
            state.running = false;
            state.deadline = null;
            persist();
          }
        }
      }

      function render() {
        syncRemaining();
        const done = state.remainingMs <= 0 && !state.running;
        timeEl.textContent = formatRemaining(state.remainingMs);
        root.classList.toggle('is-running', state.running);
        root.classList.toggle('is-done', done);
        toggleBtn.textContent = state.running ? 'Pause' : (done ? 'Restart' : (state.remainingMs < totalMs ? 'Resume' : 'Start'));
        const remainingPct = Math.max(0, Math.min(100, (state.remainingMs / totalMs) * 100));
        bar.style.width = `${remainingPct}%`;
        barWrap.setAttribute('aria-valuenow', String(Math.round(remainingPct)));
      }

      function start() {
        if (state.remainingMs <= 0) state.remainingMs = totalMs;
        state.running = true;
        state.deadline = Date.now() + state.remainingMs;
        persist();
        render();
      }

      function pause() {
        syncRemaining();
        state.running = false;
        state.deadline = null;
        persist();
        render();
      }

      function reset() {
        state.running = false;
        state.deadline = null;
        state.remainingMs = totalMs;
        persist();
        render();
      }

      toggleBtn.addEventListener('click', () => {
        if (state.running) pause(); else start();
      });
      resetBtn.addEventListener('click', reset);

      if (!hasMatchingSaved && opts.autoStart) {
        start();
      } else {
        render();
      }
      ctx.setInterval(() => {
        if (!state.running) return;
        render();
      }, 250);
    }
  });
})();
