const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");

test("privacy page states the question, analytics, third-party, retention and contact boundaries", () => {
  const privacy = read("mathcase/privacy.html");
  for (const phrase of [
    "question and the typed inputs",
    "Render-hosted checker",
    "page-path counts",
    "Cloudflare Web Analytics",
    "Umami",
    "GitHub Pages",
    "filesystem is ephemeral",
    "256 recent sessions",
    "MAX_SESSIONS",
    "retention",
    "darthceltic1985@gmail.com",
    "MathCase does not store provider credentials",
  ]) {
    assert.match(privacy, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), phrase);
  }
  assert.match(privacy, /src="\/page-views\.js"/);
  assert.match(privacy, /connect-src 'self'[^;]*cloudflareinsights\.com[^;]*gateway\.umami\.is/);
});

test("About and the home footer link to the privacy boundary and document host wake-up", () => {
  const about = read("mathcase/about.html");
  const home = read("mathcase/index.html");
  assert.match(about, /href="privacy\.html">Privacy and data/);
  assert.match(home, /href="privacy\.html">Privacy and data/);
  assert.match(about, /mathcase-mcp\.onrender\.com\/healthz/);
  assert.match(about, /wake it, then retry/i);
});
