const fs = require('fs');
const path = require('path');
const os = require('os');
const { validateCanvasPage, generatePageId, PAGE_ID_RE } = require('./widgets/validate');
const { validateAppearance, GLOBAL_APPEARANCE_DEFAULTS } = require('./widgets/appearance');

/**
 * Normalize and resolve configuration file paths.
 */
function resolveConfigPath(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  const trimmed = filePath.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return '';
  const home = os.homedir();
  if (trimmed === '~' || trimmed === '$HOME') {
    return home;
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(home, trimmed.slice(2));
  } else if (trimmed.startsWith('$HOME/') || trimmed.startsWith('$HOME\\')) {
    return path.join(home, trimmed.slice(6));
  }
  return path.resolve(trimmed);
}

/**
 * Normalize and resolve working directory paths (e.g. ~/path or $HOME/path).
 * Rejects control characters and shell metacharacters for security.
 */
function resolveWorkingDir(dir) {
  if (!dir || typeof dir !== 'string') return '';
  let resolved = dir.trim();
  if (!resolved || /[\x00-\x1f\x7f]/.test(resolved) || /[;&|`<>^"'\n\r]/.test(resolved)) return '';
  const home = os.homedir();
  if (resolved === '~' || resolved === '$HOME') {
    return home;
  }
  if (resolved.startsWith('~/') || resolved.startsWith('~\\')) {
    resolved = path.join(home, resolved.slice(2));
  } else if (resolved.startsWith('$HOME/') || resolved.startsWith('$HOME\\')) {
    resolved = path.join(home, resolved.slice(6));
  }
  return path.resolve(resolved);
}

const LEGACY_CONFIG_PATH = path.join(__dirname, '..', 'config', 'profiles.json');
const LEGACY_AUTH_PATH = path.join(__dirname, '..', 'config', 'auth.json');
const DEFAULT_EXAMPLE_PATH = path.join(__dirname, '..', 'config', 'profiles.example.json');
const DEFAULT_MAX_BACKUPS = 5;
const MAX_BUTTONS_PER_PAGE = 15;
let saveCounter = 0;

/**
 * Helper to check if a directory (or its closest existing ancestor) is writable.
 */
function isWritable(p) {
  let cur = p;
  while (cur) {
    if (fs.existsSync(cur)) {
      try {
        fs.accessSync(cur, fs.constants.W_OK);
        return true;
      } catch (_) {
        return false;
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return false;
}

/**
 * Determine the default user configuration directory outside the repository.
 * Follows XDG Base Directory Specification on Linux / Unix, supporting
 * ARYA_HOME and XDG_CONFIG_HOME environment overrides.
 * Falls back to repository config if user directory is non-writable (e.g. read-only HOME in sandbox/container).
 */
function getDefaultUserConfigDir() {
  if (process.env.ARYA_HOME) {
    const customHome = resolveConfigPath(process.env.ARYA_HOME);
    if (customHome) return customHome;
  }
  if (process.env.XDG_CONFIG_HOME) {
    const xdgHome = resolveConfigPath(process.env.XDG_CONFIG_HOME);
    if (xdgHome) return path.join(xdgHome, 'arya-dock');
  }
  if (os.platform() === 'win32' && process.env.APPDATA) {
    const appData = resolveConfigPath(process.env.APPDATA);
    if (appData) return path.join(appData, 'arya-dock');
  }

  const standardUserDir = path.join(os.homedir(), '.config', 'arya-dock');
  if (!isWritable(standardUserDir) && isWritable(path.join(__dirname, '..', 'config'))) {
    return path.join(__dirname, '..', 'config');
  }

  return standardUserDir;
}

/**
 * Determine the default configuration file path for profiles.json.
 */
function getDefaultConfigPath() {
  if (process.env.CONFIG_PATH) {
    const p = resolveConfigPath(process.env.CONFIG_PATH);
    if (p) return p;
  }
  return path.join(getDefaultUserConfigDir(), 'profiles.json');
}

/**
 * Automatically migrate legacy repository config and auth files to the user directory on first boot without data loss.
 */
function migrateLegacyConfigAndAuth(options = {}) {
  const targetConfigPath = options.configPath || getDefaultConfigPath();
  const targetAuthPath = options.authPath || (typeof options.getDefaultAuthPath === 'function' ? options.getDefaultAuthPath() : (process.env.AUTH_PATH ? resolveConfigPath(process.env.AUTH_PATH) : path.join(getDefaultUserConfigDir(), 'auth.json')));
  const legacyConfigPath = options.legacyConfigPath || LEGACY_CONFIG_PATH;
  const legacyAuthPath = options.legacyAuthPath || LEGACY_AUTH_PATH;
  const logger = options.logger || console.log;

  let migratedConfig = false;
  let migratedAuth = false;

  // Migrate profiles.json if target does not exist and legacy exists outside target
  if (!fs.existsSync(targetConfigPath) && fs.existsSync(legacyConfigPath)) {
    if (path.resolve(targetConfigPath) !== path.resolve(legacyConfigPath)) {
      try {
        const targetDir = path.dirname(targetConfigPath);
        if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
        fs.copyFileSync(legacyConfigPath, targetConfigPath);
        migratedConfig = true;
        if (!options.silent) {
          logger(`[Arya Dock] Migrated legacy configuration from ${legacyConfigPath} to ${targetConfigPath}`);
        }
      } catch (err) {
        if (!options.silent) {
          console.warn(`[Arya Dock Warning] Could not migrate configuration to ${targetConfigPath}: ${err.message}`);
        }
      }
    }
  }

  // Migrate auth.json if target does not exist and legacy exists outside target
  if (!fs.existsSync(targetAuthPath) && fs.existsSync(legacyAuthPath)) {
    if (path.resolve(targetAuthPath) !== path.resolve(legacyAuthPath)) {
      try {
        const targetDir = path.dirname(targetAuthPath);
        if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
        fs.copyFileSync(legacyAuthPath, targetAuthPath);
        try {
          fs.chmodSync(targetAuthPath, 0o600);
        } catch (_) {}
        migratedAuth = true;
        if (!options.silent) {
          logger(`[Arya Dock] Migrated legacy credentials from ${legacyAuthPath} to ${targetAuthPath}`);
        }
      } catch (err) {
        if (!options.silent) {
          console.warn(`[Arya Dock Warning] Could not migrate credentials to ${targetAuthPath}: ${err.message}`);
        }
      }
    }
  }

  return { migratedConfig, migratedAuth };
}

/**
 * Retrieve all timestamped backup files for a given config path, sorted newest first.
 */
function getBackups(configPath) {
  const resolved = resolveConfigPath(configPath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) return [];

  const base = path.basename(resolved);
  const entries = fs.readdirSync(dir);
  const backups = [];

  for (const file of entries) {
    if (file === `${base}.bak` || file.startsWith(`${base}.bak.`)) {
      const fullPath = path.join(dir, file);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          let timeVal = Math.floor(stat.mtimeMs);
          let counterVal = 0;
          let timestamp = stat.mtimeMs;

          const match = file.match(/^.*\.bak\.(\d+)(?:-(\d+))?$/);
          if (match) {
            timeVal = Number.parseInt(match[1], 10);
            if (timeVal < 1e11) {
              timeVal *= 1000;
            }
            counterVal = match[2] ? Number.parseInt(match[2], 10) : 0;
            timestamp = timeVal;
          }

          backups.push({
            path: fullPath,
            filename: file,
            mtimeMs: timestamp,
            timeVal,
            counterVal
          });
        }
      } catch (_) {}
    }
  }

  backups.sort((a, b) => {
    if (b.timeVal !== a.timeVal) {
      return b.timeVal - a.timeVal;
    }
    if (b.counterVal !== a.counterVal) {
      return b.counterVal - a.counterVal;
    }
    if (b.mtimeMs !== a.mtimeMs) {
      return b.mtimeMs - a.mtimeMs;
    }
    return b.filename.localeCompare(a.filename);
  });

  return backups;
}

/**
 * Rotate timestamped backups, keeping only the newest maxBackups.
 */
function rotateBackups(configPath, maxBackups = DEFAULT_MAX_BACKUPS) {
  const backups = getBackups(configPath);
  const timestamped = backups.filter(b => b.filename.startsWith(`${path.basename(configPath)}.bak.`));
  const limit = Math.max(0, typeof maxBackups === 'number' && Number.isInteger(maxBackups) ? maxBackups : DEFAULT_MAX_BACKUPS);
  if (timestamped.length <= limit) return [];

  const removed = [];
  const excess = timestamped.slice(limit);
  for (const b of excess) {
    try {
      fs.unlinkSync(b.path);
      removed.push(b.path);
    } catch (_) {}
  }
  return removed;
}

/**
 * Validate and sanitize button payload against strict schema.
 * Rejects unknown fields, invalid types, and prevents ID mutation.
 * When options.repair is true, repairs invalid values to safe defaults.
 */
function validateButton(raw, options = {}) {
  const {
    isUpdate = false,
    existingId = null,
    existingButton = null,
    repair = false,
    defaultId = 0
  } = options;

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (repair) {
      const fallbackId = (typeof defaultId === 'number' && defaultId >= 0) ? defaultId : 0;
      return {
        valid: true,
        button: {
          id: fallbackId,
          label: `KEY ${fallbackId + 1}`,
          sublabel: '',
          icon: '⚡',
          color: '#1c69d4',
          actionType: 'shell',
          command: '',
          terminalMode: 'background',
          workingDir: '',
          keepOpen: true,
          url: ''
        }
      };
    }
    return { valid: false, error: 'Button payload must be a non-null object' };
  }

  const effectiveExistingId = (existingId !== null && existingId !== undefined)
    ? existingId
    : (existingButton && existingButton.id !== undefined ? existingButton.id : null);

  // If existingButton provided, merge raw onto it while strictly locking id to effectiveExistingId
  const input = existingButton
    ? { ...existingButton, ...raw, ...(effectiveExistingId !== null ? { id: effectiveExistingId } : {}) }
    : raw;

  // ID validation
  let id;
  if (isUpdate) {
    if (effectiveExistingId !== null) {
      id = effectiveExistingId;
    } else if (typeof input.id === 'number' && Number.isInteger(input.id) && input.id >= 0) {
      id = input.id;
    } else if (repair) {
      id = (typeof defaultId === 'number' && defaultId >= 0) ? defaultId : 0;
    } else {
      return { valid: false, error: 'Valid button id is required for update' };
    }
  } else {
    if (input.id !== undefined) {
      if (typeof input.id !== 'number' || !Number.isInteger(input.id) || input.id < 0) {
        if (repair) {
          id = (typeof defaultId === 'number' && defaultId >= 0) ? defaultId : 0;
        } else {
          return { valid: false, error: 'Button id must be a non-negative integer' };
        }
      } else {
        id = input.id;
      }
    } else {
      id = (typeof defaultId === 'number' && defaultId >= 0) ? defaultId : 0;
    }
  }

  // Label validation
  let label = '';
  if (input.label !== undefined) {
    if (typeof input.label !== 'string') {
      if (repair) {
        label = String(input.label || '').slice(0, 64);
      } else {
        return { valid: false, error: 'Button label must be a string' };
      }
    } else {
      label = input.label.slice(0, 64);
    }
  }

  // Sublabel validation
  let sublabel = '';
  if (input.sublabel !== undefined) {
    if (typeof input.sublabel !== 'string') {
      if (repair) {
        sublabel = String(input.sublabel || '').slice(0, 64);
      } else {
        return { valid: false, error: 'Button sublabel must be a string' };
      }
    } else {
      sublabel = input.sublabel.slice(0, 64);
    }
  }

  // Icon validation
  let icon = '⚡';
  if (input.icon !== undefined) {
    if (typeof input.icon !== 'string') {
      if (repair) {
        icon = '⚡';
      } else {
        return { valid: false, error: 'Button icon must be a string' };
      }
    } else {
      icon = input.icon.slice(0, 16);
    }
  }

  // Color validation (hex format #rrggbb)
  let color = '#1c69d4';
  if (input.color !== undefined) {
    if (typeof input.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(input.color)) {
      if (repair) {
        color = '#1c69d4';
      } else {
        return { valid: false, error: 'Invalid color format: must be #rrggbb hex' };
      }
    } else {
      color = input.color.toLowerCase();
    }
  }

  // Action type validation
  const ALLOWED_ACTIONS = ['shell', 'media', 'url', 'folder'];
  let actionType = 'shell';
  if (input.actionType !== undefined) {
    if (!ALLOWED_ACTIONS.includes(input.actionType)) {
      if (repair) {
        actionType = 'shell';
      } else {
        return { valid: false, error: `Invalid actionType: must be one of ${ALLOWED_ACTIONS.join(', ')}` };
      }
    } else {
      actionType = input.actionType;
    }
  }

  // Command validation
  let command = '';
  if (input.command !== undefined) {
    if (typeof input.command !== 'string') {
      if (repair) {
        command = String(input.command || '').slice(0, 1024);
      } else {
        return { valid: false, error: 'Button command must be a string' };
      }
    } else {
      command = input.command.slice(0, 1024);
    }
  }

  // Terminal mode validation
  const ALLOWED_MODES = ['tab', 'window', 'existing', 'background'];
  let terminalMode = 'background';
  if (input.terminalMode !== undefined) {
    if (!ALLOWED_MODES.includes(input.terminalMode)) {
      if (repair) {
        terminalMode = 'background';
      } else {
        return { valid: false, error: `Invalid terminalMode: must be one of ${ALLOWED_MODES.join(', ')}` };
      }
    } else {
      terminalMode = input.terminalMode;
    }
  }

  // Working directory validation
  let workingDir = '';
  if (input.workingDir !== undefined) {
    if (typeof input.workingDir !== 'string') {
      if (repair) {
        workingDir = '';
      } else {
        return { valid: false, error: 'Button workingDir must be a string' };
      }
    } else {
      workingDir = input.workingDir.slice(0, 512);
    }
  }

  // keepOpen validation
  let keepOpen = true;
  if (input.keepOpen !== undefined) {
    if (typeof input.keepOpen !== 'boolean') {
      if (repair) {
        keepOpen = true;
      } else {
        return { valid: false, error: 'Button keepOpen must be a boolean' };
      }
    } else {
      keepOpen = input.keepOpen;
    }
  }

  // URL validation
  let url = '';
  if (input.url !== undefined) {
    if (typeof input.url !== 'string') {
      if (repair) {
        url = '';
      } else {
        return { valid: false, error: 'Button url must be a string' };
      }
    } else {
      url = input.url.trim().slice(0, 1024);
    }
  }
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        if (repair) {
          url = '';
        } else {
          return { valid: false, error: 'URL must use http: or https: scheme' };
        }
      }
    } catch (e) {
      if (repair) {
        url = '';
      } else {
        return { valid: false, error: 'Invalid URL format' };
      }
    }
  }

  // Media action validation
  const ALLOWED_MEDIA = ['play_pause', 'next', 'prev', 'vol_up', 'vol_down', 'mute'];
  let mediaAction = undefined;
  if (input.mediaAction !== undefined && input.mediaAction !== null && input.mediaAction !== '') {
    if (!ALLOWED_MEDIA.includes(input.mediaAction)) {
      if (repair) {
        mediaAction = undefined;
      } else {
        return { valid: false, error: `Invalid mediaAction: must be one of ${ALLOWED_MEDIA.join(', ')}` };
      }
    } else {
      mediaAction = input.mediaAction;
    }
  }

  // Application origin flag validation
  let isApplication = false;
  if (input.isApplication !== undefined) {
    isApplication = Boolean(input.isApplication);
  }

  // Category override validation
  const ALLOWED_CATEGORIES = ['terminal', 'application', 'url', 'media'];
  let categoryOverride = null;
  if (input.categoryOverride !== undefined && input.categoryOverride !== null && input.categoryOverride !== '') {
    if (typeof input.categoryOverride === 'string') {
      const normalized = input.categoryOverride.trim().toLowerCase();
      if (ALLOWED_CATEGORIES.includes(normalized)) {
        categoryOverride = normalized;
      } else if (!repair) {
        return { valid: false, error: `Invalid categoryOverride: must be one of ${ALLOWED_CATEGORIES.join(', ')}` };
      }
    } else if (!repair) {
      return { valid: false, error: `Invalid categoryOverride: must be one of ${ALLOWED_CATEGORIES.join(', ')}` };
    }
  }

  // Folder ID validation
  let folderId = '';
  if (input.folderId !== undefined && input.folderId !== null) {
    if (typeof input.folderId !== 'string') {
      if (repair) {
        folderId = '';
      } else {
        return { valid: false, error: 'Button folderId must be a string' };
      }
    } else {
      folderId = input.folderId.trim();
    }
  }
  if (actionType === 'folder') {
    if (!folderId || !/^f-[a-z0-9_-]{1,62}$/.test(folderId)) {
      if (repair) {
        folderId = generateSafeFolderId(label || 'folder');
      } else {
        return { valid: false, error: 'Invalid folderId: must match /^f-[a-z0-9_-]{1,62}$/' };
      }
    }
  } else {
    folderId = undefined;
  }

  const cleaned = {
    id,
    label,
    sublabel,
    icon,
    color,
    actionType,
    command,
    terminalMode,
    workingDir,
    keepOpen,
    url,
    isApplication,
    categoryOverride
  };

  if (actionType === 'folder') {
    cleaned.folderId = folderId;
    cleaned.command = '';
    cleaned.url = '';
    cleaned.mediaAction = undefined;
    if (!cleaned.icon || cleaned.icon === '⚡') {
      cleaned.icon = '📁';
    }
  }

  if (actionType === 'media') {
    if (!mediaAction) {
      if (repair) {
        mediaAction = 'play_pause';
      } else {
        return { valid: false, error: 'Valid mediaAction is required when actionType is media' };
      }
    }
    cleaned.mediaAction = mediaAction;
    cleaned.command = '';
  }

  return { valid: true, button: cleaned };
}

const CURRENT_SCHEMA_VERSION = 3;

/**
 * Count Unicode grapheme clusters in a string using Intl.Segmenter,
 * with fallback to Array.from (codepoint spread) if Intl.Segmenter is not available.
 * @param {string} str
 * @returns {number}
 */
function countGraphemes(str) {
  if (typeof str !== 'string' || !str) return 0;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    let count = 0;
    for (const _ of segmenter.segment(str)) {
      count++;
    }
    return count;
  }
  return Array.from(str).length;
}

function trimDashes(str) {
  let start = 0;
  let end = str.length;
  while (start < end && str[start] === '-') start++;
  while (end > start && str[end - 1] === '-') end--;
  return str.slice(start, end);
}

/**
 * Generate a collision-free, URL- and key-safe workspace ID.
 * Prefixes with 'ws-', converts to lowercase alphanumeric + hyphens.
 * Prevents prototype pollution and collisions with existing workspaces.
 * @param {string} name - Desired workspace name
 * @param {Array<Object|string>} existingWorkspaces - Existing workspaces or IDs
 * @returns {string}
 */
function generateSafeWorkspaceId(name, existingWorkspaces = []) {
  const existingIds = new Set();
  if (Array.isArray(existingWorkspaces)) {
    for (const item of existingWorkspaces) {
      if (typeof item === 'string') {
        existingIds.add(item);
      } else if (item && typeof item === 'object' && typeof item.id === 'string') {
        existingIds.add(item.id);
      }
    }
  }

  // Normalize Unicode NFKD to decompose accents, remove diacritics
  const raw = typeof name === 'string' ? name : '';
  let slug = trimDashes(
    raw
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
  );

  if (!slug) {
    slug = 'deck';
  }

  const baseId = `ws-${slug}`;
  let candidate = baseId;
  let counter = 2;

  const isCollision = (id) => {
    if (existingIds.has(id)) return true;
    if (id in Object.prototype) return true;
    if (Object.prototype.hasOwnProperty.call(Object.prototype, id)) return true;
    return false;
  };

  while (isCollision(candidate)) {
    candidate = `${baseId}-${counter}`;
    counter++;
  }

  return candidate;
}

/**
 * Generate a safe, unique folder ID based on human-readable name.
 * Uses NFKD diacritic stripping, safe slugification with 'f-' prefix,
 * and prototype collision defense.
 * @param {string} name - Desired folder name
 * @param {Array<Object|string>} existingFolders - Existing folders or IDs
 * @returns {string}
 */
function generateSafeFolderId(name, existingFolders = []) {
  const existingIds = new Set();
  if (Array.isArray(existingFolders)) {
    for (const item of existingFolders) {
      if (typeof item === 'string') {
        existingIds.add(item);
      } else if (item && typeof item === 'object' && typeof item.id === 'string') {
        existingIds.add(item.id);
      }
    }
  }

  // Normalize Unicode NFKD to decompose accents, remove diacritics
  const raw = typeof name === 'string' ? name : '';
  let slug = trimDashes(
    raw
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
  ).slice(0, 50);

  if (!slug) {
    slug = 'folder';
  }

  const baseId = `f-${slug}`;
  let candidate = baseId;
  let counter = 2;

  const isCollision = (id) => {
    if (existingIds.has(id)) return true;
    if (id in Object.prototype) return true;
    if (Object.prototype.hasOwnProperty.call(Object.prototype, id)) return true;
    return false;
  };

  while (isCollision(candidate)) {
    candidate = `${baseId}-${counter}`;
    counter++;
  }

  return candidate;
}

/**
 * Validate and sanitize workspace object against schema.
 * Supports repair mode for hand-edited configurations.
 */
function validateWorkspace(raw, options = {}) {
  const { repair = false, defaultId = 'workspace' } = options;
  const dangerousKeys = new Set(['__proto__', 'constructor', 'prototype']);

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (repair) {
      return {
        valid: true,
        workspace: {
          id: defaultId,
          name: defaultId,
          icon: '⚡',
          pages: [{ pageNumber: 1, name: 'Page 1', buttons: [] }],
          origin: 'user',
          match: { apps: [] }
        }
      };
    }
    return { valid: false, error: 'Workspace must be a non-null object' };
  }

  // ID validation
  let id = '';
  if (typeof raw.id === 'string' && raw.id.trim().length > 0 && !/[\x00-\x1f\x7f]/.test(raw.id)) {
    const trimmed = raw.id.trim();
    if (dangerousKeys.has(trimmed)) {
      if (repair) {
        id = defaultId;
      } else {
        return { valid: false, error: 'Workspace id cannot be a reserved prototype property' };
      }
    } else {
      id = trimmed;
    }
  } else if (repair) {
    id = defaultId;
  } else {
    return { valid: false, error: 'Workspace id must be a non-empty string' };
  }

  // Name validation
  let name = id;
  if (typeof raw.name === 'string' && raw.name.trim().length > 0) {
    name = raw.name.trim().slice(0, 64);
  } else if (repair) {
    name = id;
  } else {
    return { valid: false, error: 'Workspace name must be a non-empty string' };
  }

  // Icon validation
  let icon = '⚡';
  if (typeof raw.icon === 'string' && raw.icon.trim().length > 0) {
    icon = raw.icon.trim().slice(0, 16);
  } else if (repair) {
    icon = id === 'developer' ? '💻' : (id === 'media' ? '🎵' : '⚡');
  } else if (raw.icon !== undefined) {
    return { valid: false, error: 'Workspace icon must be a string' };
  }

  // Origin validation ('builtin' | 'user')
  let origin = 'user';
  if (raw.origin === 'builtin' || raw.origin === 'user') {
    origin = raw.origin;
  } else if (repair) {
    origin = (id === 'developer' || id === 'media') ? 'builtin' : 'user';
  } else if (raw.origin !== undefined) {
    return { valid: false, error: "Workspace origin must be 'builtin' or 'user'" };
  }

  // Match validation
  let match = { apps: [] };
  if (raw.match && typeof raw.match === 'object' && !Array.isArray(raw.match)) {
    const rawApps = Array.isArray(raw.match.apps)
      ? raw.match.apps
      : (Array.isArray(raw.match.app) ? raw.match.app : null);

    if (rawApps === null) {
      if (!repair && (raw.match.apps !== undefined || raw.match.app !== undefined)) {
        return { valid: false, error: 'Workspace match apps must be an array' };
      }
      match = { apps: [] };
    } else {
      if (!repair && rawApps.some(a => typeof a !== 'string')) {
        return { valid: false, error: 'Workspace match apps elements must be strings' };
      }
      match = {
        apps: rawApps
          .filter(a => typeof a === 'string' && a.trim().length > 0)
          .map(a => a.trim().toLowerCase())
      };
    }
  } else if (repair) {
    if (id === 'developer') {
      match = { apps: ['code', 'jetbrains-idea', 'org.gnome.ptyxis', 'alacritty', 'kitty', 'terminal'] };
    } else if (id === 'media') {
      match = { apps: ['spotify', 'vlc', 'rhythmbox'] };
    } else {
      match = { apps: [] };
    }
  } else if (raw.match !== undefined) {
    return { valid: false, error: 'Workspace match must be an object with apps list' };
  }

  // Pages validation (keypad and canvas page kinds)
  let pages = [];
  if (Array.isArray(raw.pages) && raw.pages.length > 0) {
    if (!repair) {
      for (let i = 0; i < raw.pages.length; i++) {
        const p = raw.pages[i];
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
          return { valid: false, error: `Invalid page at index ${i}: must be a non-null object` };
        }
        if (p.kind !== undefined && p.kind !== 'keypad' && p.kind !== 'canvas') {
          return { valid: false, error: `Invalid page at index ${i}: kind must be 'keypad' or 'canvas'` };
        }
        if (p.buttons !== undefined && !Array.isArray(p.buttons)) {
          return { valid: false, error: `Invalid page at index ${i}: buttons must be an array` };
        }
        if (p.kind === 'canvas' && p.widgets !== undefined && !Array.isArray(p.widgets)) {
          return { valid: false, error: `Invalid page at index ${i}: widgets must be an array` };
        }
      }
      pages = raw.pages;
    } else {
      pages = raw.pages.map((p, i) => {
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
          return { pageNumber: i + 1, name: `Page ${i + 1}`, kind: 'keypad', buttons: [] };
        }
        const isCanvas = p.kind === 'canvas' || (p.kind === undefined && Array.isArray(p.widgets) && !Array.isArray(p.buttons));
        if (isCanvas) {
          return {
            ...p,
            pageNumber: typeof p.pageNumber === 'number' ? p.pageNumber : (i + 1),
            name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 64) : `Page ${i + 1}`,
            kind: 'canvas'
          };
        }
        return {
          ...p,
          pageNumber: typeof p.pageNumber === 'number' ? p.pageNumber : (i + 1),
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 64) : `Page ${i + 1}`,
          kind: 'keypad',
          buttons: Array.isArray(p.buttons) ? p.buttons : []
        };
      });
    }
  } else if (repair) {
    pages = [{ id: 'page-1', pageNumber: 1, name: 'Page 1', kind: 'keypad', buttons: [] }];
  } else {
    return { valid: false, error: 'Workspace pages must be a non-empty array' };
  }

  // Segregation options validation
  let segregation = { enabled: false };
  if (raw.segregation !== undefined && raw.segregation !== null && typeof raw.segregation === 'object' && !Array.isArray(raw.segregation)) {
    segregation = {
      enabled: Boolean(raw.segregation.enabled)
    };
  }

  // Folders validation
  let folders = [];
  if (Array.isArray(raw.folders)) {
    for (let fIdx = 0; fIdx < raw.folders.length; fIdx++) {
      const f = raw.folders[fIdx];
      if (!f || typeof f !== 'object' || Array.isArray(f)) {
        if (!repair) return { valid: false, error: `Invalid folder at index ${fIdx}: must be an object` };
        continue;
      }
      const rawFId = typeof f.id === 'string' ? f.id.trim() : '';
      if (!rawFId || dangerousKeys.has(rawFId) || !/^f-[a-z0-9_-]{1,62}$/.test(rawFId)) {
        if (!repair) return { valid: false, error: `Invalid folder id '${rawFId}' at index ${fIdx}` };
        continue;
      }
      const fName = typeof f.name === 'string' && f.name.trim() ? f.name.trim().slice(0, 64) : 'Folder';
      const fIcon = typeof f.icon === 'string' && f.icon.trim() ? f.icon.trim().slice(0, 16) : '📁';
      const fColor = typeof f.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(f.color) ? f.color.toLowerCase() : '#1c69d4';
      let fButtons = [];
      if (Array.isArray(f.buttons)) {
        if (!repair) {
          if (f.buttons.length > 14) {
            return { valid: false, error: `Folder '${rawFId}' exceeds maximum 14 buttons (has ${f.buttons.length})` };
          }
          for (let bIdx = 0; bIdx < f.buttons.length; bIdx++) {
            const bVal = validateButton(f.buttons[bIdx], { repair: false });
            if (!bVal.valid) {
              return { valid: false, error: `Invalid button in folder '${rawFId}', index ${bIdx}: ${bVal.error}` };
            }
            fButtons.push(bVal.button);
          }
        } else {
          fButtons = f.buttons.slice(0, 14).map((b, bIdx) => {
            const bVal = validateButton(b, { repair: true, defaultId: bIdx });
            return bVal.button;
          });
        }
      }
      folders.push({
        id: rawFId,
        name: fName,
        icon: fIcon,
        color: fColor,
        buttons: fButtons
      });
    }
  }

  return {
    valid: true,
    workspace: {
      id,
      name,
      icon,
      segregation,
      pages,
      folders,
      origin,
      match
    }
  };
}

/**
 * Migration pure functions, one per version step.
 */
function migrateV0ToV1(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return config;
  }
  return {
    ...config,
    schemaVersion: 1
  };
}

/**
 * Migration pure function converting Schema v1 (profiles dictionary)
 * into Schema v2 (first-class workspaces array).
 */
function migrateV1ToV2(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return config;
  }

  const workspaces = [];
  const dangerousKeys = new Set(['__proto__', 'constructor', 'prototype']);

  if (Array.isArray(config.workspaces) && config.workspaces.length > 0) {
    for (const ws of config.workspaces) {
      if (ws && typeof ws === 'object' && !dangerousKeys.has(ws.id)) {
        workspaces.push(JSON.parse(JSON.stringify(ws)));
      }
    }
  } else if (config.profiles && typeof config.profiles === 'object' && !Array.isArray(config.profiles)) {
    for (const [id, prof] of Object.entries(config.profiles)) {
      if (dangerousKeys.has(id)) continue;
      if (!prof || typeof prof !== 'object' || Array.isArray(prof)) continue;
      const isBuiltin = id === 'developer' || id === 'media';
      const defaultIcon = id === 'developer' ? '💻' : (id === 'media' ? '🎵' : '⚡');
      const defaultMatch = id === 'developer'
        ? { apps: ['code', 'jetbrains-idea', 'org.gnome.ptyxis', 'alacritty', 'kitty', 'terminal'] }
        : (id === 'media' ? { apps: ['spotify', 'vlc', 'rhythmbox'] } : { apps: [] });

      const clonedPages = Array.isArray(prof.pages)
        ? JSON.parse(JSON.stringify(prof.pages))
        : [{ pageNumber: 1, name: 'Page 1', buttons: [] }];

      workspaces.push({
        id,
        name: typeof prof.name === 'string' && prof.name.trim() ? prof.name.trim() : (id === 'developer' ? 'Developer & AI Workflows' : (id === 'media' ? 'Media & Audio Controls' : id)),
        icon: typeof prof.icon === 'string' && prof.icon.trim() ? prof.icon.trim() : defaultIcon,
        pages: clonedPages,
        origin: prof.origin || (isBuiltin ? 'builtin' : 'user'),
        match: prof.match && typeof prof.match === 'object' ? JSON.parse(JSON.stringify(prof.match)) : defaultMatch
      });
    }
  }

  if (workspaces.length === 0) {
    workspaces.push(
      {
        id: 'developer',
        name: 'Developer & AI Workflows',
        icon: '💻',
        pages: [{ pageNumber: 1, name: 'AI & Core Tools', buttons: [] }],
        origin: 'builtin',
        match: { apps: ['code', 'jetbrains-idea', 'org.gnome.ptyxis', 'alacritty', 'kitty', 'terminal'] }
      },
      {
        id: 'media',
        name: 'Media & Audio Controls',
        icon: '🎵',
        pages: [{ pageNumber: 1, name: 'Sound & Media', buttons: [] }],
        origin: 'builtin',
        match: { apps: ['spotify', 'vlc', 'rhythmbox'] }
      }
    );
  }

  let activeWorkspaceId = config.activeWorkspaceId || config.activeWorkspace || config.activeProfile;
  if (!activeWorkspaceId || !workspaces.some(w => w.id === activeWorkspaceId)) {
    activeWorkspaceId = workspaces[0].id;
  }

  // Backwards compatibility: maintain profiles dictionary and activeProfile
  const profiles = {};
  for (const ws of workspaces) {
    profiles[ws.id] = {
      name: ws.name,
      icon: ws.icon,
      segregation: ws.segregation || { enabled: false },
      pages: ws.pages,
      origin: ws.origin,
      match: ws.match
    };
  }

  return {
    ...config,
    schemaVersion: 2,
    onboardingCompleted: config.onboardingCompleted !== undefined ? Boolean(config.onboardingCompleted) : true,
    activeWorkspaceId,
    activeProfile: activeWorkspaceId,
    workspaces,
    profiles
  };
}

/**
 * Migration pure function converting Schema v2 (keypad-only pages) into
 * Schema v3 (two page kinds: keypad + canvas, plus global appearance).
 * Existing keypad pages keep their buttons untouched and gain a stable
 * page id and explicit kind: 'keypad'.
 */
function migrateV2ToV3(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return config;
  }

  const sourceWorkspaces = Array.isArray(config.workspaces) ? config.workspaces : [];
  const workspaces = sourceWorkspaces.map((ws) => {
    if (!ws || typeof ws !== 'object' || Array.isArray(ws)) return ws;
    let cloned;
    try {
      cloned = JSON.parse(JSON.stringify(ws));
    } catch (_) {
      cloned = { ...ws };
    }
    if (Array.isArray(cloned.pages)) {
      const seenPageIds = new Set();
      cloned.pages = cloned.pages.map((page, idx) => {
        if (!page || typeof page !== 'object' || Array.isArray(page)) return page;
        const kind = page.kind === 'canvas' ? 'canvas' : 'keypad';
        let pageId = typeof page.id === 'string' && PAGE_ID_RE.test(page.id) ? page.id : '';
        if (!pageId) {
          const base = `page-${Number.isFinite(page.pageNumber) ? page.pageNumber : idx + 1}`;
          pageId = base;
          let counter = 2;
          while (seenPageIds.has(pageId)) {
            pageId = `${base}-${counter}`;
            counter++;
          }
        }
        seenPageIds.add(pageId);
        const migrated = { ...page, id: pageId, kind };
        if (kind === 'keypad' && !Array.isArray(migrated.buttons)) {
          migrated.buttons = [];
        }
        if (kind === 'canvas' && !Array.isArray(migrated.widgets)) {
          migrated.widgets = [];
        }
        return migrated;
      });
    }
    return cloned;
  });

  const appearanceResult = validateAppearance(config.appearance, { scope: 'global', repair: true });
  const appearance = appearanceResult.valid && appearanceResult.value
    ? appearanceResult.value
    : { ...GLOBAL_APPEARANCE_DEFAULTS };

  return {
    ...config,
    schemaVersion: 3,
    appearance,
    workspaces
  };
}

const MIGRATIONS = {
  1: migrateV0ToV1,
  2: migrateV1ToV2,
  3: migrateV2ToV3
};

/**
 * Migrate configuration object sequentially up to CURRENT_SCHEMA_VERSION.
 */
function migrateConfig(config) {
  const initialVersion = (typeof config.schemaVersion === 'number' && Number.isInteger(config.schemaVersion))
    ? config.schemaVersion
    : 0;

  if (initialVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(`Unsupported schema version ${initialVersion}. Maximum supported version is ${CURRENT_SCHEMA_VERSION}.`);
  }

  let current = config;
  let v = initialVersion;
  while (v < CURRENT_SCHEMA_VERSION) {
    const nextVersion = v + 1;
    if (typeof MIGRATIONS[nextVersion] === 'function') {
      current = MIGRATIONS[nextVersion](current);
    } else {
      current.schemaVersion = nextVersion;
    }
    v = nextVersion;
  }

  if (initialVersion === 0) {
    Object.defineProperty(current, '_legacyMigrated', {
      value: true,
      writable: true,
      enumerable: false,
      configurable: true
    });
  }

  return current;
}

/**
 * Pure validator and normalizer for Arya Dock configuration objects.
 * Supports Schema v0, v1, and v2 payloads.
 *
 * @param {any} raw - Parsed candidate configuration object
 * @param {Object} [options={}]
 * @param {boolean} [options.repair=false] - When true, repairs minor defects (used by loadConfig). When false, strictly validates (used by POST /api/config/import).
 * @param {Function} [options.emitWarning] - Optional warning callback for repaired anomalies.
 * @returns {{ valid: boolean, config: Object|null, error?: string }}
 */
function validateConfig(raw, options = {}) {
  const repair = options.repair === true;
  const emitWarning = (typeof options.emitWarning === 'function')
    ? options.emitWarning
    : () => {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, config: null, error: 'Configuration must be a JSON object' };
  }

  let config = raw;

  // Preserve non-enumerable properties if present
  const recoveredBackup = raw._recoveredFromBackup;
  const legacyMigrated = raw._legacyMigrated;

  // Strip or reject dangerous prototype pollution properties
  const dangerousKeys = ['__proto__', 'constructor', 'prototype'];
  for (const dangerousKey of dangerousKeys) {
    if (Object.prototype.hasOwnProperty.call(config, dangerousKey)) {
      if (!repair) {
        return { valid: false, config: null, error: `Prohibited prototype pollution key detected: ${dangerousKey}` };
      }
      delete config[dangerousKey];
    }
    if (config.profiles && Object.prototype.hasOwnProperty.call(config.profiles, dangerousKey)) {
      if (!repair) {
        return { valid: false, config: null, error: `Prohibited prototype pollution key detected: ${dangerousKey}` };
      }
      delete config.profiles[dangerousKey];
    }
  }

  // Schema version enforcement and migration
  if (config.schemaVersion === undefined || config.schemaVersion === null) {
    config = migrateConfig(config);
  } else if (typeof config.schemaVersion === 'number') {
    if (!Number.isInteger(config.schemaVersion) || config.schemaVersion < 0) {
      return { valid: false, config: null, error: 'Invalid schemaVersion: must be a non-negative integer' };
    }
    if (config.schemaVersion > CURRENT_SCHEMA_VERSION) {
      return { valid: false, config: null, error: `Unsupported schema version ${config.schemaVersion}. Maximum supported version is ${CURRENT_SCHEMA_VERSION}.` };
    }
    if (config.schemaVersion < CURRENT_SCHEMA_VERSION) {
      config = migrateConfig(config);
    }
  } else {
    return { valid: false, config: null, error: 'Invalid schemaVersion: must be a number' };
  }

  // Ensure workspaces array is populated
  if (!Array.isArray(config.workspaces) || config.workspaces.length === 0) {
    if (config.profiles && typeof config.profiles === 'object' && Object.keys(config.profiles).length > 0) {
      config = migrateV1ToV2(config);
      if (config.schemaVersion < CURRENT_SCHEMA_VERSION) {
        config = migrateConfig(config);
      }
    } else {
      return { valid: false, config: null, error: 'Configuration has no workspaces or profiles defined' };
    }
  }

  // Strip dangerous prototype pollution properties after migration
  for (const dangerousKey of dangerousKeys) {
    if (Object.prototype.hasOwnProperty.call(config, dangerousKey)) {
      delete config[dangerousKey];
    }
    if (config.profiles && Object.prototype.hasOwnProperty.call(config.profiles, dangerousKey)) {
      delete config.profiles[dangerousKey];
    }
  }

  // Validate workspaces, pages, and buttons
  const validatedWorkspaces = [];
  const seenWorkspaceIds = new Set();

  for (let wIdx = 0; wIdx < config.workspaces.length; wIdx++) {
    const rawWs = config.workspaces[wIdx];
    const wsDefaultId = `workspace-${wIdx + 1}`;
    const wsValidation = validateWorkspace(rawWs, { repair, defaultId: wsDefaultId });

    if (!repair && !wsValidation.valid) {
      return { valid: false, config: null, error: wsValidation.error };
    }

    const ws = wsValidation.workspace;
    if (seenWorkspaceIds.has(ws.id)) {
      if (!repair) {
        return { valid: false, config: null, error: `Duplicate workspace id "${ws.id}"` };
      }
      emitWarning(`[Arya Dock Warning] Duplicate workspace id "${ws.id}". Reassigning to "${ws.id}-${wIdx}".`);
      ws.id = `${ws.id}-${wIdx}`;
    }
    seenWorkspaceIds.add(ws.id);

    // Validate pages
    if (!Array.isArray(ws.pages) || ws.pages.length === 0) {
      if (!repair) {
        return { valid: false, config: null, error: `Workspace "${ws.id}" has no valid pages` };
      }
      emitWarning(`[Arya Dock Warning] Workspace "${ws.id}" has no valid pages. Resetting to default page.`);
      ws.pages = [{ id: 'page-1', pageNumber: 1, name: 'Page 1', kind: 'keypad', buttons: [] }];
    }

    const seenPageIds = new Set();
    let homePageCount = 0;
    for (let pIdx = 0; pIdx < ws.pages.length; pIdx++) {
      const page = ws.pages[pIdx];
      if (!page || typeof page !== 'object' || Array.isArray(page)) {
        if (!repair) {
          return { valid: false, config: null, error: `Invalid page at index ${pIdx} in workspace "${ws.id}"` };
        }
        emitWarning(`[Arya Dock Warning] Invalid page at index ${pIdx} in workspace "${ws.id}". Resetting.`);
        const resetId = generatePageId(`page-${pIdx + 1}`, seenPageIds);
        seenPageIds.add(resetId);
        ws.pages[pIdx] = { id: resetId, pageNumber: pIdx + 1, name: `Page ${pIdx + 1}`, kind: 'keypad', buttons: [] };
        continue;
      }
      if (typeof page.pageNumber !== 'number') {
        if (!repair) {
          return { valid: false, config: null, error: `Page at index ${pIdx} in workspace "${ws.id}" must have numeric pageNumber` };
        }
        page.pageNumber = pIdx + 1;
      }
      if (typeof page.name !== 'string') {
        if (!repair) {
          return { valid: false, config: null, error: `Page ${page.pageNumber} in workspace "${ws.id}" must have string name` };
        }
        page.name = `Page ${pIdx + 1}`;
      }

      // Page kind (schema v3): legacy pages without kind default to keypad
      const rawKind = page.kind;
      let kind;
      if (rawKind === 'canvas' || (rawKind === undefined && Array.isArray(page.widgets) && !Array.isArray(page.buttons))) {
        kind = 'canvas';
      } else if (rawKind === undefined || rawKind === 'keypad') {
        kind = 'keypad';
      } else {
        if (!repair) {
          return { valid: false, config: null, error: `Page ${page.pageNumber} in workspace "${ws.id}" has invalid kind "${String(rawKind)}"` };
        }
        kind = Array.isArray(page.widgets) && !Array.isArray(page.buttons) ? 'canvas' : 'keypad';
        emitWarning(`[Arya Dock Warning] Page ${page.pageNumber} in workspace "${ws.id}" had invalid kind. Repaired to "${kind}".`);
      }

      // Stable unique page id
      let pageId = '';
      if (typeof page.id === 'string' && PAGE_ID_RE.test(page.id)) {
        pageId = page.id;
      } else if (!repair) {
        return { valid: false, config: null, error: `Page ${page.pageNumber} in workspace "${ws.id}" must have a valid id (lowercase letters, digits, '-' or '_')` };
      } else {
        pageId = generatePageId(page.name || `page-${page.pageNumber}`, seenPageIds);
        emitWarning(`[Arya Dock Warning] Page ${page.pageNumber} in workspace "${ws.id}" was assigned id "${pageId}".`);
      }
      if (seenPageIds.has(pageId)) {
        if (!repair) {
          return { valid: false, config: null, error: `Duplicate page id "${pageId}" in workspace "${ws.id}"` };
        }
        const previousId = pageId;
        pageId = generatePageId(pageId, seenPageIds);
        emitWarning(`[Arya Dock Warning] Duplicate page id "${previousId}" in workspace "${ws.id}". Reassigned to "${pageId}".`);
      }
      seenPageIds.add(pageId);

      if (kind === 'canvas') {
        const canvasRes = validateCanvasPage({ ...page, id: pageId }, {
          repair,
          pageIndex: pIdx,
          pageNumber: page.pageNumber,
          defaultId: pageId,
          seenIds: new Set()
        });
        if (!canvasRes.valid) {
          return { valid: false, config: null, error: `Invalid canvas page in workspace "${ws.id}": ${canvasRes.error}` };
        }
        if (Array.isArray(canvasRes.warnings)) {
          for (const wMsg of canvasRes.warnings) {
            emitWarning(`[Arya Dock Warning] ${wMsg}`);
          }
        }
        if (canvasRes.page.home) {
          homePageCount++;
          if (homePageCount > 1) {
            if (!repair) {
              return { valid: false, config: null, error: `Workspace "${ws.id}" has more than one home page` };
            }
            canvasRes.page.home = false;
            emitWarning(`[Arya Dock Warning] Workspace "${ws.id}" has multiple home pages; cleared home on page "${pageId}".`);
          }
        }
        ws.pages[pIdx] = canvasRes.page;
        continue;
      }

      page.id = pageId;
      page.kind = 'keypad';

      if (!Array.isArray(page.buttons)) {
        if (!repair) {
          return { valid: false, config: null, error: `Page ${page.pageNumber} in workspace "${ws.id}" buttons must be an array` };
        }
        page.buttons = [];
      }

      if (page.buttons.length > MAX_BUTTONS_PER_PAGE) {
        if (!repair) {
          return { valid: false, config: null, error: `Profile "${ws.id}", page ${page.pageNumber} has ${page.buttons.length} buttons, capped to maximum ${MAX_BUTTONS_PER_PAGE}.` };
        }
        emitWarning(`[Arya Dock Warning] Profile "${ws.id}", page ${page.pageNumber} has ${page.buttons.length} buttons, capped to maximum ${MAX_BUTTONS_PER_PAGE}.`);
        page.buttons = page.buttons.slice(0, MAX_BUTTONS_PER_PAGE);
      }

      const seenIds = new Set();
      let nextAvailableId = 0;
      for (let bIdx = 0; bIdx < page.buttons.length; bIdx++) {
        while (seenIds.has(nextAvailableId)) {
          nextAvailableId++;
        }
        const rawBtn = page.buttons[bIdx];

        if (!repair) {
          const strictCheck = validateButton(rawBtn, {
            isUpdate: false,
            repair: false,
            defaultId: nextAvailableId
          });
          if (!strictCheck.valid) {
            return { valid: false, config: null, error: `Invalid button on page ${page.pageNumber} of workspace "${ws.id}": ${strictCheck.error}` };
          }
          if (rawBtn && rawBtn.id !== undefined && seenIds.has(rawBtn.id)) {
            return { valid: false, config: null, error: `Duplicate button id ${rawBtn.id} on page ${page.pageNumber} of workspace "${ws.id}"` };
          }
          seenIds.add(rawBtn.id !== undefined ? rawBtn.id : nextAvailableId);
        } else {
          // Strict validation check to detect issues and surface clear diagnostic messages
          const strictCheck = validateButton(rawBtn, {
            isUpdate: false,
            repair: false,
            defaultId: nextAvailableId
          });

          const isDuplicateId = rawBtn && typeof rawBtn === 'object' && rawBtn.id !== undefined && seenIds.has(rawBtn.id);

          if (!strictCheck.valid || isDuplicateId) {
            const reason = !strictCheck.valid
              ? strictCheck.error
              : `Duplicate button id ${rawBtn.id}`;
            const tileId = (rawBtn && typeof rawBtn === 'object' && rawBtn.id !== undefined)
              ? rawBtn.id
              : bIdx;
            const warnMsg = `[Arya Dock Warning] Invalid button in profile "${ws.id}", page ${page.pageNumber}, tile ${bIdx} (id: ${tileId}): ${reason}. Repaired to safe default.`;
            emitWarning(warnMsg);
          }

          const validation = validateButton(rawBtn, { repair: true, defaultId: nextAvailableId });
          const btn = validation.button;
          if (seenIds.has(btn.id)) {
            btn.id = nextAvailableId;
          }
          seenIds.add(btn.id);
          page.buttons[bIdx] = btn;
        }
      }
      ws.pages[pIdx] = page;
    }

    validatedWorkspaces.push(ws);
  }

  config.workspaces = validatedWorkspaces;

  // Global appearance (schema v3)
  const appearanceRes = validateAppearance(config.appearance, { repair });
  if (!appearanceRes.valid) {
    return { valid: false, config: null, error: appearanceRes.error };
  }
  config.appearance = appearanceRes.value;

  // Ensure activeWorkspaceId points to a valid workspace
  if (!config.activeWorkspaceId || !config.workspaces.some(w => w.id === config.activeWorkspaceId)) {
    config.activeWorkspaceId = config.workspaces[0].id;
  }
  config.activeProfile = config.activeWorkspaceId;

  // Synchronize profiles dictionary for backwards compatibility
  const syncedProfiles = {};
  for (const ws of config.workspaces) {
    syncedProfiles[ws.id] = {
      name: ws.name,
      icon: ws.icon,
      segregation: ws.segregation || { enabled: false },
      pages: ws.pages,
      origin: ws.origin,
      match: ws.match
    };
  }
  config.profiles = syncedProfiles;

  // Onboarding completion flag
  if (config.onboardingCompleted !== undefined) {
    if (typeof config.onboardingCompleted !== 'boolean') {
      if (repair) {
        config.onboardingCompleted = true;
      } else {
        return { valid: false, config: null, error: 'Configuration onboardingCompleted must be a boolean' };
      }
    }
  } else {
    config.onboardingCompleted = true;
  }

  if (recoveredBackup !== undefined) {
    Object.defineProperty(config, '_recoveredFromBackup', {
      value: recoveredBackup,
      writable: true,
      enumerable: false,
      configurable: true
    });
  }
  if (legacyMigrated !== undefined) {
    Object.defineProperty(config, '_legacyMigrated', {
      value: legacyMigrated,
      writable: true,
      enumerable: false,
      configurable: true
    });
  }

  return { valid: true, config, error: null };
}

/**
 * Load configuration from file, falling back to legacy repo migration or example template.
 * Validates profiles structure and schemaVersion, repairing hand-edited buttons.
 * Emits clear diagnostic warnings for invalid tiles naming profile, page, and tile.
 * Automatically recovers from the newest valid backup if corrupted or truncated.
 * Throws on corrupted JSON when no valid backup exists to prevent silent state destruction.
 */
function loadConfig(configPath = getDefaultConfigPath(), examplePath = DEFAULT_EXAMPLE_PATH, options = {}) {
  const resolvedConfigPath = resolveConfigPath(configPath);
  const resolvedExamplePath = resolveConfigPath(examplePath);

  // If resolvedConfigPath does not exist, check for legacy migration or example copy
  if (!fs.existsSync(resolvedConfigPath)) {
    const legacyPath = options.legacyConfigPath || LEGACY_CONFIG_PATH;
    const shouldMigrate = options.migrateLegacy !== false && fs.existsSync(legacyPath) && path.resolve(resolvedConfigPath) !== path.resolve(legacyPath);
    if (shouldMigrate) {
      const dir = path.dirname(resolvedConfigPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(legacyPath, resolvedConfigPath);
      const logFn = options.logger || console.log;
      if (!options.silent) {
        logFn(`[Arya Dock] Migrated legacy configuration from ${legacyPath} to ${resolvedConfigPath}`);
      }
    } else if (fs.existsSync(resolvedExamplePath)) {
      const dir = path.dirname(resolvedConfigPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(resolvedExamplePath, resolvedConfigPath);
    } else {
      throw new Error(`Configuration file not found at ${resolvedConfigPath} and example template missing at ${resolvedExamplePath}`);
    }
  }

  let raw = '';
  try {
    raw = fs.readFileSync(resolvedConfigPath, 'utf-8');
  } catch (err) {
    throw new Error(`Failed to read configuration file at ${resolvedConfigPath}: ${err.message}`);
  }

  const warnings = [];
  function emitWarning(msg) {
    warnings.push(msg);
    if (typeof options.onWarning === 'function') {
      options.onWarning(msg);
    } else if (typeof options.logger === 'function') {
      options.logger(msg);
    } else if (!options.silent) {
      console.warn(msg);
    }
  }

  let config = null;
  let parseError = null;

  try {
    if (!raw.trim()) {
      throw new Error('Unexpected end of JSON input');
    }
    config = JSON.parse(raw);
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error(`Configuration file at ${resolvedConfigPath} must be a JSON object.`);
    }
    const hasWorkspaces = Array.isArray(config.workspaces) && config.workspaces.length > 0;
    const hasProfiles = config.profiles && typeof config.profiles === 'object' && !Array.isArray(config.profiles) && Object.keys(config.profiles).length > 0;
    if (!hasWorkspaces && !hasProfiles) {
      throw new Error(`Configuration file at ${resolvedConfigPath} has no workspaces or profiles defined.`);
    }
  } catch (err) {
    parseError = err;
  }

  // Corrupted / truncated auto-recovery from newest valid backup
  if (parseError) {
    const backups = getBackups(resolvedConfigPath);
    let recoveredBackupPath = null;
    let recoveredConfig = null;

    for (const b of backups) {
      try {
        const backupRaw = fs.readFileSync(b.path, 'utf-8');
        const candidate = JSON.parse(backupRaw);
        const candHasWs = candidate && Array.isArray(candidate.workspaces) && candidate.workspaces.length > 0;
        const candHasProf = candidate && candidate.profiles && typeof candidate.profiles === 'object' && !Array.isArray(candidate.profiles) && Object.keys(candidate.profiles).length > 0;
        if (candHasWs || candHasProf) {
          recoveredConfig = candidate;
          recoveredBackupPath = b.path;
          break;
        }
      } catch (_) {
        // Backup corrupted, continue trying next backup
      }
    }

    if (recoveredConfig && recoveredBackupPath) {
      const warnMsg = `[Arya Dock] WARNING: Configuration file at ${resolvedConfigPath} is corrupted or truncated (${parseError.message}). Auto-recovering from newest valid backup: ${recoveredBackupPath}`;
      emitWarning(warnMsg);

      if (raw.trim().length > 0) {
        try {
          fs.copyFileSync(resolvedConfigPath, `${resolvedConfigPath}.corrupted.${Date.now()}`);
        } catch (_) {}
      }

      try {
        fs.copyFileSync(recoveredBackupPath, resolvedConfigPath);
      } catch (_) {}

      config = recoveredConfig;
      Object.defineProperty(config, '_recoveredFromBackup', {
        value: recoveredBackupPath,
        writable: true,
        enumerable: false,
        configurable: true
      });
    } else {
      throw new Error(`Failed to parse configuration file at ${resolvedConfigPath}: ${parseError.message}`);
    }
  }

  const validationResult = validateConfig(config, {
    repair: true,
    emitWarning
  });

  if (!validationResult.valid) {
    throw new Error(validationResult.error);
  }

  config = validationResult.config;

  Object.defineProperty(config, '_warnings', {
    value: warnings,
    writable: true,
    enumerable: false,
    configurable: true
  });

  return config;
}

/**
 * Atomically save configuration via temp file and rename.
 * Writes a backup (.bak) on the first save of a migrated legacy config.
 */
/**
 * Atomically save configuration via temp file and rename.
 * Writes a backup (.bak) on the first save of a migrated legacy config.
 * Creates timestamped backups and rotates them up to maxBackups.
 */
function saveConfigAtomic(configPath = getDefaultConfigPath(), configData, options = {}) {
  const resolvedConfigPath = resolveConfigPath(configPath);
  const dir = path.dirname(resolvedConfigPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const maxBackups = (typeof options.maxBackups === 'number' && options.maxBackups >= 0)
    ? options.maxBackups
    : DEFAULT_MAX_BACKUPS;

  // Backup creation on first save of a legacy/migrated config
  let needsBackup = !!(configData && configData._legacyMigrated);
  if (!needsBackup && fs.existsSync(resolvedConfigPath)) {
    try {
      const existingRaw = fs.readFileSync(resolvedConfigPath, 'utf-8');
      const existingJson = JSON.parse(existingRaw);
      if (existingJson && typeof existingJson === 'object' && !Array.isArray(existingJson)) {
        if (typeof existingJson.schemaVersion !== 'number' || existingJson.schemaVersion === 0) {
          needsBackup = true;
        }
      }
    } catch (_) {
      // Ignore unparseable files
    }
  }

  if (needsBackup && fs.existsSync(resolvedConfigPath)) {
    const backupPath = options.backupPath || `${resolvedConfigPath}.bak`;
    fs.copyFileSync(resolvedConfigPath, backupPath);
    if (configData && configData._legacyMigrated) {
      configData._legacyMigrated = false;
    }
  }

  // Create timestamped backup before overwriting existing valid configuration
  if (fs.existsSync(resolvedConfigPath) && options.createBackup !== false && maxBackups > 0) {
    try {
      const existingRaw = fs.readFileSync(resolvedConfigPath, 'utf-8');
      const existingJson = JSON.parse(existingRaw);
      if (existingJson && typeof existingJson === 'object' && !Array.isArray(existingJson) && existingJson.profiles && typeof existingJson.profiles === 'object' && !Array.isArray(existingJson.profiles) && Object.keys(existingJson.profiles).length > 0) {
        saveCounter = (saveCounter + 1) % 100000;
        const timestampedBackupPath = `${resolvedConfigPath}.bak.${Date.now()}-${saveCounter}`;
        fs.copyFileSync(resolvedConfigPath, timestampedBackupPath);
        rotateBackups(resolvedConfigPath, maxBackups);
      }
    } catch (_) {
      // Do not backup unparseable files
    }
  }

  const tmpPath = path.join(dir, `.profiles.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`);

  if (configData && typeof configData === 'object' && !Array.isArray(configData)) {
    if (typeof configData.schemaVersion !== 'number') {
      configData.schemaVersion = CURRENT_SCHEMA_VERSION;
    }
    // Synchronize backwards-compatible profiles if workspaces exist
    if (Array.isArray(configData.workspaces)) {
      if (!configData.activeWorkspaceId && configData.workspaces.length > 0) {
        configData.activeWorkspaceId = configData.workspaces[0].id;
      }
      configData.activeProfile = configData.activeWorkspaceId;
      const syncedProfiles = {};
      const reservedKeys = new Set(['__proto__', 'constructor', 'prototype']);
      for (const ws of configData.workspaces) {
        if (ws && ws.id && !reservedKeys.has(ws.id)) {
          syncedProfiles[ws.id] = {
            name: ws.name,
            icon: ws.icon,
            segregation: ws.segregation || { enabled: false },
            pages: ws.pages,
            origin: ws.origin,
            match: ws.match
          };
        }
      }
      configData.profiles = syncedProfiles;
    }
  }

  const serialized = JSON.stringify(configData, null, 2);
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    fs.renameSync(tmpPath, resolvedConfigPath);
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
    throw err;
  }
}

module.exports = {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_EXAMPLE_PATH,
  LEGACY_CONFIG_PATH,
  LEGACY_AUTH_PATH,
  MAX_BUTTONS_PER_PAGE,
  getDefaultUserConfigDir,
  getDefaultConfigPath,
  migrateLegacyConfigAndAuth,
  getBackups,
  rotateBackups,
  resolveConfigPath,
  resolveWorkingDir,
  validateButton,
  validateWorkspace,
  countGraphemes,
  generateSafeWorkspaceId,
  generateSafeFolderId,
  migrateV0ToV1,
  migrateV1ToV2,
  migrateV2ToV3,
  migrateConfig,
  validateConfig,
  loadConfig,
  saveConfigAtomic
};

Object.defineProperty(module.exports, 'DEFAULT_CONFIG_PATH', {
  get: () => getDefaultConfigPath(),
  enumerable: true
});
