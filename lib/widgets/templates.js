'use strict';

/**
 * Arya Dock — Built-in Canvas Page Templates (Phase 1)
 *
 * Templates are plain data. Each returns a fresh deep-cloned canvas page
 * (without a page id; Studio/server assign a unique page id on apply).
 */

function buildWidgets(defs) {
  const counters = {};
  return defs.map((def) => {
    const [type, x, y, w, h, options = {}, extra = {}] = def;
    const slug = type.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    counters[slug] = (counters[slug] || 0) + 1;
    const widget = {
      id: `w-${slug}-${counters[slug]}`,
      type,
      x,
      y,
      w,
      h,
      options
    };
    if (extra.appearance) widget.appearance = extra.appearance;
    if (extra.upright) widget.upright = extra.upright;
    if (extra.landscapeHidden) widget.landscapeHidden = true;
    return widget;
  });
}

const TEMPLATE_DEFINITIONS = [
  {
    id: 'home',
    name: 'Home',
    icon: '🏠',
    description: 'Clock, live host metrics and a shortcut grid powered by your existing keypad tiles.',
    page: {
      name: 'Home',
      background: { source: 'gradient', from: '#0b1220', to: '#04060b', dim: 35, blur: 0 },
      widgets: buildWidgets([
        ['clock', 0, 0, 6, 2, { showSeconds: true, showDate: true, showWeekday: true }],
        ['stat', 6, 0, 3, 2, { metric: 'cpu' }],
        ['stat', 9, 0, 3, 2, { metric: 'memory' }],
        ['shortcut-grid', 0, 2, 12, 4, { title: 'Quick launch', source: 'all-buttons', columns: 6 }]
      ])
    }
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    icon: '📊',
    description: 'Metrics row, focus progress, a note and a compact shortcut pad.',
    page: {
      name: 'Dashboard',
      widgets: buildWidgets([
        ['clock', 0, 0, 4, 2, { showSeconds: false, showDate: true }],
        ['stat', 4, 0, 4, 2, { metric: 'cpu' }],
        ['stat', 8, 0, 4, 2, { metric: 'memory' }],
        ['stat', 0, 2, 3, 2, { metric: 'uptime', showBar: false }],
        ['stat', 3, 2, 3, 2, { metric: 'load', showBar: false }],
        ['progress', 6, 2, 6, 2, { title: 'Focus goal', value: 60 }],
        ['note', 0, 4, 6, 2, { title: 'Scratchpad', text: 'Notes for this session…' }],
        ['shortcut-grid', 6, 4, 6, 2, { source: 'all-buttons', columns: 3 }]
      ])
    }
  },
  {
    id: 'clock',
    name: 'Clock',
    icon: '🕒',
    description: 'Large clock with seconds, a caption and a 25-minute focus timer.',
    page: {
      name: 'Clock',
      background: { source: 'gradient', from: '#101a33', to: '#04060b', dim: 40, blur: 0 },
      widgets: buildWidgets([
        ['clock', 0, 0, 12, 3, { showSeconds: true, showDate: true, showWeekday: true }],
        ['label', 0, 3, 8, 1, { text: 'Stay on schedule', subtitle: 'Local time', size: 'lg' }],
        ['countdown', 8, 3, 4, 3, { title: 'Focus timer', minutes: 25, showProgress: true }]
      ])
    }
  },
  {
    id: 'deck',
    name: 'Deck',
    icon: '🎛️',
    description: 'Shortcut-first page: your keypad tiles front and center with a compact header.',
    page: {
      name: 'Deck',
      widgets: buildWidgets([
        ['label', 0, 0, 8, 1, { text: 'Quick Deck', subtitle: 'Existing keypad buttons', size: 'lg' }],
        ['clock', 8, 0, 4, 1, { showDate: false, showSeconds: false }],
        ['shortcut-grid', 0, 1, 12, 5, { source: 'all-buttons', columns: 5, showLabels: true }]
      ])
    }
  },
  {
    id: 'focus',
    name: 'Focus',
    icon: '🎯',
    description: 'Pomodoro-style timer, session checklist and deep-work progress bar.',
    page: {
      name: 'Focus',
      background: { source: 'color', color: '#070d19', dim: 50, blur: 0 },
      widgets: buildWidgets([
        ['countdown', 0, 0, 6, 4, { title: 'Deep work', minutes: 25, showProgress: true }],
        ['checklist', 6, 0, 6, 4, {
          title: 'Session plan',
          items: ['Pick one outcome', 'Silence notifications', 'Review before finishing']
        }],
        ['progress', 0, 4, 12, 1, { title: 'Deep work goal', value: 75 }]
      ])
    }
  },
  {
    id: 'daily',
    name: 'Daily',
    icon: '☀️',
    description: 'Daily overview with clock, today list, top-three note, water counter and progress.',
    page: {
      name: 'Daily',
      widgets: buildWidgets([
        ['clock', 0, 0, 4, 2, { showSeconds: false, showDate: true, showWeekday: true }],
        ['label', 4, 0, 5, 2, { text: 'Today', subtitle: 'Plan · Focus · Finish', size: 'xl' }],
        ['checklist', 9, 0, 3, 4, {
          title: 'Today',
          items: ['Morning review', 'Deep work block', 'Inbox zero', 'Wrap up']
        }],
        ['countdown', 0, 2, 4, 2, { title: 'Break', minutes: 10, showProgress: true }],
        ['note', 4, 2, 5, 2, { title: 'Top 3', text: '1.\n2.\n3.' }],
        ['counter', 0, 4, 5, 2, { title: 'Water', start: 0, step: 1, max: 8, unit: 'glasses' }],
        ['progress', 5, 4, 4, 2, { title: 'Day progress', value: 40 }]
      ])
    }
  },
  {
    id: 'system',
    name: 'System',
    icon: '📊',
    description: 'Live CPU and memory charts, disk meters and top processes.',
    page: {
      name: 'System',
      widgets: buildWidgets([
        ['chart', 0, 0, 6, 3, { metric: 'cpu', label: 'CPU %', showGrid: true }],
        ['chart', 6, 0, 6, 3, { metric: 'memory', label: 'Memory %', showGrid: true }],
        ['meters', 0, 3, 6, 3, { title: 'Memory & disks', maxDisks: 4 }],
        ['topprocs', 6, 3, 6, 3, { title: 'Top processes', sort: 'cpu', limit: 6 }]
      ])
    }
  },
  {
    id: 'procs',
    name: 'Processes',
    icon: '⚙️',
    description: 'Host telemetry header and running processes table.',
    page: {
      name: 'Processes',
      widgets: buildWidgets([
        ['stat', 0, 0, 3, 2, { metric: 'cpu' }],
        ['stat', 3, 0, 3, 2, { metric: 'memory' }],
        ['stat', 6, 0, 3, 2, { metric: 'load', showBar: false }],
        ['stat', 9, 0, 3, 2, { metric: 'uptime', showBar: false }],
        ['processes', 0, 2, 12, 4, { title: 'Running processes', sort: 'cpu', allowKill: true, limit: 12 }]
      ])
    }
  },
  {
    id: 'music',
    name: 'Music',
    icon: '🎵',
    description: 'Now playing card with clock, CPU gauge and quick shortcuts.',
    page: {
      name: 'Music',
      widgets: buildWidgets([
        ['media', 0, 0, 8, 4, { title: 'Now playing', showControls: true, showSource: true }],
        ['clock', 8, 0, 4, 2, { showSeconds: false, showDate: true }],
        ['gauge', 8, 2, 4, 2, { metric: 'cpu', label: 'CPU' }],
        ['shortcut-grid', 0, 4, 12, 2, { source: 'all-buttons', columns: 6 }]
      ])
    }
  }
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Returns fresh template objects with a complete canvas page payload
 * (kind, enabled, home and default background included).
 */
function getTemplates() {
  return TEMPLATE_DEFINITIONS.map((tpl) => {
    const page = clone(tpl.page);
    return {
      id: tpl.id,
      name: tpl.name,
      icon: tpl.icon,
      description: tpl.description,
      page: {
        name: page.name || tpl.name,
        kind: 'canvas',
        enabled: true,
        home: false,
        background: page.background || { source: 'none', color: '#050811', from: '#0f172a', to: '#04060b', dim: 45, blur: 0 },
        appearance: page.appearance || null,
        widgets: page.widgets || []
      }
    };
  });
}

function getTemplate(id) {
  if (typeof id !== 'string') return null;
  return getTemplates().find(t => t.id === id) || null;
}

module.exports = {
  TEMPLATE_DEFINITIONS,
  getTemplates,
  getTemplate
};
