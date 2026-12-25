// ==========================================================================
// ARYA DOCK — WIDGET API (schema v3, Phase 1)
// Classic script shared by the panel runtime and Studio preview.
// ==========================================================================
(function (global) {
  'use strict';

  const AryaDock = global.AryaDock = global.AryaDock || {};
  const registry = AryaDock.widgets = AryaDock.widgets || {};

  const definitions = new Map();

  /**
   * Register a widget implementation.
   *
   * Definition shape:
   *   {
   *     needs: ['metrics'],            // optional DataHub channels
   *     mount(el, ctx) { ... }         // returns { update(payload), destroy() } or undefined
   *   }
   *
   * ctx:
   *   options      resolved widget options (defaults + saved values)
   *   widget       full widget record (id, type, geometry, appearance)
   *   data(ch)     latest cached DataHub payload for channel (or null)
   *   pressButton(buttonId)  trigger a bound keypad action (server-validated)
   *   allButtons   keypad buttons available in this workspace
   *   keypadButtons buttons from the first keypad page
   *   pageId, workspaceId, pageName, mode ('panel' | 'preview')
   *   storage      { get(key, fallback), set(key, value) } scoped to this widget instance
   *   setInterval(fn, ms), clearInterval(id), onCleanup(fn)
   */
  function register(type, definition) {
    if (typeof type !== 'string' || !type) throw new Error('Widget type must be a non-empty string');
    if (!definition || typeof definition.mount !== 'function') {
      throw new Error(`Widget "${type}" must provide a mount(el, ctx) function`);
    }
    const needs = Array.isArray(definition.needs)
      ? definition.needs.filter(n => typeof n === 'string' && n.length > 0)
      : [];
    definitions.set(type, Object.freeze({
      type,
      needs: Object.freeze(needs),
      mount: definition.mount
    }));
  }

  function get(type) {
    return definitions.get(type) || null;
  }

  function has(type) {
    return definitions.has(type);
  }

  function list() {
    return Array.from(definitions.keys());
  }

  function needs(types) {
    const out = new Set();
    if (!Array.isArray(types)) return [];
    for (const type of types) {
      const def = definitions.get(type);
      if (!def) continue;
      for (const need of def.needs) out.add(need);
    }
    return Array.from(out);
  }

  registry.register = register;
  registry.get = get;
  registry.has = has;
  registry.list = list;
  registry.needs = needs;
})(window);
