'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, execFileSync, spawn } = require('child_process');
const hostCollectors = require('../lib/collectors/host');

let cachedShell = null;
let cachedTerminal = null;

function isSafeAbsolutePath(p) {
  return Boolean(p && typeof p === 'string' && path.isAbsolute(p) && !p.includes('..') && !/[\x00-\x1f\x7f]/.test(p));
}

function findInPath(binName) {
  if (!binName || typeof binName !== 'string' || !/^[\w.-]+$/.test(binName)) return null;
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter);
  const hasExt = path.extname(binName) !== '';
  const rawExts = (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean);
  const candidates = hasExt ? [binName] : [binName, ...rawExts.map(ext => binName + ext.toLowerCase()), ...rawExts.map(ext => binName + ext)];

  for (const dir of dirs) {
    if (!dir || !path.isAbsolute(dir) || dir.includes('..')) continue;
    for (const candidate of candidates) {
      const full = path.join(dir, candidate);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          return full;
        }
      } catch (e) {}
    }
  }

  // Fallback to where.exe to detect Windows App Execution Aliases (e.g. WindowsApps\wt.exe)
  // where fs.existsSync/fs.statSync return false or EACCES in Node.js.
  try {
    const whereBin = path.join(getSystemRoot(), 'System32', 'where.exe');
    const out = execFileSync(whereBin, [binName], {
      encoding: 'utf8',
      timeout: 1500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const first = out.split(/\r?\n/).map(l => l.trim()).find(Boolean);
    if (first && isSafeAbsolutePath(first)) {
      return first;
    }
  } catch (e) {}

  return null;
}

function getSystemRoot() {
  return process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
}

function getPowerShellPath() {
  const fromPath = findInPath('pwsh.exe') || findInPath('powershell.exe');
  if (fromPath) return fromPath;
  const defaultPs = path.join(getSystemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  if (fs.existsSync(defaultPs)) return defaultPs;
  return 'powershell.exe';
}

function getCmdPath() {
  if (isSafeAbsolutePath(process.env.ComSpec)) {
    try {
      if (fs.existsSync(process.env.ComSpec)) return process.env.ComSpec;
    } catch (e) {}
  }
  const fromPath = findInPath('cmd.exe');
  if (fromPath) return fromPath;
  return path.join(getSystemRoot(), 'System32', 'cmd.exe');
}

function detectShell() {
  const envShell = process.env.SHELL;
  if (isSafeAbsolutePath(envShell)) {
    try {
      if (fs.existsSync(envShell)) return envShell;
    } catch (e) {}
  }
  const pwsh = findInPath('pwsh.exe');
  if (pwsh) return pwsh;
  const powershell = findInPath('powershell.exe');
  if (powershell) return powershell;
  const defaultPs = path.join(getSystemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    if (fs.existsSync(defaultPs)) return defaultPs;
  } catch (e) {}
  return getCmdPath();
}

function normalizeTerminalName(binPath) {
  const base = path.basename(binPath, path.extname(binPath)).toLowerCase();
  if (base === 'wezterm-gui') return 'wezterm';
  return base;
}

function detectTerminal() {
  const envTerm = process.env.TERMINAL;
  if (envTerm && typeof envTerm === 'string' && !envTerm.includes('..') && !/[\x00-\x1f\x7f]/.test(envTerm)) {
    const resolved = findInPath(envTerm) || (isSafeAbsolutePath(envTerm) && fs.existsSync(envTerm) ? envTerm : null);
    if (resolved) {
      return { name: normalizeTerminalName(resolved), path: resolved };
    }
  }

  const candidates = [
    { bin: 'wt.exe', name: 'wt' },
    { bin: 'wezterm-gui.exe', name: 'wezterm' },
    { bin: 'wezterm.exe', name: 'wezterm' },
    { bin: 'alacritty.exe', name: 'alacritty' },
    { bin: 'pwsh.exe', name: 'pwsh' },
    { bin: 'powershell.exe', name: 'powershell' },
    { bin: 'cmd.exe', name: 'cmd' }
  ];

  for (const candidate of candidates) {
    const found = findInPath(candidate.bin);
    if (found) {
      return { name: candidate.name, path: found };
    }
  }

  const fallbackPs = path.join(getSystemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  if (fs.existsSync(fallbackPs)) {
    return { name: 'powershell', path: fallbackPs };
  }
  return { name: 'cmd', path: getCmdPath() };
}

// Virtual key codes for WScript.Shell SendKeys
const mediaKeyScripts = {
  play_pause: '(New-Object -ComObject WScript.Shell).SendKeys([char]179)',
  next: '(New-Object -ComObject WScript.Shell).SendKeys([char]176)',
  prev: '(New-Object -ComObject WScript.Shell).SendKeys([char]177)',
  vol_up: '$w = New-Object -ComObject WScript.Shell; $w.SendKeys([char]175); $w.SendKeys([char]175)',
  vol_down: '$w = New-Object -ComObject WScript.Shell; $w.SendKeys([char]174); $w.SendKeys([char]174)',
  mute: '(New-Object -ComObject WScript.Shell).SendKeys([char]173)'
};

const ACTIVE_WINDOW_PS_TYPE = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class AryaWin32 {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
"@ -ErrorAction SilentlyContinue
`;

function getActiveWindow() {
  return new Promise((resolve) => {
    const psBin = getPowerShellPath();
    const script = `${ACTIVE_WINDOW_PS_TYPE}
$h = [AryaWin32]::GetForegroundWindow()
if ($h -ne [IntPtr]::Zero) {
  [uint32]$pidOut = 0
  [void][AryaWin32]::GetWindowThreadProcessId($h, [ref]$pidOut)
  if ($pidOut -gt 0) {
    $p = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName) { Write-Output $p.ProcessName }
  }
}`;

    execFile(psBin, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], {
      timeout: 3000,
      windowsHide: true
    }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const appId = stdout.trim().split(/\r?\n/)[0]?.trim();
      if (!appId) return resolve(null);
      return resolve({ appId, wmClass: appId });
    });
  });
}

function createActiveWindowStream(onChange, onError) {
  let stopped = false;
  let psProcess = null;
  let lastEmittedAppId = null;

  const psBin = getPowerShellPath();
  const loopScript = `${ACTIVE_WINDOW_PS_TYPE}
$last = ""
while ($true) {
  try {
    $h = [AryaWin32]::GetForegroundWindow()
    if ($h -ne [IntPtr]::Zero) {
      [uint32]$pidOut = 0
      [void][AryaWin32]::GetWindowThreadProcessId($h, [ref]$pidOut)
      if ($pidOut -gt 0) {
        $p = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
        if ($p -and $p.ProcessName -and $p.ProcessName -ne $last) {
          $last = $p.ProcessName
          [Console]::Out.WriteLine($last)
          [Console]::Out.Flush()
        }
      }
    }
  } catch {}
  Start-Sleep -Milliseconds 500
}`;

  try {
    psProcess = spawn(psBin, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', loopScript], {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    });

    let buffer = '';
    psProcess.stdout.on('data', (chunk) => {
      if (stopped) return;
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        const appId = line.trim();
        if (appId && appId !== lastEmittedAppId) {
          lastEmittedAppId = appId;
          onChange(appId);
        }
      }
    });

    psProcess.on('error', (err) => {
      if (!stopped && typeof onError === 'function') onError(err);
    });

    psProcess.on('exit', () => {
      psProcess = null;
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
  }

  return {
    stop() {
      stopped = true;
      if (psProcess) {
        try { psProcess.kill(); } catch (e) {}
        psProcess = null;
      }
    }
  };
}

function translateCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return cmd;
  const trimmed = cmd.trim();
  if (/^gnome-calculator\b/i.test(trimmed)) return 'calc.exe';
  if (/^nautilus(\s+~|\s+\$HOME)?(\s|$)/i.test(trimmed)) return 'explorer.exe $HOME';
  if (/^gnome-screenshot\b/i.test(trimmed)) return 'Start-Process ms-screenclip:';
  if (/^loginctl\s+lock-session\b/i.test(trimmed)) return 'rundll32.exe user32.dll,LockWorkStation';
  if (/^journalctl\b/i.test(trimmed)) return 'Get-EventLog -LogName Application -Newest 25 | Format-Table TimeGenerated,EntryType,Source,Message -AutoSize';
  if (/^btop\b.*\|\|\s*htop\b/i.test(trimmed)) return 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 20 Name,Id,CPU,WorkingSet | Format-Table -AutoSize';
  if (/^uname\s+-a$/i.test(trimmed)) return 'Get-ComputerInfo | Select-Object OsName,OsVersion,CsName,CsProcessors | Format-List';
  if (/^ptyxis\b/i.test(trimmed)) return 'Start-Process powershell.exe';
  if (/^(google-chrome|brave-browser|firefox)\b/i.test(trimmed)) return 'Start-Process https://www.google.com';
  return cmd;
}

module.exports = {
  name: 'win32',
  isSupported: true,

  getDefaultShell() {
    if (!cachedShell) {
      cachedShell = detectShell();
    }
    return cachedShell;
  },

  getDefaultTerminal() {
    if (!cachedTerminal) {
      cachedTerminal = detectTerminal();
    }
    return cachedTerminal;
  },

  getMediaCommand(action) {
    if (action && Object.prototype.hasOwnProperty.call(mediaKeyScripts, action)) {
      return {
        bin: getPowerShellPath(),
        args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', mediaKeyScripts[action]],
        options: { stdio: 'ignore', detached: true, windowsHide: true },
        mediaFallback: action
      };
    }
    return null;
  },

  getMediaFallbackCommand(/* action */) {
    return null;
  },

  getUrlCommand(url) {
    return {
      bin: 'rundll32.exe',
      args: ['url.dll,FileProtocolHandler', url],
      options: { stdio: 'ignore', detached: true, windowsHide: true }
    };
  },

  getApplicationDirectories() {
    const dirs = [];
    const programData = process.env.ProgramData || 'C:\\ProgramData';
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

    dirs.push(path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
    dirs.push(path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
    return dirs;
  },

  capabilities() {
    const hasPowerShell = Boolean(findInPath('pwsh.exe') || findInPath('powershell.exe') || fs.existsSync(path.join(getSystemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')));
    return {
      activeWindow: hasPowerShell,
      media: hasPowerShell,
      applications: true,
      metrics: true,
      processes: hasPowerShell,
      killProcess: true,
      mediaInfo: false
    };
  },

  collectMetrics() {
    return collectWindowsMetrics();
  },

  getProcesses() {
    return getWindowsProcesses();
  },

  killProcess(pid) {
    return hostCollectors.killProcessSafe(pid);
  },

  getActiveWindow() {
    return getActiveWindow();
  },

  createActiveWindowStream(onChange, onError) {
    return createActiveWindowStream(onChange, onError);
  },

  translateCommand
};


const sampleWinOsMetrics = hostCollectors.createOsMetricsSampler();
let cachedWinDisks = [];
let lastWinDiskAt = 0;

async function collectWindowsMetrics() {
  const base = sampleWinOsMetrics();
  const now = Date.now();
  if (now - lastWinDiskAt > 15000 || cachedWinDisks.length === 0) {
    lastWinDiskAt = now;
    const psBin = getPowerShellPath();
    const script = 'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,Size,FreeSpace | ConvertTo-Json -Compress';
    const raw = await hostCollectors.execFileAsync(psBin, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], { windowsHide: true });
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
        cachedWinDisks = list
          .filter(d => d && d.DeviceID && Number(d.Size) > 0)
          .slice(0, 8)
          .map(d => {
            const totalBytes = Number(d.Size) || 0;
            const availBytes = Number(d.FreeSpace) || 0;
            const usedBytes = Math.max(0, totalBytes - availBytes);
            return {
              mount: String(d.DeviceID).slice(0, 16),
              usedBytes,
              totalBytes,
              availBytes,
              usedPct: totalBytes > 0 ? hostCollectors.round((usedBytes / totalBytes) * 100, 1) : 0
            };
          });
      } catch (_) {}
    }
  }
  return {
    ...base,
    disks: cachedWinDisks,
    network: null
  };
}

async function getWindowsProcesses() {
  const psBin = getPowerShellPath();
  const totalMemBytes = os.totalmem() || 1;
  const script = 'Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 15 Id,ProcessName,CPU,WorkingSet64 | ConvertTo-Json -Compress';
  const raw = await hostCollectors.execFileAsync(psBin, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], { windowsHide: true });
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    return list
      .filter(p => p && Number.isInteger(Number(p.Id)))
      .map(p => ({
        pid: Number(p.Id),
        cpuPct: hostCollectors.round(Math.min(100, Number(p.CPU) || 0), 1),
        memPct: hostCollectors.round(((Number(p.WorkingSet64) || 0) / totalMemBytes) * 100, 1),
        name: String(p.ProcessName || 'process').slice(0, 64)
      }));
  } catch (_) {
    return [];
  }
}
