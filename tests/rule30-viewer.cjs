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
  assert.equal(sha256(graphText), '5caa67a51c3f8de7e3f28acbd06b893201cf444527e0b51b32d395e9cff48698');
  assert.equal(sha256(tapeText), '69dda877786aab89b2799ee3c9e830b7d5520dcdc137daa83d72d6878f20924c');
  const graph = JSON.parse(graphText);
  assert.equal(graph.sha, '91db39579e6fde95c75096824a8a224e342aef4a');
  assert.equal(graph.nodes.length, 1211);
  assert.equal(graph.nodes.filter(node => node[4] === 1).length, 897);
  assert.equal(new Set(graph.nodes.map(node => node[1])).size, 24);
  assert.equal(graph.nodes.reduce((sum, node) => sum + node[5].length, 0), 2749);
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

test('all mapped files are reachable from the public umbrella', () => {
  const { nodes } = JSON.parse(graphText);
  assert.equal(new Set(nodes.map(node => node[0])).size, nodes.length);
  const seen = new Set(nodes.flatMap((node, i) => node[4] ? [i] : []));
  const pending = [...seen];
  while (pending.length) {
    const node = nodes[pending.pop()];
    assert.equal(new Set(node[5]).size, node[5].length);
    for (const i of node[5]) {
      assert.ok(Number.isInteger(i) && i >= 0 && i < nodes.length);
      if (!seen.has(i)) { seen.add(i); pending.push(i); }
    }
  }
  assert.equal(seen.size, nodes.length);
  assert.match(html, /Rule30PrizeKit\/pull\/914/);
  assert.match(html, /Rule30PrizeKit\/pull\/910/);
  assert.match(html, /location\.hash==='#tape'/);
});
