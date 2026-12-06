const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(ROOT, 'mathcase', 'connect', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(ROOT, 'mathcase', 'connect', 'connect.js'), 'utf8');
const home = fs.readFileSync(path.join(ROOT, 'mathcase', 'index.html'), 'utf8');

test('connect page exposes the evidence-backed setup guide', () => {
  for (const required of [
    'https://mathcase-mcp.onrender.com/mcp',
    'https://mathcase-mcp.onrender.com/healthz',
    'Copy address',
    'Use MathCase to check whether 91 is prime',
    '1634bfe0d863c0d6ba9141f611246316cfea21f9731f06e65a32e3d6da7f6b9e',
    'Claude',
    'Codex',
    'Gemini CLI',
    'Claude Code',
    'ChatGPT',
    'Gemini web, Grok, Kiro, Antigravity',
    'Tested live',
    'Not yet tested',
  ]) {
    assert.ok(page.includes(required), `missing ${required}`);
  }
  assert.match(page, /<button[^>]*id="copy-mcp-address"[^>]*type="button"|<button[^>]*type="button"[^>]*id="copy-mcp-address"/);
  assert.match(page, /id="copy-status"[^>]*role="status"/);
});

test('copy control is local-only and makes no server request', () => {
  assert.match(script, /navigator\.clipboard/);
  assert.doesNotMatch(script, /\bfetch\s*\(/);
  assert.doesNotMatch(script, /XMLHttpRequest|EventSource/);
  assert.match(page, /This page does not call the server for you/);
});

test('home header and hero link to the static guide', () => {
  assert.ok(home.includes('href="/mathcase/connect/">Add to chat</a>'));
  assert.ok(home.includes('href="connect/">Add MathCase to your chat</a>'));
});

