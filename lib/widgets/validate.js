'use strict';

/**
 * Arya Dock — Canvas Page & Widget Validation (schema v3, Phase 1)
 *
 * Pure validation helpers shared by config validation, WebSocket mutations
 * and Studio saves. All helpers support two modes:
 * - strict (repair: false): reject the first invalid field with a clear error
 * - repair (repair: true): coerce/clamp/relocate invalid data to safe defaults
 */

const {
  getWidgetMeta,
  isKnownWidgetType,
  getDefaultOptions
} = require('./catalog');
const { validateAppearance, validateBackground } = require('./appearance');

const GRID_COLS = 12;
const GRID_ROWS_DEFAULT = 6;
const GRID_ROWS_MAX = 18;
const UPRIGHT_COLS = 6;
const MAX_WIDGETS_PER_CANVAS_PAGE = 64;

const PAGE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const WIDGET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const IMAGE_URL_RE = /^(https?:\/\/|\/|data:image\/(?:png|jpeg|jpg|gif|webp);base64,)/i;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rectsOverlap(a, b) {
  if (!a || !b) return false;
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function findOverlap(rects, candidate, ignoreIndex = -1) {
  for (let i = 0; i < rects.length; i++) {
    if (i === ignoreIndex) continue;
    if (rectsOverlap(rects[i], candidate)) return i;
  }
  return -1;
}

/**
 * Find the first free rectangle on a grid, optionally scanning from a
 * preferred top-left cell so duplicates land near their source.
 *
 * @param {Array<{x:number,y:number,w:number,h:number}>} occupied
 * @param {number} w
 * @param {number} h
 * @param {{ cols?: number, rows?: number, preferX?: number, preferY?: number }} [options]
 * @returns {{ x: number, y: number } | null}
 */
function findFreeSpot(occupied, w, h, options = {}) {
  const cols = options.cols || GRID_COLS;
  const rows = options.rows || GRID_ROWS_MAX;
  if (w > cols || h > rows) return null;
  const rects = Array.isArray(occupied) ? occupied : [];
  const preferX = typeof options.preferX === 'number' ? options.preferX : 0;
  const preferY = typeof options.preferY === 'number' ? options.preferY : 0;

  const startY = clamp(Math.floor(preferY), 0, rows - h);
  const startX = clamp(Math.floor(preferX), 0, cols - w);

  // Pass 1: scan from the preferred cell; Pass 2: scan from the top-left.
  const passes = [
    { y0: startY, y1: rows - h, x0: startX, wrapRow: true },
    { y0: 0, y1: rows - h, x0: 0, wrapRow: false }
  ];

  for (const pass of passes) {
    for (let y = pass.y0; y <= pass.y1; y++) {
      const xStart = pass.x0;
      for (let x = xStart; x <= cols - w; x++) {
        const candidate = { x, y, w, h };
        if (findOverlap(rects, candidate) === -1) {
          return { x, y };
        }
      }
      // After the first row, wrap to the full width for the preferred pass.
      if (pass.wrapRow) pass.x0 = 0;
    }
  }
  return null;
}

function trimDashes(str) {
  let start = 0;
  let end = str.length;
  while (start < end && str[start] === '-') start++;
  while (end > start && str[end - 1] === '-') end--;
  return str.slice(start, end);
}

function generateWidgetId(type, existingIds = []) {
  const taken = existingIds instanceof Set ? existingIds : new Set(existingIds || []);
  const slug = trimDashes(String(type || 'widget').toLowerCase().replace(/[^a-z0-9]+/g, '-')) || 'widget';
  let n = 1;
  let candidate = `w-${slug}-${n}`;
  while (taken.has(candidate)) {
    n++;
    candidate = `w-${slug}-${n}`;
  }
  return candidate;
}

function generatePageId(name, existingIds = []) {
  const taken = existingIds instanceof Set ? existingIds : new Set(existingIds || []);
  let slug = trimDashes(
    String(name || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
  ).slice(0, 32);
  if (!slug) slug = 'page';
  let candidate = slug;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${slug}-${n}`;
    n++;
  }
  return candidate;
}

function validateOptionValue(spec, value, repair) {
  const type = spec.type;
  switch (type) {
    case 'text': {
      const maxLength = spec.maxLength || 120;
      if (typeof value !== 'string') {
        if (repair) return { ok: true, value: String(value ?? '').slice(0, maxLength), changed: true };
        return { ok: false, error: `option "${spec.key}" must be a string` };
      }
      if (value.length > maxLength) {
        if (repair) return { ok: true, value: value.slice(0, maxLength), changed: true };
        return { ok: false, error: `option "${spec.key}" exceeds ${maxLength} characters` };
      }
      return { ok: true, value };
    }
    case 'textarea': {
      const maxLength = spec.maxLength || 2000;
      if (typeof value !== 'string') {
        if (repair) return { ok: true, value: String(value ?? '').slice(0, maxLength), changed: true };
        return { ok: false, error: `option "${spec.key}" must be a string` };
      }
      if (value.length > maxLength) {
        if (repair) return { ok: true, value: value.slice(0, maxLength), changed: true };
        return { ok: false, error: `option "${spec.key}" exceeds ${maxLength} characters` };
      }
      return { ok: true, value };
    }
    case 'list': {
      const maxItems = spec.maxItems || 20;
      const maxItemLength = spec.maxItemLength || 80;
      if (!Array.isArray(value)) {
        if (repair) return { ok: true, value: Array.isArray(spec.default) ? spec.default.slice() : [], changed: true };
        return { ok: false, error: `option "${spec.key}" must be an array of strings` };
      }
      if (!repair && value.length > maxItems) {
        return { ok: false, error: `option "${spec.key}" allows at most ${maxItems} items` };
      }
      const items = [];
      let changed = false;
      for (const item of value.slice(0, maxItems)) {
        if (typeof item !== 'string') {
          if (!repair) return { ok: false, error: `option "${spec.key}" items must be strings` };
          changed = true;
          continue;
        }
        const trimmed = item.trim();
        if (!trimmed) { changed = true; continue; }
        if (trimmed.length > maxItemLength) {
          if (!repair) return { ok: false, error: `option "${spec.key}" items cannot exceed ${maxItemLength} characters` };
          items.push(trimmed.slice(0, maxItemLength));
          changed = true;
          continue;
        }
        if (trimmed !== item) changed = true;
        items.push(trimmed);
      }
      return { ok: true, value: items, changed };
    }
    case 'number': {
      const min = typeof spec.min === 'number' ? spec.min : -Infinity;
      const max = typeof spec.max === 'number' ? spec.max : Infinity;
      if (typeof value !== 'number' || !Number.isFinite(value) || (spec.integer && !Number.isInteger(value))) {
        if (repair) return { ok: true, value: spec.default, changed: true };
        return { ok: false, error: `option "${spec.key}" must be ${spec.integer ? 'an integer' : 'a number'}` };
      }
      if (value < min || value > max) {
        if (repair) return { ok: true, value: clamp(value, min, max), changed: true };
        return { ok: false, error: `option "${spec.key}" must be between ${min} and ${max}` };
      }
      return { ok: true, value };
    }
    case 'select': {
      const allowed = (spec.choices || []).map(choice => choice[0]);
      if (!allowed.includes(value)) {
        if (repair) return { ok: true, value: spec.default, changed: true };
        return { ok: false, error: `option "${spec.key}" must be one of: ${allowed.join(', ')}` };
      }
      return { ok: true, value };
    }
    case 'toggle': {
      if (typeof value !== 'boolean') {
        if (repair) return { ok: true, value: Boolean(value), changed: true };
        return { ok: false, error: `option "${spec.key}" must be a boolean` };
      }
      return { ok: true, value };
    }
    case 'color': {
      if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
        if (repair) return { ok: true, value: spec.default, changed: true };
        return { ok: false, error: `option "${spec.key}" must be a #rrggbb hex color` };
      }
      return { ok: true, value: value.toLowerCase() };
    }
    case 'buttonRef': {
      if (typeof value !== 'string') {
        if (repair) return { ok: true, value: '', changed: true };
        return { ok: false, error: `option "${spec.key}" must be a string` };
      }
      if (value.length > 64) {
        if (repair) return { ok: true, value: value.slice(0, 64), changed: true };
        return { ok: false, error: `option "${spec.key}" exceeds 64 characters` };
      }
      return { ok: true, value };
    }
    case 'imageUrl': {
      const maxLength = spec.maxLength || 600000;
      if (typeof value !== 'string') {
        if (repair) return { ok: true, value: '', changed: true };
        return { ok: false, error: `option "${spec.key}" must be a string` };
      }
      const trimmed = value.trim();
      if (trimmed.length > maxLength) {
        if (repair) return { ok: true, value: '', changed: true };
        return { ok: false, error: `option "${spec.key}" exceeds ${maxLength} characters` };
      }
      if (trimmed && !IMAGE_URL_RE.test(trimmed)) {
        if (repair) return { ok: true, value: '', changed: true };
        return { ok: false, error: `option "${spec.key}" must be an http(s), same-origin, or data:image URL` };
      }
      return { ok: true, value: trimmed };
    }
    default:
      return { ok: false, error: `Unsupported option type "${type}"` };
  }
}

/**
 * Validate a widget placement against grid bounds and minimum size.
 */
function validatePlacement(raw, meta, options = {}) {
  const repair = options.repair === true;
  const cols = options.cols || GRID_COLS;
  const rows = options.rows || GRID_ROWS_MAX;
  const size = meta.size;
  const maxW = Math.min(size.maxW || cols, cols);
  const maxH = Math.min(size.maxH || rows, rows);
  const label = options.label || 'widget';

  if (!isPlainObject(raw)) {
    if (repair) {
      return { valid: true, placement: { x: 0, y: 0, w: Math.min(size.w, maxW), h: Math.min(size.h, maxH) }, changed: true };
    }
    return { valid: false, error: `${label} placement must be an object` };
  }

  let changed = false;
  const coords = {};
  for (const key of ['x', 'y', 'w', 'h']) {
    let value = raw[key];
    if (value === undefined) {
      if (!repair) return { valid: false, error: `${label} must include integer ${key}` };
      value = key === 'w' ? size.w : (key === 'h' ? size.h : 0);
      changed = true;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      if (!repair) return { valid: false, error: `${label}.${key} must be an integer` };
      value = Math.round(Number(value));
      if (!Number.isFinite(value)) value = key === 'w' ? size.w : (key === 'h' ? size.h : 0);
      changed = true;
    }
    coords[key] = value;
  }

  let { x, y, w, h } = coords;

  if (w < size.minW || h < size.minH) {
    if (!repair) {
      return { valid: false, error: `${label} size ${w}x${h} is smaller than minimum ${size.minW}x${size.minH}` };
    }
    w = clamp(w, size.minW, maxW);
    h = clamp(h, size.minH, maxH);
    changed = true;
  }
  if (w > maxW || h > maxH) {
    if (!repair) {
      return { valid: false, error: `${label} size ${w}x${h} exceeds maximum ${maxW}x${maxH}` };
    }
    w = clamp(w, size.minW, maxW);
    h = clamp(h, size.minH, maxH);
    changed = true;
  }
  if (x < 0 || y < 0 || x + w > cols || y + h > rows) {
    if (!repair) {
      return { valid: false, error: `${label} is out of bounds (grid ${cols}x${rows})` };
    }
    x = clamp(x, 0, cols - w);
    y = clamp(y, 0, rows - h);
    changed = true;
  }

  return { valid: true, placement: { x, y, w, h }, changed };
}

/**
 * Validate a single widget.
 *
 * @param {any} raw
 * @param {Object} [options]
 * @param {boolean} [options.repair=false]
 * @param {number} [options.defaultIndex=0]
 * @param {Set<string>|string[]} [options.existingIds]
 * @param {string} [options.lockId] - Force this ID (UPDATE_WIDGET); ignore raw.id
 * @param {boolean} [options.allowDropped=true]
 * @returns {{ valid: boolean, widget: Object|null, dropped?: boolean, changed?: boolean, error?: string }}
 */
function validateWidget(raw, options = {}) {
  const repair = options.repair === true;
  const defaultIndex = typeof options.defaultIndex === 'number' ? options.defaultIndex : 0;
  const existingIds = options.existingIds instanceof Set
    ? options.existingIds
    : new Set(Array.isArray(options.existingIds) ? options.existingIds : []);

  if (!isPlainObject(raw)) {
    if (repair) return { valid: true, widget: null, dropped: true, changed: true, error: 'Widget must be an object' };
    return { valid: false, widget: null, error: 'Widget must be a non-null object' };
  }

  const type = raw.type;
  if (!isKnownWidgetType(type)) {
    if (repair) {
      return { valid: true, widget: null, dropped: true, changed: true, error: `Unknown widget type "${String(type)}"` };
    }
    return { valid: false, widget: null, error: `Unknown widget type "${String(type)}"` };
  }
  const meta = getWidgetMeta(type);
  let changed = false;
  let dropped = false;

  // ID
  let id;
  if (typeof options.lockId === 'string' && options.lockId) {
    if (raw.id !== undefined && raw.id !== options.lockId) {
      if (!repair) return { valid: false, widget: null, error: 'Widget id is immutable' };
      changed = true;
    }
    id = options.lockId;
  } else if (typeof raw.id === 'string' && WIDGET_ID_RE.test(raw.id)) {
    id = raw.id;
  } else if (raw.id === undefined || raw.id === null || raw.id === '') {
    if (!repair) return { valid: false, widget: null, error: 'Widget id is required' };
    const generated = generateWidgetId(type, existingIds);
    if (!WIDGET_ID_RE.test(generated)) {
      id = `w-${defaultIndex + 1}`;
    } else {
      id = generated;
    }
    changed = true;
  } else {
    if (!repair) return { valid: false, widget: null, error: 'Widget id must match /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/' };
    id = generateWidgetId(type, existingIds);
    changed = true;
  }

  // Placement
  const placementRes = validatePlacement(raw, meta, {
    repair,
    label: `Widget "${id}" (${type})`
  });
  if (!placementRes.valid) return { valid: false, widget: null, error: placementRes.error };
  if (placementRes.changed) changed = true;
  const { x, y, w, h } = placementRes.placement;

  // Options
  const optionsOut = {};
  const rawOptions = raw.options === undefined || raw.options === null ? {} : raw.options;
  if (!isPlainObject(rawOptions)) {
    if (!repair) return { valid: false, widget: null, error: `Widget "${id}" options must be an object` };
    changed = true;
  }
  const knownKeys = new Set(meta.options.map(opt => opt.key));
  const providedOptions = isPlainObject(rawOptions) ? rawOptions : {};
  for (const key of Object.keys(providedOptions)) {
    if (!knownKeys.has(key)) {
      if (!repair) return { valid: false, widget: null, error: `Unknown option "${key}" for widget type "${type}"` };
      changed = true;
    }
  }
  for (const spec of meta.options) {
    const defaultVal = Array.isArray(spec.default) ? spec.default.slice() : spec.default;
    if (!Object.prototype.hasOwnProperty.call(providedOptions, spec.key) || providedOptions[spec.key] === undefined) {
      optionsOut[spec.key] = defaultVal;
      continue;
    }
    const valueRes = validateOptionValue(spec, providedOptions[spec.key], repair);
    if (!valueRes.ok) return { valid: false, widget: null, error: `Widget "${id}": ${valueRes.error}` };
    if (valueRes.changed) changed = true;
    optionsOut[spec.key] = valueRes.value;
  }

  // Appearance (widget scope, sparse or null)
  const appearanceRes = validateAppearance(raw.appearance, { scope: 'widget', repair });
  if (!appearanceRes.valid) {
    return { valid: false, widget: null, error: `Widget "${id}": ${appearanceRes.error}` };
  }
  if (appearanceRes.changed) changed = true;

  // Upright placement (optional; 6-column portrait grid)
  let upright = null;
  if (raw.upright !== undefined && raw.upright !== null) {
    const uprightRes = validatePlacement(raw.upright, meta, {
      repair,
      cols: UPRIGHT_COLS,
      rows: GRID_ROWS_MAX,
      label: `Widget "${id}" upright placement`
    });
    if (!uprightRes.valid) return { valid: false, widget: null, error: uprightRes.error };
    if (uprightRes.changed) changed = true;
    upright = uprightRes.placement;
  }

  // landscapeHidden
  let landscapeHidden = false;
  if (raw.landscapeHidden !== undefined) {
    if (typeof raw.landscapeHidden !== 'boolean') {
      if (!repair) return { valid: false, widget: null, error: `Widget "${id}" landscapeHidden must be a boolean` };
      landscapeHidden = Boolean(raw.landscapeHidden);
      changed = true;
    } else {
      landscapeHidden = raw.landscapeHidden;
    }
  }

  const widget = {
    id,
    type,
    x,
    y,
    w,
    h,
    options: optionsOut,
    appearance: appearanceRes.value,
    landscapeHidden
  };
  if (upright) widget.upright = upright;

  return { valid: true, widget, changed, dropped };
}

/**
 * Validate a canvas page (excluding pageNumber which is owned by the workspace).
 *
 * @param {any} raw
 * @param {Object} [options]
 * @param {boolean} [options.repair=false]
 * @param {number} [options.pageIndex=0]
 * @param {number} [options.pageNumber]
 * @param {string} [options.defaultId]
 * @param {Set<string>} [options.seenIds]
 * @returns {{ valid: boolean, page: Object|null, changed?: boolean, warnings?: string[], error?: string }}
 */
function validateCanvasPage(raw, options = {}) {
  const repair = options.repair === true;
  const pageIndex = typeof options.pageIndex === 'number' ? options.pageIndex : 0;
  const warnings = [];
  let changed = false;

  if (!isPlainObject(raw)) {
    if (repair) {
      return {
        valid: true,
        page: {
          id: options.defaultId || `page-${pageIndex + 1}`,
          pageNumber: (options.pageNumber ?? pageIndex + 1),
          name: `Page ${pageIndex + 1}`,
          kind: 'canvas',
          enabled: true,
          home: false,
          appearance: null,
          background: validateBackground(null, { repair: true }).value,
          widgets: []
        },
        changed: true,
        warnings
      };
    }
    return { valid: false, page: null, error: 'Canvas page must be a non-null object' };
  }

  // ID
  let id = '';
  if (typeof raw.id === 'string' && PAGE_ID_RE.test(raw.id)) {
    id = raw.id;
  } else if (raw.id === undefined || raw.id === null) {
    if (!repair) return { valid: false, page: null, error: 'Canvas page id is required' };
    id = options.defaultId || `page-${pageIndex + 1}`;
    changed = true;
  } else {
    if (!repair) return { valid: false, page: null, error: 'Canvas page id must match /^[a-z0-9][a-z0-9_-]{0,39}$/' };
    id = options.defaultId || `page-${pageIndex + 1}`;
    changed = true;
  }
  const seenIds = options.seenIds instanceof Set ? options.seenIds : new Set();
  if (seenIds.has(id)) {
    if (!repair) return { valid: false, page: null, error: `Duplicate page id "${id}"` };
    let n = 2;
    let candidate = `${id.slice(0, 34)}-${n}`;
    while (seenIds.has(candidate)) { n++; candidate = `${id.slice(0, 34)}-${n}`; }
    id = candidate;
    changed = true;
  }

  // Name
  let name;
  if (typeof raw.name === 'string' && raw.name.trim()) {
    const trimmed = raw.name.trim();
    if (trimmed.length > 64) {
      if (!repair) return { valid: false, page: null, error: 'Canvas page name must be 64 characters or fewer' };
      changed = true;
    }
    name = trimmed.slice(0, 64);
  } else if (repair) {
    name = `Page ${pageIndex + 1}`;
    changed = true;
  } else {
    return { valid: false, page: null, error: 'Canvas page name must be a non-empty string' };
  }

  // enabled / home
  let enabled = true;
  if (raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') {
      if (!repair) return { valid: false, page: null, error: 'Canvas page enabled must be a boolean' };
      enabled = Boolean(raw.enabled);
      changed = true;
    } else {
      enabled = raw.enabled;
    }
  }
  let home = false;
  if (raw.home !== undefined) {
    if (typeof raw.home !== 'boolean') {
      if (!repair) return { valid: false, page: null, error: 'Canvas page home must be a boolean' };
      home = Boolean(raw.home);
      changed = true;
    } else {
      home = raw.home;
    }
  }

  // Appearance (page scope)
  const appearanceRes = validateAppearance(raw.appearance, { scope: 'page', repair });
  if (!appearanceRes.valid) return { valid: false, page: null, error: appearanceRes.error };
  if (appearanceRes.changed) changed = true;

  // Background
  const backgroundRes = validateBackground(raw.background, { repair });
  if (!backgroundRes.valid) return { valid: false, page: null, error: backgroundRes.error };
  if (backgroundRes.changed) changed = true;

  // Widgets
  let rawWidgets = raw.widgets;
  if (rawWidgets === undefined && repair) {
    rawWidgets = [];
    changed = true;
  }
  if (!Array.isArray(rawWidgets)) {
    if (!repair) return { valid: false, page: null, error: 'Canvas page widgets must be an array' };
    rawWidgets = [];
    changed = true;
  }
  if (rawWidgets.length > MAX_WIDGETS_PER_CANVAS_PAGE) {
    if (!repair) {
      return { valid: false, page: null, error: `Canvas page exceeds maximum ${MAX_WIDGETS_PER_CANVAS_PAGE} widgets` };
    }
    warnings.push(`Canvas page "${id}" has ${rawWidgets.length} widgets, capped to ${MAX_WIDGETS_PER_CANVAS_PAGE}`);
    rawWidgets = rawWidgets.slice(0, MAX_WIDGETS_PER_CANVAS_PAGE);
    changed = true;
  }

  const seenWidgetIds = new Set();
  const kept = [];
  for (let i = 0; i < rawWidgets.length; i++) {
    const rawWidget = rawWidgets[i];
    const res = validateWidget(rawWidget, {
      repair,
      defaultIndex: i,
      existingIds: seenWidgetIds
    });
    if (!res.valid) return { valid: false, page: null, error: res.error };
    if (res.changed) changed = true;
    if (!res.widget) {
      if (res.dropped) {
        warnings.push(`Dropped widget at index ${i} on page "${id}": ${res.error || 'invalid'}`);
      }
      continue;
    }
    let widget = res.widget;
    if (seenWidgetIds.has(widget.id)) {
      if (!repair) return { valid: false, page: null, error: `Duplicate widget id "${widget.id}"` };
      widget.id = generateWidgetId(widget.type, seenWidgetIds);
      changed = true;
    }
    seenWidgetIds.add(widget.id);
    kept.push(widget);
  }

  // Landscape overlap resolution
  const landscapeWidgets = kept;
  for (let i = 0; i < landscapeWidgets.length; i++) {
    const widget = landscapeWidgets[i];
    const prior = landscapeWidgets.slice(0, i).map(w => ({ x: w.x, y: w.y, w: w.w, h: w.h }));
    const overlapIdx = findOverlap(prior, widget);
    if (overlapIdx === -1) continue;
    if (!repair) {
      return {
        valid: false,
        page: null,
        error: `Widgets "${landscapeWidgets[overlapIdx].id}" and "${widget.id}" overlap on page "${id}"`
      };
    }
    const spot = findFreeSpot(prior, widget.w, widget.h, { cols: GRID_COLS, rows: GRID_ROWS_MAX });
    if (spot) {
      warnings.push(`Widget "${widget.id}" overlapped "${landscapeWidgets[overlapIdx].id}" on page "${id}" and was moved to (${spot.x}, ${spot.y})`);
      widget.x = spot.x;
      widget.y = spot.y;
      changed = true;
    } else {
      warnings.push(`Widget "${widget.id}" overlapped "${landscapeWidgets[overlapIdx].id}" on page "${id}" and was dropped (no free space)`);
      landscapeWidgets.splice(i, 1);
      i--;
      changed = true;
    }
  }

  // Upright overlap resolution (6-column portrait placements)
  const uprightRectById = new Map();
  for (let i = 0; i < landscapeWidgets.length; i++) {
    const widget = landscapeWidgets[i];
    if (!widget.upright) continue;
    const prior = Array.from(uprightRectById.values());
    const overlapIdx = findOverlap(prior, widget.upright);
    if (overlapIdx === -1) {
      uprightRectById.set(widget.id, widget.upright);
      continue;
    }
    if (!repair) {
      return {
        valid: false,
        page: null,
        error: `Widget "${widget.id}" upright placement overlaps another widget on page "${id}"`
      };
    }
    const spot = findFreeSpot(prior, widget.upright.w, widget.upright.h, { cols: UPRIGHT_COLS, rows: GRID_ROWS_MAX });
    if (spot) {
      widget.upright = { ...widget.upright, x: spot.x, y: spot.y };
      uprightRectById.set(widget.id, widget.upright);
      warnings.push(`Widget "${widget.id}" upright placement was moved to (${spot.x}, ${spot.y}) on page "${id}"`);
      changed = true;
    } else {
      delete widget.upright;
      warnings.push(`Widget "${widget.id}" upright placement was removed (no free space) on page "${id}"`);
      changed = true;
    }
  }

  let pageNumber = options.pageNumber;
  if (typeof pageNumber !== 'number') {
    pageNumber = (typeof raw.pageNumber === 'number' && Number.isFinite(raw.pageNumber))
      ? raw.pageNumber
      : pageIndex + 1;
  }

  return {
    valid: true,
    page: {
      id,
      pageNumber,
      name,
      kind: 'canvas',
      enabled,
      home,
      appearance: appearanceRes.value,
      background: backgroundRes.value,
      widgets: landscapeWidgets
    },
    changed,
    warnings
  };
}

module.exports = {
  GRID_COLS,
  GRID_ROWS_DEFAULT,
  GRID_ROWS_MAX,
  UPRIGHT_COLS,
  MAX_WIDGETS_PER_CANVAS_PAGE,
  PAGE_ID_RE,
  WIDGET_ID_RE,
  rectsOverlap,
  findOverlap,
  findFreeSpot,
  generateWidgetId,
  generatePageId,
  validateOptionValue,
  validatePlacement,
  validateWidget,
  validateCanvasPage
};
