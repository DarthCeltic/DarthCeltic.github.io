const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {check} = require('../mathcase/repair/repair.js');

test('the example page is reachable and local', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', 'mathcase', file), 'utf8');
  assert.match(read('connect/index.html'), /href="\.\.\/repair\/"/);
  assert.match(read('repair/index.html'), /connect-src 'none'/);
  assert.doesNotMatch(read('repair/repair.js'), /fetch\(|sendBeacon|localStorage|sessionStorage|\.innerHTML/);
});

test('divisibility includes a different counterexample and boundary cases', () => {
  for (const [p, n, expected] of [
    [4,2,'break'], [9,6,'break'], [6,3,'outside'], [2,6,'holds'],
    [1,1,'holds'], [9999,9999,'holds'], [10000,1,'invalid'], [1,0,'invalid'],
    [NaN,2,'invalid'], [1,2.2,'invalid'], [1,1e8,'invalid'],
  ]) assert.equal(check(0,[p,n])[0], expected);
});

test('the strict step is lost exactly when all three are equal under the premises', () => {
  for (let a=1; a<=7; a++) for (let b=1; b<=7; b++) for (let c=1; c<=7; c++) {
    const expected = a>b || b>c ? 'outside' : new Set([a,b,c]).size===1 ? 'break' : 'holds';
    assert.equal(check(1,[a,b,c])[0], expected);
  }
  assert.equal(check(1,[9999,9999,9999])[0], 'break');
  assert.equal(check(1,[1,2,10000])[0], 'invalid');
});

test('all 256 subset pairs agree with direct membership lists', () => {
  const members = n => [0,1,2,3].filter(k => Math.floor(n / 2**k) % 2);
  for (let a=0; a<16; a++) for (let b=0; b<16; b++) {
    const A=members(a), B=members(b);
    const expected = A.some(x=>!B.includes(x)) ? 'outside' : B.some(x=>!A.includes(x)) ? 'break' : 'holds';
    assert.equal(check(2,[a,b])[0],expected);
  }
  assert.equal(check(2,[16,0])[0], 'invalid');
});
