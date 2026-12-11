const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');

const routeSource = fs.readFileSync(path.join(__dirname, '../mathcase/page-cut-routes.js'), 'utf8');
const retiredSource = fs.readFileSync(path.join(__dirname, '../legacy-retired-route.js'), 'utf8');
function run(source, pathname, search = '', hash = '', elements = new Set()) {
  const location = { origin: 'https://darthceltic.github.io', pathname, search, hash };
  let result = null;
  const window = { location: { ...location, replace: value => { result = new URL(value); } } };
  const document = { getElementById: id => elements.has(id) ? {} : null };
  vm.runInNewContext(source, { window, document, URL, URLSearchParams });
  return result;
}

test('merged MathCase pages keep exact result identity and query state', () => {
  const c7 = run(routeSource, '/mathcase/frontier.html', '?from=share', '#c7-five');
  assert.equal(c7.pathname, '/mathcase/results-index.html');
  assert.equal(c7.hash, '#update-c7-368-search');
  assert.equal(c7.search, '?from=share');
  const twentytwo = run(routeSource, '/mathcase/collatz.html', '', '#at-most-thirteen-of-twenty-two');
  assert.equal(twentytwo.hash, '#update-collatz-13-of-22');
  const twentythree = run(routeSource, '/mathcase/collatz.html', '', '#at-most-fourteen-of-twenty-three');
  assert.equal(twentythree.hash, '#update-collatz-23-14');
  const sqrtChild = run(routeSource, '/mathcase/cases.html', '?scope=public', '#sqrt2-child');
  assert.equal(sqrtChild.pathname, '/mathcase/cases-archive.html');
  assert.equal(sqrtChild.hash, '#sqrt2-child');
  assert.equal(sqrtChild.search, '?scope=public');
  const isingSubject = run(routeSource, '/mathcase/cases.html', '?subject=ising', '#subject-ising');
  assert.equal(isingSubject.pathname, '/mathcase/results-index.html');
  assert.equal(isingSubject.hash, '#update-ising-3x3');
  assert.equal(isingSubject.search, '?subject=ising');
  const openRamsey = run(routeSource, '/mathcase/frontier.html', '', '#ramsey-6-6');
  assert.equal(openRamsey.pathname, '/mathcase/roadmap.html');
  assert.equal(openRamsey.hash, '#ramsey-6-6');
});

test('interactive legacy routes keep their original behavior and relative asset base', () => {
  const coefficient = run(routeSource, '/mathcase/collatz.html', '?p=7', '#coefficient-form');
  assert.equal(coefficient.pathname, '/mathcase/collatz-archive.html');
  assert.equal(coefficient.hash, '#coefficient-form');
  assert.equal(coefficient.search, '?p=7');
  const workbench = run(routeSource, '/mathcase/work.html', '', '#proof-workbench');
  assert.equal(workbench.pathname, '/mathcase/reader.html');
  assert.equal(workbench.hash, '#case/hero-prime-divisibility-r1');
  assert.equal(workbench.search, '?scope=public');
  const envelope = run(routeSource, '/mathcase/results-index.html', '', '#envelope-form');
  assert.equal(envelope.pathname, '/mathcase/results-index-archive.html');
  assert.equal(envelope.hash, '#envelope-form');
  const explore = run(routeSource, '/mathcase/explore.html', '?subject=graphs', '#collaborate');
  assert.equal(explore.pathname, '/mathcase/explore-archive.html');
  assert.equal(explore.hash, '#collaborate');
  assert.equal(explore.search, '?subject=graphs');
  const subjects = run(routeSource, '/mathcase/subjects/', '', '#subject-browser');
  assert.equal(subjects.pathname, '/mathcase/subjects/archive.html');
  assert.equal(subjects.hash, '#subject-browser');
});

test('protected routes remain unchanged and retirements stay same-origin', () => {
  for (const [pathname, search, hash] of [
    ['/mathcase/about.html', '', '#lab-lemma'],
    ['/mathcase/reader.html', '?scope=public', '#case/hero-prime-divisibility-r1'],
    ['/mathcase/visitor/', '', '#board'],
    ['/mathcase/visitor/kit-order.html', '', ''],
    ['/mathcase/api/', '', ''],
    ['/mathcase/papers/', '', '']
  ]) assert.equal(run(routeSource, pathname, search, hash), null);
  const retired = run(retiredSource, '/week3-git-lab/index.html', '?x=1', '#old');
  assert.equal(retired.origin, 'https://darthceltic.github.io');
  assert.equal(retired.pathname, '/');
  assert.equal(retired.search, '?x=1');
  assert.equal(retired.hash, '#old');
});

test('the existing paper PDF remains byte-identical', () => {
  const file = 'mathcase/papers/ising-fixed-density/2026-11-29/paper.pdf';
  const current = fs.readFileSync(path.join(__dirname, '..', file));
  const baseline = execFileSync('git', ['show', `6f88d748f6415205502ea1352a90dd431154a51b:${file}`]);
  assert.deepEqual(current, baseline);
});

test('every pre-cut fragment on merged pages resolves to a present anchor', () => {
  const base = '6f88d748f6415205502ea1352a90dd431154a51b';
  const pages = [
    'mathcase/index.html', 'mathcase/work.html', 'mathcase/cases.html',
    'mathcase/collatz.html', 'mathcase/timeline.html', 'mathcase/frontier.html',
    'mathcase/subjects/index.html', 'mathcase/explore.html', 'mathcase/results-index.html'
  ];
  const failures = [];
  const ids = html => new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]));
  for (const source of pages) {
    const original = execFileSync('git', ['show', `${base}:${source}`], { encoding: 'utf8' });
    const currentPath = path.join(__dirname, '..', source);
    const currentIds = ids(fs.readFileSync(currentPath, 'utf8'));
    const pathname = '/' + source.replace(/^mathcase\//, 'mathcase/');
    for (const fragment of ids(original)) {
      const target = run(routeSource, pathname, '', '#' + fragment, currentIds) || new URL('https://darthceltic.github.io' + pathname + '#' + encodeURIComponent(fragment));
      const rel = target.pathname.replace(/^\/+/, '');
      const targetPath = path.join(__dirname, '..', rel.endsWith('/') ? rel + 'index.html' : rel);
      if (!fs.existsSync(targetPath)) { failures.push(`${source}#${fragment} -> missing ${target.pathname}`); continue; }
      if (target.hash) {
        if (target.hash.startsWith('#case/')) continue;
        const targetIds = ids(fs.readFileSync(targetPath, 'utf8'));
        if (!targetIds.has(decodeURIComponent(target.hash.slice(1)))) failures.push(`${source}#${fragment} -> missing ${target.pathname}${target.hash}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('main pages keep their shared header and the home front door stays compact', () => {
  const pages = ['mathcase/index.html','mathcase/visitor/index.html','mathcase/reader.html','mathcase/about.html','mathcase/results-index.html','mathcase/tools.html','mathcase/roadmap.html','mathcase/api/index.html'];
  let expected = null;
  for (const file of pages) {
    const html = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const nav = /<nav\b[^>]*aria-label="Main navigation"[^>]*>([\s\S]*?)<\/nav>/.exec(html);
    assert.ok(nav, file);
    const entries = [...nav[1].matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(m => `${m[1]}|${m[2]}`);
    const expectedLength = file === 'mathcase/index.html' ? 6 : 7;
    assert.equal(entries.length, expectedLength, file);
    if (file === 'mathcase/index.html') {
      assert.equal(entries[0][0], '/', file);
    } else if (expected) {
      assert.deepEqual(entries, expected, file);
    } else {
      expected = entries;
    }
    assert.doesNotMatch(nav[1], /Archive|Reviewer checklist/i, file);
    assert.match(html, /href="(?:\/mathcase\/|\.\.\/)?archive\/"/, file);
  }
});
