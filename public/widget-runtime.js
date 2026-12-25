// ==========================================================================
// ARYA DOCK — WIDGET RUNTIME (schema v3, Phase 1)
// Renders canvas pages, resolves scoped appearance and routes DataHub frames
// to mounted widgets. Shared by the panel (public/app.js) and Studio preview.
// ==========================================================================
(function (global) {
  'use strict';

  const AryaDock = global.AryaDock = global.AryaDock || {};
  if (!AryaDock.widgets || typeof AryaDock.widgets.get !== 'function') {
    throw new Error('widget-runtime.js requires widget-api.js to be loaded first');
  }

  const widgets = AryaDock.widgets;
  const controllers = new Set();
  const latestData = Object.create(null);
  let lastViewSignature = '';

  const DEFAULT_RADIUS = 14;
  const DEFAULT_GAP = 12;
  const DEFAULT_PADDING = 12;
  const DEFAULT_ACCENT = '#38bdf8';

  function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function pick() {
    for (let i = 0; i < arguments.length; i++) {
      const value = arguments[i];
      if (value !== null && value !== undefined) return value;
    }
    return undefined;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function cloneOptions(meta, saved) {
    const out = {};
    const options = meta && Array.isArray(meta.options) ? meta.options : [];
    for (const spec of options) {
      if (isObject(saved) && Object.prototype.hasOwnProperty.call(saved, spec.key)) {
        const value = saved[spec.key];
        out[spec.key] = Array.isArray(value) ? value.slice() : value;
      } else {
        out[spec.key] = Array.isArray(spec.default) ? spec.default.slice() : spec.default;
      }
    }
    // Keep any extra saved keys (forward compatibility with newer server catalogs)
    if (isObject(saved)) {
      for (const key of Object.keys(saved)) {
        if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = saved[key];
      }
    }
    return out;
  }

  /**
   * Resolve appearance from three scopes (global -> page -> widget).
   * Null/undefined at a child scope inherits from its parent.
   */
  function resolveAppearance(globalAppearance, pageAppearance, widgetAppearance) {
    const g = isObject(globalAppearance) ? globalAppearance : {};
    const p = isObject(pageAppearance) ? pageAppearance : {};
    const w = isObject(widgetAppearance) ? widgetAppearance : {};
    return {
      theme: pick(g.theme, 'cockpit'),
      style: pick(w.style, p.style, g.style, 'default'),
      accent: pick(w.accent, p.accent, g.accent, DEFAULT_ACCENT),
      radius: pick(w.radius, p.radius, g.radius, DEFAULT_RADIUS),
      gap: pick(p.gap, g.gap, DEFAULT_GAP),
      padding: pick(w.padding, p.padding, g.padding, DEFAULT_PADDING),
      font: pick(p.font, g.font, null),
      fontScale: pick(p.fontScale, g.fontScale, 100),
      border: pick(w.border, p.border, g.border, true),
      shadow: pick(w.shadow, p.shadow, g.shadow, true)
    };
  }

  function applyRootAppearance(root, payload) {
    const globalAppearance = payload.appearance || {};
    const pageAppearance = payload.pageAppearance || null;
    const pageResolved = resolveAppearance(globalAppearance, pageAppearance, null);
    root.className = `arya-canvas arya-canvas-style-${pageResolved.style}`;
    root.dataset.theme = pageResolved.theme;
    root.dataset.style = pageResolved.style;
    root.dataset.orientation = payload.__orientation || 'landscape';
    root.style.setProperty('--canvas-accent', pageResolved.accent);
    root.style.setProperty('--canvas-radius', `${pageResolved.radius}px`);
    root.style.setProperty('--canvas-gap', `${pageResolved.gap}px`);
    root.style.setProperty('--canvas-padding', `${pageResolved.padding}px`);
    root.style.setProperty('--canvas-font-scale', String(Number(pageResolved.fontScale) / 100 || 1));
    if (pageResolved.font) {
      root.style.setProperty('--canvas-font', pageResolved.font);
    } else {
      root.style.removeProperty('--canvas-font');
    }
    if (pageResolved.border === false) root.classList.add('no-border');
    if (pageResolved.shadow === false) root.classList.add('no-shadow');
  }

  function applyBackground(root, background) {
    const bg = isObject(background) ? background : null;
    const layer = document.createElement('div');
    layer.className = 'arya-canvas-bg';
    layer.setAttribute('aria-hidden', 'true');
    const dim = document.createElement('div');
    dim.className = 'arya-canvas-dim';
    dim.setAttribute('aria-hidden', 'true');

    if (bg && bg.source === 'color') {
      root.classList.add('has-custom-bg');
      layer.style.background = bg.color || '#050811';
    } else if (bg && bg.source === 'gradient') {
      root.classList.add('has-custom-bg');
      layer.style.background = `linear-gradient(135deg, ${bg.from || '#0f172a'} 0%, ${bg.to || '#04060b'} 100%)`;
    }
    const dimValue = bg && typeof bg.dim === 'number' ? clamp(bg.dim, 0, 100) : 0;
    if (dimValue > 0) {
      dim.style.opacity = String((dimValue / 100) * 0.65);
    }
    root.appendChild(layer);
    root.appendChild(dim);
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function findFreeSpot(occupied, w, h, cols, rows) {
    for (let y = 0; y <= rows - h; y++) {
      for (let x = 0; x <= cols - w; x++) {
        const candidate = { x, y, w, h };
        let overlap = false;
        for (const rect of occupied) {
          if (rectsOverlap(rect, candidate)) { overlap = true; break; }
        }
        if (!overlap) return { x, y };
      }
    }
    return null;
  }

  function computePlacement(widget, upright) {
    const saved = isObject(widget) ? widget : {};
    const w = {
      x: Number.isInteger(saved.x) ? saved.x : 0,
      y: Number.isInteger(saved.y) ? saved.y : 0,
      w: Math.max(1, Number.isInteger(saved.w) ? saved.w : 3),
      h: Math.max(1, Number.isInteger(saved.h) ? saved.h : 2)
    };
    if (!upright) return w;
    if (isObject(saved.upright)) {
      return {
        x: clamp(saved.upright.x, 0, 5),
        y: clamp(saved.upright.y, 0, 17),
        w: clamp(saved.upright.w, 1, 6),
        h: clamp(saved.upright.h, 1, 18)
      };
    }
    // Derive a sensible upright rectangle from the landscape placement.
    const w2 = clamp(Math.round(w.w * 0.5) || 1, 1, 6);
    const x2 = clamp(Math.floor(w.x * 0.5), 0, 6 - w2);
    return { x: x2, y: w.y, w: w2, h: w.h };
  }

  function createStorage(prefix) {
    const memory = Object.create(null);
    return {
      get(key, fallback) {
        try {
          const raw = global.localStorage.getItem(`${prefix}:${key}`);
          if (raw === null) return fallback;
          return JSON.parse(raw);
        } catch (_) {
          return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : fallback;
        }
      },
      set(key, value) {
        memory[key] = value;
        try {
          global.localStorage.setItem(`${prefix}:${key}`, JSON.stringify(value));
        } catch (_) {}
      }
    };
  }

  function renderMissingWidget(contentEl, type) {
    contentEl.textContent = '';
    const box = document.createElement('div');
    box.className = 'w-missing';
    const title = document.createElement('div');
    title.className = 'w-missing-title';
    title.textContent = 'Widget unavailable';
    const sub = document.createElement('div');
    sub.className = 'w-missing-sub';
    sub.textContent = `This client has no renderer for "${String(type)}".`;
    box.appendChild(title);
    box.appendChild(sub);
    contentEl.appendChild(box);
  }

  function mountOne(controller, widget, layer, placement, globalAppearance, pageAppearance) {
    const el = document.createElement('div');
    el.className = 'arya-widget';
    el.dataset.widgetId = widget.id;
    el.dataset.widgetType = widget.type;
    el.style.gridColumn = `${placement.x + 1} / span ${placement.w}`;
    el.style.gridRow = `${placement.y + 1} / span ${placement.h}`;

    const resolved = resolveAppearance(globalAppearance, pageAppearance, widget.appearance);
    el.classList.add(`arya-widget-style-${resolved.style}`);
    if (resolved.border === false) el.classList.add('no-border');
    if (resolved.shadow === false) el.classList.add('no-shadow');
    el.style.setProperty('--widget-accent', resolved.accent);
    el.style.setProperty('--widget-radius', `${resolved.radius}px`);
    el.style.setProperty('--widget-padding', `${resolved.padding}px`);

    const contentEl = document.createElement('div');
    contentEl.className = 'arya-widget-content';
    el.appendChild(contentEl);
    layer.appendChild(el);

    const def = widgets.get(widget.type);
    if (!def) {
      renderMissingWidget(contentEl, widget.type);
      return { widget, el, contentEl, def: null, instance: null };
    }

    const intervals = new Set();
    const cleanups = [];
    const storagePrefix = `arya_widget_state:${controller.workspaceId || 'ws'}:${controller.pageId || 'page'}:${widget.id}`;
    const ctx = {
      widget,
      options: cloneOptions(controller.catalogMeta[widget.type] || null, widget.options),
      pageId: controller.pageId,
      pageName: controller.pageName,
      workspaceId: controller.workspaceId,
      mode: controller.mode,
      preview: controller.preview,
      allButtons: controller.allButtons,
      keypadButtons: controller.keypadButtons,
      data(channel) {
        return Object.prototype.hasOwnProperty.call(latestData, channel) ? latestData[channel] : null;
      },
      pressButton(buttonId) {
        if (controller.options && typeof controller.options.onAction === 'function') {
          controller.options.onAction({ widget, buttonId });
          return;
        }
        if (controller.preview || !controller.options || typeof controller.options.send !== 'function') return;
        try {
          controller.options.send({
            type: 'WIDGET_ACTION',
            pageId: controller.pageId,
            widgetId: widget.id,
            action: 'press',
            payload: { buttonId }
          });
        } catch (_) {}
      },
      action(actionName, payload) {
        if (controller.preview || !controller.options || typeof controller.options.send !== 'function') return;
        try {
          controller.options.send({
            type: 'WIDGET_ACTION',
            pageId: controller.pageId,
            widgetId: widget.id,
            action: actionName,
            payload: payload || {}
          });
        } catch (_) {}
      },
      storage: createStorage(storagePrefix),
      setInterval(fn, ms) {
        const id = global.setInterval(() => {
          try { fn(); } catch (err) { console.warn('[Arya Dock] Widget timer error:', err); }
        }, ms);
        intervals.add(id);
        return id;
      },
      clearInterval(id) {
        global.clearInterval(id);
        intervals.delete(id);
      },
      onCleanup(fn) {
        if (typeof fn === 'function') cleanups.push(fn);
      }
    };

    let instance = null;
    try {
      instance = def.mount(contentEl, ctx) || {};
    } catch (err) {
      console.warn(`[Arya Dock] Widget "${widget.type}" failed to mount:`, err);
      contentEl.textContent = '';
      const box = document.createElement('div');
      box.className = 'w-missing';
      box.textContent = 'Widget failed to render.';
      contentEl.appendChild(box);
      instance = {};
    }

    return {
      widget,
      el,
      contentEl,
      def,
      instance,
      cleanup() {
        for (const id of intervals) global.clearInterval(id);
        intervals.clear();
        for (const fn of cleanups) {
          try { fn(); } catch (_) {}
        }
        cleanups.length = 0;
        if (instance && typeof instance.destroy === 'function') {
          try { instance.destroy(); } catch (_) {}
        }
      }
    };
  }

  /**
   * Mount a canvas page inside `container`.
   *
   * payload: { widgets, appearance, pageAppearance, background, pageId, pageName,
   *            workspaceId, keypadButtons, allButtons }
   * options: { mode, preview, send, subscribe, orientation, onAction, onData, editable }
   */
  function mountCanvas(container, payload, options) {
    if (!container) throw new Error('mountCanvas requires a container element');
    if (container.__aryaRuntimeController) {
      try { container.__aryaRuntimeController.destroy(); } catch (_) {}
    }
    const opts = options || {};
    const data = payload || {};
    const orientation = opts.orientation || (global.innerWidth < global.innerHeight ? 'upright' : 'landscape');
    const widgetsList = Array.isArray(data.widgets) ? data.widgets.filter(w => w && typeof w === 'object') : [];

    const root = document.createElement('div');
    const rootPayload = { ...data, __orientation: orientation };
    applyRootAppearance(root, rootPayload);
    applyBackground(root, data.background);

    const layer = document.createElement('div');
    layer.className = 'arya-widget-layer';
    root.appendChild(layer);
    container.textContent = '';
    container.appendChild(root);

    const cols = orientation === 'upright' ? 6 : 12;
    const placed = [];
    const rects = [];
    for (const widget of widgetsList) {
      let placement = computePlacement(widget, orientation === 'upright');
      placement.w = clamp(placement.w, 1, cols);
      placement.h = clamp(placement.h, 1, 18);
      placement.x = clamp(placement.x, 0, cols - placement.w);
      placement.y = clamp(placement.y, 0, 17);
      if (orientation === 'upright' && !isObject(widget.upright)) {
        // Fallback mapping can overlap; relocate to the first free spot.
        let overlap = false;
        for (const rect of rects) {
          if (rectsOverlap(rect, placement)) { overlap = true; break; }
        }
        if (overlap) {
          const spot = findFreeSpot(rects, placement.w, placement.h, cols, 18);
          if (spot) { placement = { ...placement, x: spot.x, y: spot.y }; }
        }
      }
      rects.push(placement);
      placed.push({ widget, placement });
    }

    let maxBottom = 6;
    for (const item of placed) {
      maxBottom = Math.max(maxBottom, item.placement.y + item.placement.h);
    }
    const rows = clamp(maxBottom, 6, 18);
    layer.style.setProperty('--canvas-cols', String(cols));
    layer.style.setProperty('--canvas-rows', String(rows));

    const controller = {
      root,
      layer,
      container,
      pageId: data.pageId || null,
      workspaceId: data.workspaceId || null,
      pageName: data.pageName || '',
      mode: opts.mode || (opts.preview ? 'preview' : 'panel'),
      preview: Boolean(opts.preview),
      options: opts,
      catalogMeta: opts.catalogMeta || {},
      allButtons: Array.isArray(data.allButtons) ? data.allButtons : [],
      keypadButtons: Array.isArray(data.keypadButtons) ? data.keypadButtons : [],
      widgets: [],
      orientation,
      setSelected(widgetId) {
        for (const mounted of this.widgets) {
          mounted.el.classList.toggle('selected', mounted.widget.id === widgetId);
          mounted.el.setAttribute('aria-selected', mounted.widget.id === widgetId ? 'true' : 'false');
        }
      },
      getWidgetElement(widgetId) {
        const found = this.widgets.find(m => m.widget.id === widgetId);
        return found ? found.el : null;
      },
      destroy() {
        for (const mounted of this.widgets) {
          if (typeof mounted.cleanup === 'function') mounted.cleanup();
        }
        this.widgets.length = 0;
        controllers.delete(this);
        container.textContent = '';
        if (container.__aryaRuntimeController === this) {
          delete container.__aryaRuntimeController;
        }
      }
    };

    container.__aryaRuntimeController = controller;
    controllers.add(controller);

    for (const item of placed) {
      const mounted = mountOne(controller, item.widget, layer, item.placement, data.appearance, data.pageAppearance);
      controller.widgets.push(mounted);
    }

    // Subscribe the server DataHub to the union of channels this page needs.
    const needed = widgets.needs(widgetsList.map(w => w.type));
    if (typeof opts.send === 'function' && opts.subscribe !== false) {
      requestView(opts.send, 'canvas', needed);
    }

    return controller;
  }

  function requestView(send, pageKind, needs) {
    if (typeof send !== 'function') return;
    const normalized = Array.from(new Set(Array.isArray(needs) ? needs : [])).sort((a, b) => String(a).localeCompare(String(b)));
    const signature = `${pageKind || 'canvas'}|${normalized.join(',')}`;
    if (signature === lastViewSignature) return;
    lastViewSignature = signature;
    try {
      send({ type: 'SET_VIEW', pageKind: pageKind || 'canvas', needs: normalized });
    } catch (_) {}
  }

  function clearView(send) {
    requestView(send, 'keypad', []);
  }

  function resetSubscriptions() {
    lastViewSignature = '';
  }

  /**
   * Handle a WIDGET_DATA frame from the server and push it to all mounted
   * widgets that declared the matching channel.
   */
  function handleData(frame) {
    if (!frame || typeof frame !== 'object') return;
    const channel = frame.channel;
    if (typeof channel !== 'string' || !channel) return;
    if (!frame.data || typeof frame.data !== 'object') return;
    latestData[channel] = frame.data;
    for (const controller of controllers) {
      if (controller.options && typeof controller.options.onData === 'function') {
        try { controller.options.onData(frame); } catch (_) {}
      }
      for (const mounted of controller.widgets) {
        if (!mounted.def || !mounted.def.needs.includes(channel)) continue;
        if (mounted.instance && typeof mounted.instance.update === 'function') {
          try {
            mounted.instance.update({ channel, data: frame.data, frame });
          } catch (err) {
            console.warn(`[Arya Dock] Widget "${mounted.widget.type}" update failed:`, err);
          }
        }
      }
    }
  }

  function latest(channel) {
    return Object.prototype.hasOwnProperty.call(latestData, channel) ? latestData[channel] : null;
  }

  AryaDock.runtime = {
    mountCanvas,
    handleData,
    requestView,
    clearView,
    resetSubscriptions,
    latest,
    resolveAppearance,
    computePlacement,
    cloneOptions
  };
})(window);
