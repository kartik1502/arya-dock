'use strict';

/**
 * Arya Dock — Built-in Widget Catalog (schema v3, Phase 1)
 *
 * Single source of truth for widget metadata used by:
 * - server-side validation (lib/widgets/validate.js, lib/config.js)
 * - REST catalog endpoint (GET /api/widgets/catalog)
 * - Studio palette and option inspector (public/studio.js)
 * - panel runtime parity checks (public/widgets/*.js mirror this metadata)
 *
 * Every option declares a `key`, `label`, `type`, `default` and optional
 * constraints. `type` must be one of the validator-supported kinds in
 * lib/widgets/validate.js (text, textarea, list, number, select, toggle,
 * color, buttonRef, imageUrl).
 */

const OPTION_TYPES = Object.freeze([
  'text',
  'textarea',
  'list',
  'number',
  'select',
  'toggle',
  'color',
  'buttonRef',
  'imageUrl'
]);

const WIDGET_CATALOG = Object.freeze({
  clock: {
    name: 'Clock',
    category: 'Time',
    icon: '🕒',
    description: 'Live local time with optional seconds, date and weekday.',
    size: { w: 6, h: 2, minW: 3, minH: 1, maxW: 12, maxH: 6 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'showSeconds', label: 'Show seconds', type: 'toggle', default: false },
      { key: 'showDate', label: 'Show date', type: 'toggle', default: true },
      { key: 'showWeekday', label: 'Show weekday', type: 'toggle', default: false },
      { key: 'use24Hour', label: '24-hour clock', type: 'toggle', default: true }
    ]
  },

  label: {
    name: 'Title / Label',
    category: 'Content',
    icon: '🏷️',
    description: 'Heading text with an optional subtitle.',
    size: { w: 6, h: 1, minW: 2, minH: 1, maxW: 12, maxH: 4 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'text', label: 'Text', type: 'text', default: 'Section title', maxLength: 80 },
      { key: 'subtitle', label: 'Subtitle', type: 'text', default: '', maxLength: 120 },
      { key: 'align', label: 'Alignment', type: 'select', default: 'left', choices: [['left', 'Left'], ['center', 'Center'], ['right', 'Right']] },
      { key: 'size', label: 'Size', type: 'select', default: 'md', choices: [['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['xl', 'Extra large']] }
    ]
  },

  note: {
    name: 'Note',
    category: 'Content',
    icon: '📝',
    description: 'Static note or scratchpad text for the page.',
    size: { w: 4, h: 3, minW: 2, minH: 1, maxW: 12, maxH: 12 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Note', maxLength: 48 },
      { key: 'text', label: 'Text', type: 'textarea', default: '', maxLength: 2000 },
      { key: 'align', label: 'Alignment', type: 'select', default: 'left', choices: [['left', 'Left'], ['center', 'Center'], ['right', 'Right']] }
    ]
  },

  checklist: {
    name: 'Checklist',
    category: 'Productivity',
    icon: '✅',
    description: 'Daily or routine checklist. Check state stays on this device.',
    size: { w: 4, h: 4, minW: 2, minH: 2, maxW: 12, maxH: 12 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Checklist', maxLength: 48 },
      { key: 'items', label: 'Items (one per line)', type: 'list', default: ['First item', 'Second item', 'Third item'], maxItems: 20, maxItemLength: 80 },
      { key: 'showProgress', label: 'Show progress', type: 'toggle', default: true }
    ]
  },

  counter: {
    name: 'Counter',
    category: 'Productivity',
    icon: '🔢',
    description: 'Tap counter with configurable step and bounds.',
    size: { w: 3, h: 2, minW: 2, minH: 1, maxW: 8, maxH: 6 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Counter', maxLength: 32 },
      { key: 'start', label: 'Start value', type: 'number', default: 0, integer: true, min: -1000000, max: 1000000 },
      { key: 'step', label: 'Step', type: 'number', default: 1, integer: true, min: 1, max: 1000 },
      { key: 'min', label: 'Minimum', type: 'number', default: 0, integer: true, min: -1000000, max: 1000000 },
      { key: 'max', label: 'Maximum', type: 'number', default: 9999, integer: true, min: -1000000, max: 1000000 },
      { key: 'unit', label: 'Unit', type: 'text', default: '', maxLength: 12 }
    ]
  },

  countdown: {
    name: 'Countdown / Timer',
    category: 'Time',
    icon: '⏳',
    description: 'Simple countdown timer with start, pause and reset.',
    size: { w: 4, h: 3, minW: 2, minH: 2, maxW: 10, maxH: 8 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Timer', maxLength: 32 },
      { key: 'minutes', label: 'Duration (minutes)', type: 'number', default: 5, integer: true, min: 1, max: 240 },
      { key: 'autoStart', label: 'Start when opened', type: 'toggle', default: false },
      { key: 'showProgress', label: 'Show progress bar', type: 'toggle', default: true }
    ]
  },

  stat: {
    name: 'Metric tile',
    category: 'Computer',
    icon: '📊',
    description: 'Host CPU, memory, disk, network, load or uptime at a glance.',
    size: { w: 3, h: 2, minW: 2, minH: 1, maxW: 8, maxH: 6 },
    needs: ['metrics'],
    capabilities: ['metrics.cpu'],
    options: [
      {
        key: 'metric',
        label: 'Metric',
        type: 'select',
        default: 'cpu',
        choices: [
          ['cpu', 'CPU usage'],
          ['memory', 'Memory usage'],
          ['disk', 'Primary disk'],
          ['net', 'Network I/O'],
          ['load', 'Load average'],
          ['uptime', 'Uptime'],
          ['host', 'Host name'],
          ['cores', 'CPU cores']
        ]
      },
      { key: 'label', label: 'Label override', type: 'text', default: '', maxLength: 24 },
      { key: 'showBar', label: 'Show usage bar', type: 'toggle', default: true }
    ]
  },

  gauge: {
    name: 'Gauge',
    category: 'Computer',
    icon: '⏲️',
    description: 'Radial arc gauge for CPU, memory or primary disk usage.',
    size: { w: 3, h: 2, minW: 2, minH: 2, maxW: 8, maxH: 6 },
    needs: ['metrics'],
    capabilities: ['metrics.cpu'],
    options: [
      {
        key: 'metric',
        label: 'Metric',
        type: 'select',
        default: 'cpu',
        choices: [
          ['cpu', 'CPU usage'],
          ['memory', 'Memory usage'],
          ['disk', 'Primary disk']
        ]
      },
      { key: 'label', label: 'Label override', type: 'text', default: '', maxLength: 24 }
    ]
  },

  chart: {
    name: 'Chart',
    category: 'Computer',
    icon: '📈',
    description: 'Live sparkline chart for CPU, memory or network throughput.',
    size: { w: 6, h: 3, minW: 3, minH: 2, maxW: 12, maxH: 8 },
    needs: ['metrics'],
    capabilities: ['metrics.cpu'],
    options: [
      {
        key: 'metric',
        label: 'Metric',
        type: 'select',
        default: 'cpu',
        choices: [
          ['cpu', 'CPU %'],
          ['memory', 'Memory %'],
          ['net', 'Network KB/s']
        ]
      },
      { key: 'label', label: 'Label override', type: 'text', default: '', maxLength: 32 },
      { key: 'showGrid', label: 'Show gridlines', type: 'toggle', default: true }
    ]
  },

  meters: {
    name: 'Memory & disks',
    category: 'Computer',
    icon: '💾',
    description: 'RAM and mounted disk usage bars.',
    size: { w: 6, h: 3, minW: 3, minH: 2, maxW: 12, maxH: 8 },
    needs: ['metrics'],
    capabilities: ['metrics.cpu'],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Memory & disks', maxLength: 32 },
      { key: 'maxDisks', label: 'Max disks shown', type: 'number', default: 4, integer: true, min: 1, max: 8 }
    ]
  },

  topprocs: {
    name: 'Top processes',
    category: 'Computer',
    icon: '🔥',
    description: 'Compact list of top processes by CPU or memory.',
    size: { w: 4, h: 3, minW: 2, minH: 2, maxW: 12, maxH: 10 },
    needs: ['procs'],
    capabilities: ['processes'],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Top processes', maxLength: 32 },
      { key: 'sort', label: 'Sort by', type: 'select', default: 'cpu', choices: [['cpu', 'CPU %'], ['mem', 'Memory %']] },
      { key: 'limit', label: 'Rows', type: 'number', default: 5, integer: true, min: 1, max: 15 }
    ]
  },

  processes: {
    name: 'Processes',
    category: 'Computer',
    icon: '⚙️',
    description: 'Running processes table with optional editor-only terminate action.',
    size: { w: 12, h: 4, minW: 4, minH: 3, maxW: 12, maxH: 12 },
    needs: ['procs'],
    capabilities: ['processes'],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Processes', maxLength: 32 },
      { key: 'sort', label: 'Sort by', type: 'select', default: 'cpu', choices: [['cpu', 'CPU %'], ['mem', 'Memory %']] },
      { key: 'allowKill', label: 'Allow End Process (editor)', type: 'toggle', default: true },
      { key: 'limit', label: 'Rows', type: 'number', default: 10, integer: true, min: 1, max: 15 }
    ]
  },

  media: {
    name: 'Now playing',
    category: 'Computer',
    icon: '🎵',
    description: 'Active media track metadata with transport controls.',
    size: { w: 6, h: 3, minW: 4, minH: 2, maxW: 12, maxH: 8 },
    needs: ['media'],
    capabilities: ['media'],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Now playing', maxLength: 32 },
      { key: 'showControls', label: 'Show playback controls', type: 'toggle', default: true },
      { key: 'showSource', label: 'Show player source', type: 'toggle', default: true }
    ]
  },

  progress: {
    name: 'Progress',
    category: 'Visual',
    icon: '📈',
    description: 'Static progress bar for goals, quotas or focus blocks.',
    size: { w: 4, h: 2, minW: 2, minH: 1, maxW: 12, maxH: 5 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: 'Progress', maxLength: 40 },
      { key: 'value', label: 'Value', type: 'number', default: 50, integer: true, min: 0, max: 100 },
      { key: 'unit', label: 'Unit', type: 'text', default: '%', maxLength: 8 },
      { key: 'showValue', label: 'Show numeric value', type: 'toggle', default: true }
    ]
  },

  image: {
    name: 'Image',
    category: 'Visual',
    icon: '🖼️',
    description: 'Show an image by URL or embedded data URL.',
    size: { w: 4, h: 3, minW: 2, minH: 2, maxW: 12, maxH: 12 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'url', label: 'Image URL or data URL', type: 'imageUrl', default: '', maxLength: 600000 },
      { key: 'fit', label: 'Fit', type: 'select', default: 'cover', choices: [['cover', 'Cover'], ['contain', 'Contain']] },
      { key: 'alt', label: 'Alt text', type: 'text', default: '', maxLength: 120 }
    ]
  },

  'shortcut-grid': {
    name: 'Shortcut grid',
    category: 'Shortcuts',
    icon: '🎛️',
    description: 'Bridge your existing Arya keypad tiles onto a canvas page.',
    size: { w: 7, h: 3, minW: 3, minH: 2, maxW: 12, maxH: 10 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: '', maxLength: 40 },
      {
        key: 'source',
        label: 'Button source',
        type: 'select',
        default: 'all-buttons',
        choices: [['all-buttons', 'All keypad buttons'], ['page-buttons', 'First keypad page']]
      },
      { key: 'columns', label: 'Columns (0 = auto)', type: 'number', default: 0, integer: true, min: 0, max: 12 },
      { key: 'showLabels', label: 'Show labels', type: 'toggle', default: true }
    ]
  },

  button: {
    name: 'Action button',
    category: 'Shortcuts',
    icon: '🔘',
    description: 'Single large button bound to an existing configured keypad tile.',
    size: { w: 3, h: 2, minW: 1, minH: 1, maxW: 8, maxH: 6 },
    needs: [],
    capabilities: [],
    options: [
      { key: 'buttonId', label: 'Bound keypad tile', type: 'buttonRef', default: '' },
      { key: 'label', label: 'Label override', type: 'text', default: '', maxLength: 24 },
      { key: 'icon', label: 'Icon override', type: 'text', default: '', maxLength: 8 },
      { key: 'color', label: 'Accent color', type: 'color', default: '#1c69d4' },
      { key: 'showSublabel', label: 'Show sublabel', type: 'toggle', default: true }
    ]
  }
});

const WIDGET_CATEGORIES = Object.freeze(
  Array.from(new Set(Object.values(WIDGET_CATALOG).map(meta => meta.category)))
);

function getWidgetMeta(type) {
  if (typeof type !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(WIDGET_CATALOG, type)) return null;
  return WIDGET_CATALOG[type];
}

function isKnownWidgetType(type) {
  return getWidgetMeta(type) !== null;
}

function listWidgets() {
  return Object.keys(WIDGET_CATALOG).map(type => ({
    type,
    ...WIDGET_CATALOG[type]
  }));
}

function getOptionSpec(type, key) {
  const meta = getWidgetMeta(type);
  if (!meta) return null;
  return meta.options.find(opt => opt.key === key) || null;
}

function getDefaultOptions(type) {
  const meta = getWidgetMeta(type);
  if (!meta) return {};
  const out = {};
  for (const opt of meta.options) {
    out[opt.key] = Array.isArray(opt.default) ? opt.default.slice() : opt.default;
  }
  return out;
}

module.exports = {
  OPTION_TYPES,
  WIDGET_CATALOG,
  WIDGET_CATEGORIES,
  getWidgetMeta,
  isKnownWidgetType,
  listWidgets,
  getOptionSpec,
  getDefaultOptions
};
