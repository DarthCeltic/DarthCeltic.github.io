const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const html = readFileSync(join(__dirname, '../rule30/index.html'), 'utf8');
const graphText = html.match(/^const graph=(\{.*\});$/m)[1];
const tapeText = html.match(/^const tapeData='([^']+)'/m)[1];
const sha256 = text => createHash('sha256').update(text).digest('hex');

test('the viewer preserves the pinned public graph and tape', () => {
  assert.equal(sha256(graphText), 'd5420d16589edde40d35cb2209a2ec413b4d87678b7b84f61dca1ca35eeb1b08');
  assert.equal(sha256(tapeText), '69dda877786aab89b2799ee3c9e830b7d5520dcdc137daa83d72d6878f20924c');
  const graph = JSON.parse(graphText);
  assert.equal(graph.sha, '092f5dc2b36e19c230da24ac9d1dd3b5e6ba9814');
  assert.equal(graph.nodes.length, 1184);
  assert.equal(graph.nodes.filter(node => node[4] === 1).length, 872);
  assert.equal(new Set(graph.nodes.map(node => node[1])).size, 24);
  assert.equal(graph.nodes.reduce((sum, node) => sum + node[5].length, 0), 2689);
  const relay = graph.nodes.find(node => node[0] === 'Rule30IgnitionRelay');
  assert.ok(relay[5].some(index => graph.nodes[index][0] === 'Rule30BorderCertificates'));
});

test('the first peak is the earliest maximum of the recorded center count', () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const values = new Int16Array(128).fill(-1);
  for (let i = 0; i < alphabet.length; i++) values[alphabet.charCodeAt(i)] = i;
  let balance = 0, maximum = -Infinity, first = -1, tick = 0;
  for (let i = 0; i < tapeText.length; i++) {
    const value = values[tapeText.charCodeAt(i)];
    assert.ok(value >= 0);
    for (const mask of [16, 2]) {
      balance += value & mask ? 1 : -1;
      if (balance > maximum) {
        maximum = balance;
        first = tick;
      }
      tick++;
    }
  }
  assert.equal(tick, 12582976);
  assert.equal(first, 12296870);
  assert.equal(maximum, 8063);
  assert.equal(balance, 6904);
});
