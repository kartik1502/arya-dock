const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { resolveWorkingDir } = require('./config');
const platform = require('../platform');

function getDefaultShell() {
  return platform.getActivePlatform().getDefaultShell();
}

function getDefaultTerminal() {
  return platform.getActivePlatform().getDefaultTerminal();
}

/**
 * Safely quote a string for POSIX shell single quotes: 'foo'\''bar'
 */
function quoteForShell(str) {
  if (!str) return "''";
  return "'" + String(str).replace(/\0/g, '').replace(/'/g, "'\\''") + "'";
}

/**
 * Determine shell family from executable path without relying on OS globals.
 */
function getShellFlavor(shellPath) {
  const base = path.basename(String(shellPath || '').replace(/\\/g, '/')).replace(/\.exe$/i, '').toLowerCase();
  if (base === 'pwsh' || base === 'powershell') return 'powershell';
  if (base === 'cmd') return 'cmd';
  return 'posix';
}

function quotePowerShellDotFlags(cmd) {
  if (!cmd || typeof cmd !== 'string') return cmd;
  return cmd.replace(/(^|\s)(-D[A-Za-z0-9_.-]+(?:=[^\s'"]+)?)(?=\s|$)/g, '$1\'$2\'');
}

function buildShellArgs(defaultShell, cmd, { isPureShellLaunch = false, keepOpen = true, interactive = true } = {}) {
  const flavor = getShellFlavor(defaultShell);
  if (flavor === 'powershell') {
    const args = ['-NoLogo', '-NoProfile'];
    if (interactive && keepOpen && !isPureShellLaunch) {
      args.push('-NoExit');
    }
    if (!isPureShellLaunch && cmd) {
      args.push('-Command', quotePowerShellDotFlags(cmd));
    }
    return args;
  }
  if (flavor === 'cmd') {
    if (isPureShellLaunch) return ['/K'];
    return [interactive && keepOpen ? '/K' : '/C', cmd];
  }
  if (isPureShellLaunch) return ['-i', '-l'];
  return ['-i', '-l', '-c', cmd];
}

/**
 * Pure function: build execution command specification { bin, args, options, innerScript, mediaFallback }
 * Handles specific CLI flags for all supported terminal emulators.
 */
function buildActionCommand(button, overrides = {}) {
  if (!button || !button.actionType) return null;

  const defaultShell = overrides.shell || getDefaultShell();
  const shellFlavor = getShellFlavor(defaultShell);
  const shellName = path.basename(defaultShell).replace(/[^\w.-]/g, '');
  const detectedTerm = overrides.terminal || getDefaultTerminal();
  const resolvedDir = resolveWorkingDir(button.workingDir);
  const safeTitle = (button.label || 'Arya Dock').replace(/[\r\n\0]/g, ' ').trim().slice(0, 64) || 'Arya Dock';

  const commonEnv = {
    ...process.env,
    DISABLE_UPDATE_PROMPT: 'true',
    POWERLEVEL9K_INSTANT_PROMPT: 'quiet'
  };

  const hasDir = resolvedDir && (overrides.ignoreDirExists || fs.existsSync(resolvedDir));
  const spawnOpts = {
    cwd: hasDir ? resolvedDir : undefined,
    env: commonEnv,
    detached: true,
    stdio: 'ignore'
  };

  switch (button.actionType) {
    case 'shell': {
      const mode = button.terminalMode || 'background';
      const rawCmd = (button.command || '').trim();
      const isPureShellLaunch = !rawCmd || ['bash', 'zsh', 'sh', '$shell', 'shell', 'terminal', 'powershell', 'pwsh', 'cmd', 'wt'].includes(rawCmd.toLowerCase());
      const activePlat = platform.getActivePlatform();
      const rawTranslated = (!isPureShellLaunch && activePlat && typeof activePlat.translateCommand === 'function')
        ? activePlat.translateCommand(rawCmd)
        : rawCmd;
      const cmd = shellFlavor === 'powershell' ? quotePowerShellDotFlags(rawTranslated) : rawTranslated;

      if (mode === 'background') {
        const shellArgs = buildShellArgs(defaultShell, cmd, { isPureShellLaunch, keepOpen: false, interactive: false });
        // On Windows, detached:true passes DETACHED_PROCESS which breaks Start-Process/.lnk GUI launches.
        const bgOpts = (shellFlavor === 'powershell' || shellFlavor === 'cmd')
          ? { ...spawnOpts, detached: false, windowsHide: true }
          : spawnOpts;
        return {
          bin: defaultShell,
          args: shellArgs,
          options: bgOpts,
          isBackground: true,
          shellBin: defaultShell,
          shellArgs
        };
      }

      // Terminal modes (tab, window, existing)
      const keepOpen = button.keepOpen !== false;
      let innerScript = '';
      let launchArgs;

      if (shellFlavor === 'powershell' || shellFlavor === 'cmd') {
        innerScript = isPureShellLaunch ? '' : cmd;
        launchArgs = buildShellArgs(defaultShell, cmd, { isPureShellLaunch, keepOpen, interactive: true });
      } else {
        if (isPureShellLaunch) {
          innerScript = `exec ${quoteForShell(defaultShell)} -l`;
        } else {
          innerScript = cmd;
          if (keepOpen) {
            innerScript += `; echo ""; echo -e "\\033[1;34m[Arya Dock]\\033[0m Command completed. Session interactive (${shellName})."; exec ${quoteForShell(defaultShell)} -l`;
          }
        }
        launchArgs = ['-i', '-l', '-c', innerScript];
      }

      const fallbackShellArgs = buildShellArgs(defaultShell, cmd, { isPureShellLaunch: false, keepOpen: false, interactive: false });

      const termName = (detectedTerm.name || '').toLowerCase();
      const bin = detectedTerm.path || detectedTerm.name || 'xterm';
      let terminalBin = bin;
      let terminalSpawnOpts = spawnOpts;
      const terminalArgs = [];

      if (termName === 'wt') {
        if (mode === 'tab') terminalArgs.push('-w', '0', 'new-tab');
        else if (mode === 'window') terminalArgs.push('-w', 'new');
        else if (mode === 'existing') terminalArgs.push('-w', '0');
        terminalArgs.push('--title', safeTitle);
        if (hasDir) terminalArgs.push('-d', resolvedDir);
        terminalArgs.push('--', defaultShell, ...launchArgs);
      } else if (termName === 'powershell' || termName === 'pwsh') {
        // Standalone console hosts spawned with detached:true inherit DETACHED_PROCESS
        // on Windows and show no window. Use Start-Process to open a visible console window.
        const innerArgs = ['-NoLogo', '-NoProfile'];
        if (keepOpen && !isPureShellLaunch) innerArgs.push('-NoExit');
        if (!isPureShellLaunch && cmd) {
          const encoded = Buffer.from(cmd, 'utf16le').toString('base64');
          innerArgs.push('-EncodedCommand', encoded);
        }
        const escapedBin = String(bin).replace(/'/g, "''");
        const argListLiteral = innerArgs.map(a => `'${String(a).replace(/'/g, "''")}'`).join(',');
        let launcherScript = `Start-Process -FilePath '${escapedBin}' -ArgumentList @(${argListLiteral})`;
        if (hasDir) {
          launcherScript += ` -WorkingDirectory '${String(resolvedDir).replace(/'/g, "''")}'`;
        }
        terminalArgs.push('-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', launcherScript);
        terminalSpawnOpts = { ...spawnOpts, windowsHide: true };
      } else if (termName === 'cmd') {
        const innerCmdArgs = isPureShellLaunch ? ['/K'] : [keepOpen ? '/K' : '/C', cmd];
        const escapedBin = String(bin).replace(/'/g, "''");
        const argListLiteral = innerCmdArgs.map(a => `'${String(a).replace(/'/g, "''")}'`).join(',');
        let launcherScript = `Start-Process -FilePath '${escapedBin}' -ArgumentList @(${argListLiteral})`;
        if (hasDir) {
          launcherScript += ` -WorkingDirectory '${String(resolvedDir).replace(/'/g, "''")}'`;
        }
        terminalBin = 'powershell.exe';
        terminalArgs.push('-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', launcherScript);
        terminalSpawnOpts = { ...spawnOpts, windowsHide: true };
      } else if (termName === 'ptyxis') {
        if (mode === 'tab') terminalArgs.push('--tab');
        else if (mode === 'window') terminalArgs.push('--new-window');
        if (hasDir) terminalArgs.push('-d', resolvedDir);
        terminalArgs.push('-T', safeTitle, '--', defaultShell, ...launchArgs);
      } else if (termName === 'gnome-terminal') {
        if (mode === 'tab') terminalArgs.push('--tab');
        else if (mode === 'window') terminalArgs.push('--window');
        terminalArgs.push(`--title=${safeTitle}`);
        if (hasDir) terminalArgs.push(`--working-directory=${resolvedDir}`);
        terminalArgs.push('--', defaultShell, ...launchArgs);
      } else if (termName === 'konsole') {
        if (mode === 'tab') terminalArgs.push('--new-tab');
        if (hasDir) terminalArgs.push('--workdir', resolvedDir);
        terminalArgs.push('-e', defaultShell, ...launchArgs);
      } else if (termName === 'alacritty') {
        terminalArgs.push('--title', safeTitle);
        if (hasDir) terminalArgs.push('--working-directory', resolvedDir);
        terminalArgs.push('-e', defaultShell, ...launchArgs);
      } else if (termName === 'kitty') {
        terminalArgs.push('-T', safeTitle);
        if (hasDir) terminalArgs.push('--directory', resolvedDir);
        terminalArgs.push(defaultShell, ...launchArgs);
      } else if (termName === 'wezterm') {
        terminalArgs.push('start');
        if (hasDir) terminalArgs.push('--cwd', resolvedDir);
        terminalArgs.push('--', defaultShell, ...launchArgs);
      } else if (termName === 'xfce4-terminal') {
        if (mode === 'tab') terminalArgs.push('--tab');
        else if (mode === 'window') terminalArgs.push('--window');
        terminalArgs.push(`--title=${safeTitle}`);
        if (hasDir) terminalArgs.push(`--working-directory=${resolvedDir}`);
        terminalArgs.push('-x', defaultShell, ...launchArgs);
      } else if (termName === 'foot') {
        terminalArgs.push('-T', safeTitle);
        if (hasDir) terminalArgs.push('-D', resolvedDir);
        terminalArgs.push(defaultShell, ...launchArgs);
      } else if (termName === 'xterm') {
        terminalArgs.push('-T', safeTitle);
        terminalArgs.push('-e', defaultShell, ...launchArgs);
      } else {
        // Generic fallback for any other terminal emulator
        terminalArgs.push('-T', safeTitle);
        terminalArgs.push('-e', defaultShell, ...launchArgs);
      }

      return {
        bin: terminalBin,
        args: terminalArgs,
        options: terminalSpawnOpts,
        innerScript,
        rawCommand: isPureShellLaunch ? '' : cmd,
        fallbackShellArgs,
        isTerminal: true,
        terminalBin,
        terminalArgs
      };
    }

    case 'media': {
      const action = button.mediaAction;
      const mediaCmd = platform.getActivePlatform().getMediaCommand(action);

      if (action && mediaCmd) {
        return {
          bin: mediaCmd.bin,
          args: mediaCmd.args,
          options: mediaCmd.options || { stdio: 'ignore', detached: true },
          mediaFallback: action,
          isMedia: true,
          mediaBin: mediaCmd.bin,
          mediaArgs: mediaCmd.args
        };
      } else if (button.command) {
        const shellArgs = buildShellArgs(defaultShell, button.command, { isPureShellLaunch: false, keepOpen: false, interactive: false });
        return {
          bin: defaultShell,
          args: shellArgs,
          options: spawnOpts,
          isBackground: true,
          shellBin: defaultShell,
          shellArgs
        };
      }
      return null;
    }

    case 'url': {
      if (!button.url) return null;
      try {
        const parsed = new URL(button.url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          console.error(`[Arya Dock] Rejected URL with unsafe protocol: ${parsed.protocol}`);
          return null;
        }
        const urlCmd = platform.getActivePlatform().getUrlCommand(parsed.href);
        if (!urlCmd) return null;
        return {
          bin: urlCmd.bin,
          args: urlCmd.args,
          options: urlCmd.options || { stdio: 'ignore', detached: true },
          isUrl: true,
          urlBin: urlCmd.bin,
          urlArgs: urlCmd.args
        };
      } catch (err) {
        console.error(`[Arya Dock] Invalid URL dispatch attempt: ${button.url}`);
        return null;
      }
    }

    default:
      return null;
  }
}

/**
 * Execute an action using spawn with argument arrays for safe execution.
 */
function executeAction(button) {
  if (!button || !button.actionType) return;

  const defaultShell = getDefaultShell();
  const shellName = path.basename(defaultShell);
  const resolvedDir = resolveWorkingDir(button.workingDir);
  console.log(`[Arya Dock] Triggered Button [${button.id}] '${button.label}': ${button.actionType} (${button.terminalMode || 'background'})${resolvedDir ? ` in ${resolvedDir}` : ''} via ${shellName}`);

  const actionCmd = buildActionCommand(button);
  if (!actionCmd || !actionCmd.bin) return;

  try {
    let child;
    if (actionCmd.isTerminal) {
      // Direct invocation of terminal emulator binary (GUI application, not a shell)
      child = spawn(actionCmd.terminalBin, actionCmd.terminalArgs, actionCmd.options);
    } else if (actionCmd.isBackground) {
      // Direct background shell invocation with separate argument array
      child = spawn(actionCmd.shellBin, actionCmd.shellArgs, actionCmd.options);
    } else if (actionCmd.isMedia && actionCmd.mediaBin && actionCmd.mediaArgs) {
      // Direct media controller tool invocation via platform adapter
      child = spawn(actionCmd.mediaBin, actionCmd.mediaArgs, actionCmd.options);
    } else if (actionCmd.isUrl && actionCmd.urlBin && actionCmd.urlArgs) {
      // Direct URL opener invocation via platform adapter
      child = spawn(actionCmd.urlBin, actionCmd.urlArgs, actionCmd.options);
    } else {
      return;
    }
    child.on('error', (err) => {
      console.error(`[Execution Error] ${err.message}`);
      if (actionCmd.rawCommand) {
        console.warn('[Arya Dock] Attempting fallback to background shell');
        const fallbackArgs = actionCmd.fallbackShellArgs || buildShellArgs(defaultShell, actionCmd.rawCommand, { isPureShellLaunch: false, keepOpen: false, interactive: false });
        // codeql[js/shell-command-injection-from-environment, js/shell-command-constructed-from-input] Fallback execution for user shell command
        const fallback = spawn(defaultShell, fallbackArgs, actionCmd.options);
        fallback.on('error', (e) => console.error(`[Fallback Spawn Error] ${e.message}`));
        fallback.unref();
      } else if (actionCmd.mediaFallback) {
        const plat = platform.getActivePlatform();
        const fallbackCmd = typeof plat.getMediaFallbackCommand === 'function'
          ? plat.getMediaFallbackCommand(actionCmd.mediaFallback)
          : null;
        if (fallbackCmd && fallbackCmd.bin) {
          const fb = spawn(fallbackCmd.bin, fallbackCmd.args, fallbackCmd.options || { stdio: 'ignore', detached: true });
          fb.on('error', (e) => console.error(`[Media Fallback Error] ${e.message}`));
          fb.unref();
        }
      }
    });
    child.unref();
  } catch (err) {
    console.error(`[Terminal Spawn Exception] ${err.message}`);
  }
}

module.exports = {
  getDefaultShell,
  getDefaultTerminal,
  quoteForShell,
  buildActionCommand,
  executeAction
};
