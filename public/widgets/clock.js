// Widget: Clock — live local time, date and weekday.
(function () {
  'use strict';
  const A = window.AryaDock;
  if (!A || !A.widgets) return;

  function pad2(n) { return String(n).padStart(2, '0'); }

  function formatTime(date, use24Hour) {
    const hours = date.getHours();
    const minutes = pad2(date.getMinutes());
    const seconds = pad2(date.getSeconds());
    if (use24Hour) return `${pad2(hours)}:${minutes}:${seconds}`;
    const suffix = hours >= 12 ? 'PM' : 'AM';
    const h12 = hours % 12 || 12;
    return `${h12}:${minutes}:${seconds} ${suffix}`;
  }

  A.widgets.register('clock', {
    mount(root, ctx) {
      const opts = ctx.options || {};
      const showSeconds = Boolean(opts.showSeconds);
      const showDate = opts.showDate !== false;
      const showWeekday = Boolean(opts.showWeekday);
      const use24Hour = opts.use24Hour !== false;

      root.classList.add('w-clock');
      const timeEl = document.createElement('div');
      timeEl.className = 'w-clock-time';
      root.appendChild(timeEl);

      const metaEl = document.createElement('div');
      metaEl.className = 'w-clock-meta';
      const dateEl = document.createElement('span');
      dateEl.className = 'w-clock-date';
      const weekdayEl = document.createElement('span');
      weekdayEl.className = 'w-clock-weekday';
      metaEl.appendChild(dateEl);
      metaEl.appendChild(weekdayEl);
      if (showDate || showWeekday) root.appendChild(metaEl);

      const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long' });

      function update() {
        const now = new Date();
        let text = formatTime(now, use24Hour);
        if (!showSeconds) {
          // Drop the seconds field from both 24h and 12h formats.
          text = use24Hour
            ? text.slice(0, 5)
            : text.replace(/:\d{2}(\s?[AP]M)$/i, '$1');
        }
        timeEl.textContent = text;
        dateEl.textContent = showDate ? dateFmt.format(now) : '';
        dateEl.style.display = showDate ? '' : 'none';
        weekdayEl.textContent = showWeekday ? weekdayFmt.format(now) : '';
        weekdayEl.style.display = showWeekday ? '' : 'none';
      }

      update();
      ctx.setInterval(update, showSeconds ? 1000 : 5000);
    }
  });
})();
