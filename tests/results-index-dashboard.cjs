const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'mathcase', 'results-index.html'), 'utf8');
const dataSource = fs.readFileSync(path.join(root, 'mathcase', 'results-index-data.js'), 'utf8');
const match = dataSource.match(/window\.MATHCASE_RESULTS_DATA\s*=\s*([\s\S]*);\s*$/);
assert.ok(match, 'results data must expose a JSON payload');
const data = JSON.parse(match[1]);

function oldPage() {
  try {
    return execFileSync('git', ['show', 'HEAD^:mathcase/results-index.html'], { cwd: root, encoding: 'utf8' });
  } catch {
    return fs.readFileSync(path.join(root, 'mathcase', 'results-index-archive.html'), 'utf8');
  }
}

function articleLinks(html) {
  return [...html.matchAll(/<article\b[\s\S]*?<\/article>/g)]
    .flatMap((article) => [...article[0].matchAll(/<a[^>]*href="([^"]+)"/g)].map((item) => item[1]))
    .filter(Boolean);
}

function expectedVisitorCopy(text) {
  return text
    .replace(/\bpinned\b/g, 'recorded')
    .replace(/\bartifact\b/g, 'record');
}

test('results dashboard keeps every old result link', () => {
  const previous = oldPage();
  const oldLinks = [...new Set(articleLinks(previous))];
  const dataLinks = new Set(data.records.map((record) => record.href));
  const missing = oldLinks.filter((href) => !dataLinks.has(href));
  assert.deepEqual(missing, [], `result links lost during redesign: ${missing.join(', ')}`);
  assert.equal(new Set(data.records.map((record) => record.id)).size, data.records.length);
  const byId = new Map(data.records.map((record) => [record.id, record]));
  for (const match of previous.matchAll(/<article id="([^"]+)">(.*?)<\/article>/gs)) {
    const record = byId.get(match[1]);
    assert.ok(record, `record lost during redesign: ${match[1]}`);
    const title = (match[2].match(/<h3>(.*?)<\/h3>/s) || ['', ''])[1].replace(/<[^>]+>/g, '').trim();
    const firstParagraph = (match[2].match(/<p>(.*?)<\/p>/s) || ['', ''])[1];
    const scope = firstParagraph.replace(/<a[^>]*>.*?<\/a>/s, '').replace(/<[^>]+>/g, '').trim();
    assert.equal(record.title, expectedVisitorCopy(title), `title changed for ${match[1]}`);
    assert.equal(record.scope, expectedVisitorCopy(scope), `scope sentence changed for ${match[1]}`);
  }
});

test('results dashboard is data-driven and has all six scan topics', () => {
  assert.match(page, /results-index-data\.js/);
  assert.match(page, /results-index\.js/);
  assert.match(page, /<noscript>[\s\S]*results-fallback-group/);
  assert.equal(data.schema, 'mathcase-results-index-v1');
  assert.equal(data.records.length, 65);
  assert.deepEqual(new Set(data.records.map((record) => record.topic)), new Set([
    'ising', 'collatz', 'egyptian', 'weak-schur-ramsey', 'c7', 'tooling-replays',
  ]));
  for (const record of data.records) {
    assert.ok(record.title && record.scope && record.href && record.linkText, `incomplete record ${record.id}`);
    assert.ok(record.status, `missing linked-record status ${record.id}`);
    assert.equal(Object.hasOwn(record, 'date'), false, `date must not be displayed or stored for ${record.id}`);
  }
  assert.equal(data.statusDefinitions['Paper, explainer or source check'], 'The linked record explains a result or checks a cited source; it is not a new proof of the claim.');
  for (const id of ['evidence-atlas', 'update-vp-vnp', 'update-matrix', 'update-riemann']) {
    assert.equal(data.records.find((record) => record.id === id).status, 'Paper, explainer or source check');
  }
  assert.equal(data.records.find((record) => record.id === 'update-weak-schur-offseed').status, 'Bounded search');
  assert.equal(data.records.find((record) => record.id === 'update-collatz-two-window').status, 'Bounded search');
});

test('dashboard controls are keyboard-addressable real controls', () => {
  assert.match(page, /<input id="results-search" type="search"/);
  assert.match(page, /id="topic-filters"/);
  assert.match(page, /id="status-filters"/);
  assert.match(page, /id="status-guide"/);
  assert.match(dataSource, /"statusDefinitions"/);
  assert.match(fs.readFileSync(path.join(root, 'mathcase', 'results-index.js'), 'utf8'), /<button type="button" class="filter-chip/);
  assert.match(fs.readFileSync(path.join(root, 'mathcase', 'results-index.js'), 'utf8'), /aria-pressed/);
});

test('featured records stay in search/filter data while topic groups start closed', () => {
  const script = fs.readFileSync(path.join(root, 'mathcase', 'results-index.js'), 'utf8');
  assert.match(script, /matchingRecords\(query \|\| "", topic \|\| "all", status \|\| "all"\)/);
  assert.match(script, /renderFeatured\(query, activeTopic, activeStatus\)/);
  assert.doesNotMatch(script, /class="result-group" open/);
  assert.equal(data.records.filter((record) => record.featured).length, 3);
});

function runResultsScript() {
  const nodes = new Map();
  const makeNode = (id) => {
    const node = {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      handlers: {},
      dataset: {},
      classList: { toggle() {} },
      setAttribute() {},
      addEventListener(type, handler) { this.handlers[type] = handler; },
    };
    nodes.set(id, node);
    return node;
  };
  for (const id of ['featured-results', 'results-groups', 'status-guide', 'topic-filters', 'status-filters', 'results-search']) makeNode(id);
  const context = {
    window: { MATHCASE_RESULTS_DATA: data },
    document: {
      getElementById(id) { return nodes.get(id) || null; },
      querySelector() { return { textContent: '' }; },
      querySelectorAll() { return []; },
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'mathcase', 'results-index.js'), 'utf8'), context, { filename: 'results-index.js' });
  return nodes;
}

test('search opens matching groups and keeps featured-only matches visible', () => {
  const nodes = runResultsScript();
  const search = nodes.get('results-search');
  search.value = 'collatz';
  search.handlers.input();
  assert.match(nodes.get('results-groups').innerHTML, /<details class="result-group" open>/);
  assert.match(nodes.get('results-groups').innerHTML, /Collatz/);
  search.value = 'triangular';
  search.handlers.input();
  assert.match(nodes.get('featured-results').innerHTML, /triangular/i);
  assert.doesNotMatch(nodes.get('results-groups').innerHTML, /No records match that search/);
});
