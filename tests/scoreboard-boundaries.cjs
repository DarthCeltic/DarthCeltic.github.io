const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');

const page = readFileSync(join(__dirname, '..', 'mathcase', 'scoreboard.html'), 'utf8');
const css = readFileSync(join(__dirname, '..', 'mathcase', 'scoreboard.css'), 'utf8');
const browserRunner = readFileSync(join(__dirname, 'scoreboard_board_browser.py'), 'utf8');

test('scoreboard explains every deliberate decline without changing the baseline', () => {
  assert.match(page, /id="decline-boundaries"/);
  assert.match(page, /Why the ten questions are declined/);
  assert.match(page, /Symbolic derivatives/);
  assert.match(page, /Goldbach/);
  assert.match(page, /Kit ordering/);
  assert.match(page, /Square root of two/);
  assert.match(page, /Recurring decimals/);
  assert.doesNotMatch(page, /Unlock:/g);
  assert.match(page, /What would let MathCase check it:/g);
  assert.equal((page.match(/<li>/g) ?? []).length, 9);
  assert.match(page, /<strong>20<\/strong><span>checked right<\/span>/);
  assert.match(page, /<strong>10<\/strong><span>not answered, with a reason<\/span>/);
  assert.match(css, /\.scoreboard-boundary-list/);
});

test('the browser runner requires an explicit source or scoreboard path', () => {
  assert.doesNotMatch(browserRunner, /C:\\Users\\/);
  assert.match(browserRunner, /--scoreboard-script/);
  assert.match(browserRunner, /MATHCASE_SCOREBOARD_SCRIPT/);
  assert.match(browserRunner, /is required when generating the source report/);
});
