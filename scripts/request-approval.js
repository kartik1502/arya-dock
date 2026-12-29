#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { getDefaultAuthPath } = require('../lib/auth');

function parseArgs(argv) {
  const opts = {
    url: process.env.ARYA_DOCK_URL || 'http://127.0.0.1:3333',
    token: process.env.ARYA_PAIRING_TOKEN || '',
    editorKey: process.env.ARYA_EDITOR_KEY || '',
    agent: 'AI Agent',
    title: 'Approval Required',
    command: '',
    description: '',
    risk: 'medium',
    timeoutMs: 120000
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--url' && next) { opts.url = next; i++; }
    else if (arg === '--token' && next) { opts.token = next; i++; }
    else if (arg === '--editor-key' && next) { opts.editorKey = next; i++; }
    else if (arg === '--agent' && next) { opts.agent = next; i++; }
    else if (arg === '--title' && next) { opts.title = next; i++; }
    else if (arg === '--command' && next) { opts.command = next; i++; }
    else if (arg === '--description' && next) { opts.description = next; i++; }
    else if (arg === '--risk' && next) { opts.risk = next; i++; }
    else if (arg === '--timeout' && next) {
      const parsed = Number.parseInt(next, 10);
      if (!Number.isNaN(parsed) && parsed > 0) opts.timeoutMs = parsed;
      i++;
    }
  }
  return opts;
}

function loadAuthCredentials(authPath = getDefaultAuthPath()) {
  try {
    if (!fs.existsSync(authPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    return {
      pairingToken: typeof parsed.pairingToken === 'string' ? parsed.pairingToken : '',
      editorKey: typeof parsed.editorKey === 'string' ? parsed.editorKey : ''
    };
  } catch (_) {
    return {};
  }
}

function postApproval(opts) {
  return new Promise((resolve, reject) => {
    const base = new URL('/api/approvals', opts.url);
    const client = base.protocol === 'https:' ? https : http;
    const creds = (!opts.token || !opts.editorKey) ? loadAuthCredentials() : {};
    const token = opts.token || creds.pairingToken || '';
    const editorKey = opts.editorKey || creds.editorKey || '';

    const body = JSON.stringify({
      agent: opts.agent,
      title: opts.title,
      command: opts.command,
      description: opts.description,
      risk: opts.risk,
      timeoutMs: opts.timeoutMs
    });

    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body)
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (editorKey) headers['X-Editor-Key'] = editorKey;

    const req = client.request({
      hostname: base.hostname,
      port: base.port,
      path: base.pathname + base.search,
      method: 'POST',
      headers
    }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          resolve({ statusCode: res.statusCode, data });
        } catch (err) {
          reject(err);
        }
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function exitCodeForStatus(status) {
  if (status === 'approved') return 0;
  if (status === 'denied') return 2;
  return 3;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  try {
    const res = await postApproval(opts);
    process.stdout.write(JSON.stringify(res.data) + '\n');
    if (res.statusCode !== 200) {
      process.exit(3);
    }
    process.exit(exitCodeForStatus(res.data && res.data.status));
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(3);
  }
}

if (require.main === module) {
  void main();
}

module.exports = {
  parseArgs,
  loadAuthCredentials,
  postApproval,
  exitCodeForStatus
};
