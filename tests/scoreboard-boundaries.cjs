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

test('the existing scoreboard browser gate includes the fresh stranger profile', () => {
  for (const prompt of [
    'What is 2 + 2?',
    'Is 91 prime?',
    'What is 15% of 80?',
    'What is 12 factorial?',
    'What is 3/4 + 1/6?',
    'Is 1000000000000000000000000000057 prime?',
    'Check a right-triangle midpoint',
    'Is every even number greater than 2 the sum of two primes?',
  ]) {
    assert.ok(browserRunner.includes(prompt), `missing stranger prompt: ${prompt}`);
  }
  for (const answer of [
    '2 + 2 = 4',
    'False — 91 is not prime',
    '15% of 80 = 12',
    '12! = 479001600',
    '3/4 + 1/6 = 11/12',
    "True — 1000000000000000000000000000057 is prime. MathCase ran Miller's test for every prime base up to 9610; that test is exact because GRH for Dirichlet L-functions is proved (certified November 21, 2026; see riemann-source-audit-v1). Rests on: the certified Riemann proof. The step from GRH to this test is Bach 1990, a published proof that MathCase has not replayed.",
    'I recognise a triangle-midpoint question, but I need the three integer-coordinate points before the typed checker can run.',
    "Goldbach's conjecture remains open; a bounded search is evidence up to N, not a proof.",
  ]) {
    assert.ok(browserRunner.includes(answer), `missing exact stranger answer: ${answer}`);
  }
  assert.match(browserRunner, /run_stranger_profile/);
  assert.match(browserRunner, /\(375, 812\)/);
  assert.match(browserRunner, /\(1280, 900\)/);
  assert.match(browserRunner, /console_errors/);
  assert.match(browserRunner, /uncaught_exceptions/);
});
