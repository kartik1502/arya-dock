'use strict';

/**
 * Arya Dock — Scoped Appearance Validation (schema v3, Phase 1)
 *
 * Appearance is resolved from three scopes: global (config.appearance),
 * page (canvas page.appearance) and widget (widget.appearance). Scoped
 * values are sparse: only explicitly set keys are stored, and `null`
 * means "inherit from the parent scope".
 *
 * Cockpit remains the default theme; every default here resolves to the
 * existing panel look (style: 'default', no radius/gap override, etc.).
 */

const APPEARANCE_THEMES = Object.freeze(['cockpit', 'original']);
const APPEARANCE_STYLES = Object.freeze(['default', 'cards', 'flat', 'borderless', 'seamless', 'glass']);

const GLOBAL_APPEARANCE_DEFAULTS = Object.freeze({
  theme: 'cockpit',
  style: 'default',
  accent: '#38bdf8',
  radius: null,
  gap: null,
  padding: null,
  font: null,
  fontScale: 100,
  border: true,
  shadow: true
});

const BACKGROUND_DEFAULTS = Object.freeze({
  source: 'none',
  color: '#050811',
  from: '#0f172a',
  to: '#04060b',
  dim: 45,
  blur: 0
});

const BACKGROUND_SOURCES = Object.freeze(['none', 'color', 'gradient']);

const SCOPE_KEYS = Object.freeze({
  global: Object.freeze(['theme', 'style', 'accent', 'radius', 'gap', 'padding', 'font', 'fontScale', 'border', 'shadow']),
  page: Object.freeze(['style', 'accent', 'radius', 'gap', 'padding', 'font', 'fontScale', 'border', 'shadow']),
  widget: Object.freeze(['style', 'accent', 'radius', 'padding', 'border', 'shadow'])
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FONT_FAMILY_RE = /^[a-zA-Z0-9 ,\-_'"\u00C0-\u024F]{1,120}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_RE.test(value);
}

function validateAppearanceValue(key, value) {
  switch (key) {
    case 'theme':
      if (typeof value !== 'string' || !APPEARANCE_THEMES.includes(value)) {
        return { ok: false, error: `appearance.theme must be one of: ${APPEARANCE_THEMES.join(', ')}` };
      }
      return { ok: true, value };
    case 'style':
      if (typeof value !== 'string' || !APPEARANCE_STYLES.includes(value)) {
        return { ok: false, error: `appearance.style must be one of: ${APPEARANCE_STYLES.join(', ')}` };
      }
      return { ok: true, value };
    case 'accent':
      if (!validateHexColor(value)) {
        return { ok: false, error: 'appearance.accent must be a #rrggbb hex color' };
      }
      return { ok: true, value: value.toLowerCase() };
    case 'radius':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 48) {
        return { ok: false, error: 'appearance.radius must be a number between 0 and 48' };
      }
      return { ok: true, value: Math.round(value * 10) / 10 };
    case 'gap':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 40) {
        return { ok: false, error: 'appearance.gap must be a number between 0 and 40' };
      }
      return { ok: true, value: Math.round(value * 10) / 10 };
    case 'padding':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 48) {
        return { ok: false, error: 'appearance.padding must be a number between 0 and 48' };
      }
      return { ok: true, value: Math.round(value * 10) / 10 };
    case 'font': {
      if (typeof value !== 'string') {
        return { ok: false, error: 'appearance.font must be a font-family string' };
      }
      const trimmed = value.trim();
      if (!trimmed || !FONT_FAMILY_RE.test(trimmed)) {
        return { ok: false, error: 'appearance.font contains unsupported characters' };
      }
      return { ok: true, value: trimmed };
    }
    case 'fontScale':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 60 || value > 180) {
        return { ok: false, error: 'appearance.fontScale must be a number between 60 and 180' };
      }
      return { ok: true, value: Math.round(value) };
    case 'border':
    case 'shadow':
      if (typeof value !== 'boolean') {
        return { ok: false, error: `appearance.${key} must be a boolean` };
      }
      return { ok: true, value };
    default:
      return { ok: false, error: `Unknown appearance key: ${key}` };
  }
}

/**
 * Validate appearance for a scope.
 * - global returns a full object with defaults filled in.
 * - page/widget return a sparse object (or null when nothing is set).
 *
 * @param {any} raw
 * @param {{ scope?: 'global'|'page'|'widget', repair?: boolean }} [options]
 * @returns {{ valid: boolean, value: Object|null, error?: string, changed?: boolean }}
 */
function validateAppearance(raw, options = {}) {
  const scope = options.scope === 'page' || options.scope === 'widget' ? options.scope : 'global';
  const repair = options.repair === true;
  const allowedKeys = SCOPE_KEYS[scope];

  if (raw === undefined || raw === null) {
    return {
      valid: true,
      value: scope === 'global' ? { ...GLOBAL_APPEARANCE_DEFAULTS } : null
    };
  }

  if (!isPlainObject(raw)) {
    if (repair) {
      return {
        valid: true,
        value: scope === 'global' ? { ...GLOBAL_APPEARANCE_DEFAULTS } : null,
        changed: true
      };
    }
    return { valid: false, value: null, error: 'appearance must be an object' };
  }

  const out = {};
  let changed = false;

  if (scope === 'global') {
    for (const key of allowedKeys) {
      const fallback = GLOBAL_APPEARANCE_DEFAULTS[key];
      if (!Object.prototype.hasOwnProperty.call(raw, key) || raw[key] === null || raw[key] === undefined) {
        out[key] = fallback;
        continue;
      }
      const res = validateAppearanceValue(key, raw[key]);
      if (res.ok) {
        out[key] = res.value;
      } else if (repair) {
        out[key] = fallback;
        changed = true;
      } else {
        return { valid: false, value: null, error: res.error };
      }
    }
  } else {
    for (const key of allowedKeys) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      const value = raw[key];
      if (value === null || value === undefined || value === '') {
        continue; // null / absent means inherit
      }
      const res = validateAppearanceValue(key, value);
      if (res.ok) {
        out[key] = res.value;
      } else if (repair) {
        changed = true;
      } else {
        return { valid: false, value: null, error: res.error };
      }
    }
  }

  // Unknown keys are rejected in strict mode and stripped in repair mode.
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.includes(key)) {
      if (!repair) {
        return { valid: false, value: null, error: `Unknown appearance key for ${scope} scope: ${key}` };
      }
      changed = true;
    }
  }

  if (scope !== 'global' && Object.keys(out).length === 0) {
    return { valid: true, value: null, changed };
  }

  return { valid: true, value: out, changed };
}

/**
 * Validate a canvas page background descriptor.
 *
 * @param {any} raw
 * @param {{ repair?: boolean }} [options]
 */
function validateBackground(raw, options = {}) {
  const repair = options.repair === true;
  if (raw === undefined || raw === null) {
    return { valid: true, value: { ...BACKGROUND_DEFAULTS } };
  }
  if (!isPlainObject(raw)) {
    if (repair) return { valid: true, value: { ...BACKGROUND_DEFAULTS }, changed: true };
    return { valid: false, value: null, error: 'background must be an object' };
  }
  const out = { ...BACKGROUND_DEFAULTS };
  let changed = false;
  const allowedKeys = Object.keys(BACKGROUND_DEFAULTS);

  for (const key of Object.keys(raw)) {
    if (!allowedKeys.includes(key)) {
      if (!repair) return { valid: false, value: null, error: `Unknown background key: ${key}` };
      changed = true;
    }
  }

  if (raw.source !== undefined) {
    if (typeof raw.source === 'string' && BACKGROUND_SOURCES.includes(raw.source)) {
      out.source = raw.source;
    } else if (repair) {
      changed = true;
    } else {
      return { valid: false, value: null, error: `background.source must be one of: ${BACKGROUND_SOURCES.join(', ')}` };
    }
  }

  for (const key of ['color', 'from', 'to']) {
    if (raw[key] === undefined) continue;
    if (!validateHexColor(raw[key])) {
      if (repair) { changed = true; continue; }
      return { valid: false, value: null, error: `background.${key} must be a #rrggbb hex color` };
    }
    out[key] = raw[key].toLowerCase();
  }

  if (raw.dim !== undefined) {
    if (typeof raw.dim === 'number' && Number.isFinite(raw.dim) && raw.dim >= 0 && raw.dim <= 100) {
      out.dim = Math.round(raw.dim);
    } else if (repair) {
      changed = true;
    } else {
      return { valid: false, value: null, error: 'background.dim must be a number between 0 and 100' };
    }
  }

  if (raw.blur !== undefined) {
    if (typeof raw.blur === 'number' && Number.isFinite(raw.blur) && raw.blur >= 0 && raw.blur <= 30) {
      out.blur = Math.round(raw.blur);
    } else if (repair) {
      changed = true;
    } else {
      return { valid: false, value: null, error: 'background.blur must be a number between 0 and 30' };
    }
  }

  return { valid: true, value: out, changed };
}

module.exports = {
  APPEARANCE_THEMES,
  APPEARANCE_STYLES,
  GLOBAL_APPEARANCE_DEFAULTS,
  BACKGROUND_DEFAULTS,
  BACKGROUND_SOURCES,
  SCOPE_KEYS,
  validateAppearance,
  validateBackground
};
