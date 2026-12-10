import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { antigravityUsage, claudeUsage, codexUsage, estimate, modelFamily } from '../src/usage.ts';
import { startWebApp } from '../src/server.ts';
import { demo } from '../src/demo.ts';

function demoStory() {
  const result = demo();
  result.events.sort((a, b) => a.t - b.t);
  return { ...result, demo: true, cutoff: Date.UTC(2026, 11, 10, 12), timezone: 'UTC', year: '2026', excludes: [],
    modelAliases: {}, settings: { status: {}, merges: {}, dismissed: [] } };
}

test('the web app renders each slide and produces public exports', async t => {
  const app = await startWebApp(0, true, demoStory);
  t.after(app.close);
  const html = await fetch(app.url).then(response => response.text());
  assert.doesNotMatch(html, /your receipt|late-night thermal|\/\* APP \*\//i);
  assert.match(html, /src="\/app\.js"/);
  assert.doesNotMatch(html, /"sessions":/);
  const script = await fetch(new URL('/app.js', app.url)).then(response => response.text());
  const data = await fetch(new URL('/api/story', app.url)).then(response => response.json());
  const privatePath = '/workspace/do-not-publish-secret';
  data.sessions[0].path = privatePath;
  data.sessions[0].cwd = privatePath;
  const handlers = new Map<string, () => void>();
  const downloads: Blob[] = [];
  const labels: string[] = [];
  const noOp = () => {};
  const drawing = {
    beginPath: noOp, moveTo: noOp, lineTo: noOp, closePath: noOp, fill: noOp, stroke: noOp,
    save: noOp, restore: noOp, translate: noOp, scale: noOp, fillRect: noOp, rect: noOp, clip: noOp,
    measureText: (text: string) => ({ width: text.length * 14 }),
    fillText: (text: string) => labels.push(text),
  };
  class Element {
    textContent = '';
    innerHTML = '';
    value = '';
    open = false;
    width = 0;
    height = 0;
    dataset: Record<string, string> = {};
    listeners = new Map<string, (event: any) => unknown>();
    addEventListener(name: string, listener: (event: any) => unknown) { this.listeners.set(name, listener); }
    getContext() { return drawing; }
    closest() { return null; }
    focus() {}
    querySelector() { return null; }
    hasChildNodes() { return Boolean(this.innerHTML); }
    append() {}
    click() {}
    remove() {}
    showModal() { this.open = true; }
  }
  const elements = new Map<string, Element>();
  function element(id: string) {
    const old = elements.get(id);
    if (old) return old;
    const next = new Element();
    elements.set(id, next);
    return next;
  }
  const location = { hash: '', pathname: '/', origin: new URL(app.url).origin };
  await runInNewContext(script, {
    Blob, location, localStorage: { getItem: () => null },
    fetch: async () => new Response(JSON.stringify(data)),
    document: { getElementById: element, addEventListener: noOp, body: new Element(), createElement: () => new Element() },
    window: {
      addEventListener: (name: string, listener: () => void) => handlers.set(name, listener),
      scrollTo: noOp, open: () => ({}),
    },
    URL: { createObjectURL: (blob: Blob) => { downloads.push(blob); return 'blob:test'; }, revokeObjectURL: noOp },
    setTimeout: noOp,
  });
  const chapter = element('chapter');
  assert.match(chapter.innerHTML, /WTF<\/span><em>WRAPPED/);
  const slides = ['intro', 'harness', 'marathon', 'hours', 'replies', 'words', 'launch', 'reviews', 'rhythm', 'projects', 'models', 'tokens', 'cost', 'cache', 'agents', 'incidents', 'shipped', 'awards', 'share'];
  for (const id of slides) {
    location.hash = '#' + id;
    handlers.get('hashchange')!();
    assert.match(element('chapters').innerHTML, new RegExp('href="#' + id + '"[^>]+aria-current="step"'));
    assert.match(chapter.innerHTML, /<h1\b/);
  }
  assert.ok(labels.includes('WRAPPED'));
  assert.ok(labels.includes('Tokens processed'));
  assert.equal(element('preview').width, 1080);
  assert.equal(element('preview').height, 1350);
  chapter.listeners.get('change')!({ target: { id: 'share-layout', value: 'story', dataset: {} } });
  assert.equal(element('preview').height, 1920);

  await chapter.listeners.get('click')!({ target: { closest: () => ({ id: 'public-html', dataset: {} }) } });
  await chapter.listeners.get('click')!({ target: { closest: () => ({ id: 'pdf', dataset: {} }) } });
  assert.equal(downloads.length, 2);
  for (const download of downloads) {
    const share = await download.text();
    assert.match(share, /Synthetic demo/);
    assert.match(share, /Tokens processed/);
    assert.ok(!share.includes(privatePath));
    assert.doesNotMatch(share, /modelAliases|settings\.json/);
  }
});

test('the private HTTP app reports scan progress and serves data only on its local origin', async t => {
  const app = await startWebApp(0, false, demoStory);
  t.after(app.close);
  const endpoint = new URL('/api/story', app.url);
  app.progress('Scanning Codex…');
  const pending = await fetch(endpoint);
  assert.equal(pending.status, 202);
  assert.deepEqual(await pending.json(), { message: 'Scanning Codex…' });
  assert.equal((await fetch(endpoint, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await fetch(endpoint, { headers: { Origin: 'http://example.test' } })).status, 403);
  assert.equal((await fetch(endpoint, { method: 'POST' })).status, 405);
  assert.equal((await fetch(new URL('/index.sqlite', app.url))).status, 404);
  const fallback = await fetch(new URL('/api/demo', app.url));
  assert.equal((await fallback.json()).demo, true);
  await app.publish({ demo: false, sessions: [{ path: '/private/test' }] });
  const ready = await fetch(endpoint, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('content-encoding'), 'gzip');
  assert.equal(ready.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ready.json(), { demo: false, sessions: [{ path: '/private/test' }] });
});

test('provider cache fields and API equivalent keep their distinct meanings', () => {
  const codex = codexUsage({ input_tokens: 1_000_000, cached_input_tokens: 750_000, output_tokens: 50_000 }, true);
  assert.equal(codex.fresh, 250_000);
  assert.equal(codex.requests, 1);
  assert.equal(codex.hits, 1);
  assert.equal(estimate(codex, 'test', { test: [4, 10, 1] }).estimatedUsd, 2.25);
  assert.equal(estimate(codex, 'unknown', {}).estimatedUsd, undefined);

  const claude = claudeUsage({
    input_tokens: 100_000, cache_read_input_tokens: 60_000, cache_creation_input_tokens: 40_000, output_tokens: 10_000,
    cache_creation: { ephemeral_1h_input_tokens: 30_000 },
  });
  assert.equal(claude.fresh, 100_000);
  assert.equal(claude.read, 60_000);
  assert.equal(estimate(claude, 'test', { test: [4, 10, 1, 5, 8] }).estimatedUsd, .85);
  assert.equal(estimate({ ...claude, longWrite: undefined }, 'test', { test: [4, 10, 1, 5, 8] }).estimatedUsd, undefined);
});

test('bundled rates price current Claude models at list price', () => {
  const million = claudeUsage({ input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0, output_tokens: 1_000_000, cache_creation: {} });
  // Opus 5.5: $4 input + $20 output + $0.20 cache read.
  assert.equal(estimate(million, 'claude-opus-5-5', {}).estimatedUsd, 24.2);
  // Dated snapshot IDs resolve to their family.
  assert.equal(estimate(million, 'claude-sonnet-4-5-20250929', {}).estimatedUsd, 18.3);
  for (const model of ['claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-4-8']) {
    assert.equal(typeof estimate(million, model, {}).estimatedUsd, 'number', model);
  }
});

test('antigravity usage and Gemini 4 model family pricing work accurately', () => {
  const usage = antigravityUsage({ input_tokens: 1_000_000, cache_read_tokens: 1_000_000, output_tokens: 1_000_000 });
  assert.equal(usage.fresh, 1_000_000);
  assert.equal(usage.read, 1_000_000);
  assert.equal(usage.requests, 1);
  assert.equal(usage.hits, 1);
  assert.equal(modelFamily('gemini-4-neon-high'), 'gemini-4-neon');
  assert.equal(modelFamily('gemini-4-hydrogen-tiered-xhigh'), 'gemini-4-hydrogen');
  // Gemini 4 Neon: $3 input + $15 output + $0.15 cache read = $18.15
  assert.equal(estimate(usage, 'gemini-4-neon-high', {}).estimatedUsd, 18.15);
  // Gemini 4 Hydrogen: $1.50 input + $7.50 output + $0.075 cache read = $9.075
  assert.equal(estimate(usage, 'gemini-4-hydrogen-tiered-xhigh', {}).estimatedUsd, 9.075);
});
