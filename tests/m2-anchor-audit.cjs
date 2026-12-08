const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const HTML_ROOT = path.join(ROOT, 'mathcase');
const routeSource = fs.readFileSync(path.join(ROOT, 'mathcase', 'page-cut-routes.js'), 'utf8');
// These fragments are created by the visitor board after its route loads.
const SCRIPT_MADE_FRAGMENTS = [/^case\//, /^fraction-receipt=/];

function htmlFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...htmlFiles(file));
    else if (entry.isFile() && entry.name.endsWith('.html')) files.push(file);
  }
  return files;
}

function ids(file) {
  return new Set([...fs.readFileSync(file, 'utf8').matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]));
}

function targetPath(source, link) {
  const [beforeFragment] = link.split('#', 1);
  const relative = beforeFragment.split('?', 1)[0];
  if (relative.startsWith('/mathcase/')) {
    let target = path.join(HTML_ROOT, relative.slice('/mathcase/'.length));
    if (target.endsWith(path.sep) || target === HTML_ROOT) target = path.join(target, 'index.html');
    return target;
  }
  if (relative === '/mathcase') return path.join(HTML_ROOT, 'index.html');
  if (relative.startsWith('/')) return null;
  let target = path.normalize(path.join(path.dirname(source), relative || path.basename(source)));
  if (target.endsWith(path.sep)) target = path.join(target, 'index.html');
  if (!path.extname(target)) target += '.html';
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  return target;
}

function resolveCutRoute(source, target, fragment) {
  const pathname = '/' + path.relative(ROOT, source).replaceAll(path.sep, '/');
  const redirected = { value: null };
  const location = { origin: 'https://darthceltic.github.io', pathname };
  const window = { location: { ...location, search: '', hash: `#${fragment}`, replace: value => { redirected.value = new URL(value); } } };
  const document = { getElementById: id => ids(target).has(id) ? {} : null };
  require('node:vm').runInNewContext(routeSource, { window, document, URL, URLSearchParams });
  return redirected.value;
}

test('every static internal fragment link resolves to a real page and id', () => {
  const failures = [];
  for (const source of htmlFiles(HTML_ROOT)) {
    const html = fs.readFileSync(source, 'utf8');
    for (const match of html.matchAll(/href=["']([^"']*#[^"']+)["']/g)) {
      const link = match[1];
      if (/^(?:https?:|mailto:|javascript:)/i.test(link)) continue;
      const fragment = link.split('#')[1];
      let target = targetPath(source, link);
      if (!target) continue;
      if (!fs.existsSync(target)) {
        failures.push(`${path.relative(ROOT, source)} -> ${link} (missing page)`);
      } else {
        const redirected = resolveCutRoute(target, target, fragment);
        if (redirected) {
          target = targetPath(source, `${redirected.pathname}${redirected.search}${redirected.hash}`);
        }
        const decoded = decodeURIComponent(fragment);
        const dynamic = SCRIPT_MADE_FRAGMENTS.some(pattern => pattern.test(decoded));
        if (!dynamic && (!fs.existsSync(target) || !ids(target).has(decodeURIComponent(redirected?.hash?.slice(1) || decoded)))) {
          failures.push(`${path.relative(ROOT, source)} -> ${link} (missing id)`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});
