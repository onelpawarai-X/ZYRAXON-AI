#!/usr/bin/env node
// Copyright (c) 2026 onelpawarai. All rights reserved.

// Stable entry point for every bundled MCP server. The heavy part of each
// server (Chromium, the Nuphus binary, the vendored Python tree, the desktop
// commander install) is downloaded on first run, so the command written into
// the user's MCP config never has to change: it always points here, and this
// launcher resolves the pack from the tools directory.
//
// Usage: node mcp-launcher.cjs <pack-id> <entry-file> [...server args]

var path = require('path');
var fs = require('fs');
var { spawn } = require('child_process');

function log(message) {
  process.stderr.write('[mcp-launcher] ' + message + '\n');
}

var args = process.argv.slice(2);
var packId = args[0];
var entry = args[1];
var rest = args.slice(2);

if (!packId || !entry) {
  log('usage: mcp-launcher.cjs <pack-id> <entry-file> [...args]');
  process.exit(0);
}

var toolsRoot = process.env.ZYRAXON_TOOLS_PATH || '';
var resourcesRoot = process.env.ZYRAXON_RESOURCES_PATH || __dirname;

// The pack is identified by what it is ("browser"), but it extracts into the
// directory its server expects ("jarvis-browser"). Older configs written by
// this build still pass the short id, so resolve both.
var aliases = { browser: 'jarvis-browser' };
var directoryName = aliases[packId] || packId;

var candidates = [
  toolsRoot ? path.join(toolsRoot, directoryName) : null,
  toolsRoot && directoryName !== packId ? path.join(toolsRoot, packId) : null,
  path.join(resourcesRoot, directoryName),
  directoryName !== packId ? path.join(resourcesRoot, packId) : null,
].filter(Boolean);

var directory = null;
for (var index = 0; index < candidates.length; index++) {
  if (fs.existsSync(path.join(candidates[index], entry))) {
    directory = candidates[index];
    break;
  }
}

if (!directory) {
  // A missing pack is a normal state while it downloads. Exit cleanly with a
  // readable reason so the host shows the server as unavailable instead of
  // logging a crash for every reconnect attempt.
  log('pack "' + packId + '" is not installed yet; open Settings → Tools to download it');
  log('looked in: ' + candidates.join(', '));
  process.exit(0);
}

var env = Object.assign({}, process.env);

// Chromium is extracted beside the browser server, so point Playwright at the
// pack that was actually resolved instead of a per-user cache.
var browsers = path.join(directory, 'browsers');
if (fs.existsSync(browsers)) {
  env.PLAYWRIGHT_BROWSERS_PATH = browsers;
}

// Packaged Electron keeps production dependencies outside the asar so native
// and child-process code can read them. The browser server reuses that copy
// instead of shipping a second Playwright tree in the download.
var unpackedModules = path.join(resourcesRoot, 'app.asar.unpacked', 'node_modules');
if (fs.existsSync(path.join(unpackedModules, '@playwright', 'mcp', 'cli.js'))) {
  env.NODE_PATH = env.NODE_PATH ? unpackedModules + path.delimiter + env.NODE_PATH : unpackedModules;
  env.ZYRAXON_PLAYWRIGHT_MCP = path.join(unpackedModules, '@playwright', 'mcp', 'cli.js');
}

var child = spawn(process.execPath, [path.join(directory, entry)].concat(rest), {
  stdio: 'inherit',
  windowsHide: true,
  env: env,
  cwd: directory,
});

child.on('error', function (error) {
  log('failed to start ' + entry + ': ' + error.message);
  process.exit(1);
});

child.on('exit', function (code, signal) {
  process.exit(signal ? 1 : code || 0);
});

process.on('SIGTERM', function () {
  child.kill();
});
process.on('SIGINT', function () {
  child.kill();
});
