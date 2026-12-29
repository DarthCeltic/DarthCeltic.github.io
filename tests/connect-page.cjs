const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(ROOT, 'mathcase', 'connect', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(ROOT, 'mathcase', 'connect', 'connect.js'), 'utf8');
const home = fs.readFileSync(path.join(ROOT, 'mathcase', 'index.html'), 'utf8');
const portfolio = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const coverage = JSON.parse(fs.readFileSync(path.join(ROOT, 'mathcase', 'coverage-map.json'), 'utf8'));

test('the replay example gives the complete 91 receipt and distinguishes a new check from a stale edit', () => {
  const [, args] = page.match(/<code id="replay-example">([^<]+)<\/code>/);
  const { packet } = JSON.parse(args);
  assert.deepEqual(packet, {
    schema: 'mathcase-integer-factorization-v1',
    case_id: 'integer-primality-factorization',
    input: { n: '91' },
    verdict: 'COMPOSITE',
    factors: [{ prime: '7', exponent: 1 }, { prime: '13', exponent: 1 }],
    receipt_sha256: '1634bfe0d863c0d6ba9141f611246316cfea21f9731f06e65a32e3d6da7f6b9e',
  });
  for (const field of ['mathcase_replay', 'data.receipt', 'RECEIPT_VERIFIED', 'INTEGER_FACTOR_RECEIPT_MISMATCH']) {
    assert.ok(page.includes(field), field);
  }
});

test('connect page exposes the evidence-backed setup guide', () => {
  for (const required of [
    'https://mathcase-mcp.onrender.com/mcp',
    'https://mathcase-mcp.onrender.com/healthz',
    'Copy address',
    'Use MathCase to check whether 91 is prime',
    '1634bfe0d863c0d6ba9141f611246316cfea21f9731f06e65a32e3d6da7f6b9e',
    'Claude',
    'Gemini app',
    'ChatGPT desktop',
    'Codex',
    'Added, not yet working in chat',
    'Connector tested',
    'mathcase_check_case',
    '{"case_id":"integer-primality-factorization","inputs":{"n":"91"}}',
    '88c4a631bd3c',
    '"status":"ok"',
    '4/157',
    'What is 2 + 2?',
    '894e5a10a1ed91898bc6fd0f58e24e5449fc275e55a079f7039586ad68495b02',
  ]) {
    assert.ok(page.includes(required), `missing ${required}`);
  }
  assert.match(page, /<button[^>]*id="copy-mcp-address"[^>]*type="button"|<button[^>]*type="button"[^>]*id="copy-mcp-address"/);
  assert.match(page, /id="copy-status"[^>]*role="status"/);
  assert.doesNotMatch(page, /free host may sleep|free service sleeps|wake the free host/i);
  assert.doesNotMatch(page, /Gemini CLI|Claude Code|Gemini web, Grok, Kiro, Antigravity/);
  assert.match(page, /type <code>@<\/code> and choose MathCase/);
  assert.match(page, /Settings → Plugins → MCPs → Add MCP server/);
  assert.doesNotMatch(page, /Do not describe|Labels reflect only|The handoff (records|cites|points to)|Recheck after a host update/);
  assert.doesNotMatch(page, /f562c2a236f86e342ec83105a62f4769b9f444dd70c920a30a827a237b5a9032/);
  assert.ok(page.includes('“What is 2 + 2?” returns 4.'));
});

test('local downloads and checksums track the same latest release independently of coverage', () => {
  const match = page.match(/<section[^>]+aria-labelledby="bundle-title">([\s\S]+?)<\/section>/);
  assert.ok(match, 'missing local bundle instructions');
  const links = Array.from(match[1].matchAll(/href="([^"]+)"/g), m => m[1]);
  const root = 'https://github.com/DarthCeltic/MathCase';
  assert.deepEqual(links, [
    root + '/blob/main/docs/mathcase-mcp-fractions.md#download-a-local-mcp-bundle',
    root + '/releases/latest/download/mathcase-fractions.mcpb',
    root + '/releases/latest/download/SHA256SUMS',
    root + '/releases/latest',
  ]);
  assert.doesNotMatch(match[1], /\d+\.\d+\.\d+/);
});

test('the example includes a changed input and a route to worked mathematics', () => {
  assert.ok(page.includes('change 91 to 97'));
  assert.ok(page.includes('https://github.com/DarthCeltic/MathCase/blob/main/docs/check-and-repair.md'));
});

test('copy control is local-only and makes no server request', () => {
  assert.match(script, /navigator\.clipboard/);
  assert.match(script, /function legacyCopy/);
  assert.match(script, /if \(!legacyCopy\(value\)\) throw error/);
  assert.doesNotMatch(script, /\bfetch\s*\(/);
  assert.doesNotMatch(script, /XMLHttpRequest|EventSource/);
  assert.match(page, /This page does not call the server for you/);
});

test('home header and hero link to the static guide', () => {
  assert.ok(home.includes('href="/mathcase/connect/">Add to chat</a>'));
  assert.ok(home.includes('href="connect/">Add MathCase to your chat</a>'));
  assert.ok(portfolio.includes('href="/mathcase/connect/">Add MathCase to your chat</a>'));
});

test('portfolio root advertises the MathCase connector icons', () => {
  assert.ok(portfolio.includes('<link rel="icon" href="/mathcase/assets/mathcase-branding-kit/favicon.ico">'));
  assert.ok(portfolio.includes('<link rel="icon" type="image/png" sizes="256x256" href="/mathcase/assets/mathcase-branding-kit/mathcase-icon-256.png">'));
});

test('portfolio MathCase summary is generated from the coverage map', () => {
  const entries = coverage.data.entries;
  const counts = Object.fromEntries(['answers', 'recognised_not_yet_checkable', 'not_yet'].map((state) => [
    state,
    entries.filter((entry) => entry.state === state).length,
  ]));
  const structured = entries.filter((entry) => entry.state === 'checked_structured_not_plain').length;
  const summary = `${entries.length} kinds of math: ${counts.answers} ${counts.answers === 1 ? 'answers' : 'answer'} questions in plain words, ${structured} more ${structured === 1 ? 'checks' : 'check'} a set form through the connector, ${counts.recognised_not_yet_checkable} ${counts.recognised_not_yet_checkable === 1 ? 'is' : 'are'} recognised but need more input, and ${counts.not_yet} ${counts.not_yet === 1 ? 'is' : 'are'} not checked yet`;
  assert.ok(portfolio.includes(`<!-- mathcase-coverage:root-start -->${summary}<!-- mathcase-coverage:root-end -->`));
  assert.doesNotMatch(portfolio, /fraction identity/);
});

test('portfolio summary uses singular verbs for one and plural verbs for many', () => {
  const summary = (answers, structured, recognised, notYet) =>
    `4 kinds of math: ${answers} ${answers === 1 ? 'answers' : 'answer'} questions in plain words, ${structured} more ${structured === 1 ? 'checks' : 'check'} a set form through the connector, ${recognised} ${recognised === 1 ? 'is' : 'are'} recognised but need more input, and ${notYet} ${notYet === 1 ? 'is' : 'are'} not checked yet`;
  assert.match(summary(1, 2, 1, 2), /1 answers questions.*2 more check.*1 is recognised.*2 are not checked/);
  assert.match(summary(2, 1, 2, 1), /2 answer questions.*1 more checks.*2 are recognised.*1 is not checked/);
});

