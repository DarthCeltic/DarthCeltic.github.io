const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PAGES = [
  'mathcase/coverage.html',
  'mathcase/connect/index.html',
  'mathcase/scoreboard.html',
  'mathcase/privacy.html',
  'mathcase/provider-consent.html',
  'mathcase/reader.html',
  'mathcase/saved-demo/index.html',
  'mathcase/collatz-windows/index.html',
  'mathcase/roadmap.html',
  'mathcase/visitor/lab.html',
  'mathcase/visitor/midpoint.html',
  'mathcase/visitor/model-workflow.html',
  'mathcase/visitor/prime-envelope.html',
];

// These are visitor-facing words the prose pass removes. Technical examples
// inside code/pre blocks are not visitor prose and are intentionally ignored.
const FORBIDDEN = [
  /\bprovider-free\b/i,
  /\bpinned\b/i,
  /\bartifact\b/i,
  /\bboundary\b/i,
  /\bcanonical\b/i,
  /\bslice\b/i,
  /\bdeterministic\b/i,
  /\bfixture\b/i,
  /\bprovider-free\b/i,
  /\bUnlock:/i,
  /Saved proof journey/i,
  /replayable receipt/i,
];

function visibleText(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<code\b[\s\S]*?<\/code>/gi, '')
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ');
}

test('visitor pages use plain words outside technical examples', () => {
  for (const relative of PAGES) {
    const text = visibleText(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
    for (const pattern of FORBIDDEN) {
      assert.equal(pattern.test(text), false, `${relative} contains visitor jargon: ${pattern}`);
    }
  }
});
