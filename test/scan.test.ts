import { strict as assert } from 'node:assert';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { parseFile } from '../src/parse.ts';
import { scan } from '../src/scan.ts';

const time = (minute: number) => new Date(Date.UTC(2026, 11, 3, 16, minute)).toISOString();
const entry = (minute: number, type: string, payload: object) => ({ timestamp: time(minute), type, payload });
const begin = (minute: number, id: string) => entry(minute, 'event_msg', { type: 'task_started', turn_id: id });
const mirrored = (minute: number, text: string) => entry(minute, 'response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const explicit = (minute: number, message: string) => entry(minute, 'event_msg', { type: 'user_message', message });

test('scan reconciles Codex input and points evidence at the file that supplied it', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wrapped-scan-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const active = join(root, 'active.jsonl');
  const archived = join(root, 'archived.jsonl');
  const evidence = join(root, 'delivery.json');
  const missing = join(root, 'missing.jsonl');
  const cache = join(root, 'index.sqlite');
  const prompt = 'That damn bug is still here';
  const first = [
    entry(0, 'session_meta', { id: 'test', originator: 'Codex Desktop' }),
    begin(1, 'first'), mirrored(2, prompt + '\n<environment_context>'), explicit(3, prompt),
    begin(4, 'second'), explicit(5, prompt), mirrored(6, prompt), explicit(7, prompt),
  ];
  await writeFile(active, first.map(row => JSON.stringify(row)).join('\n') + '\n');
  await writeFile(archived, [...first, entry(8, 'turn_context', { turn_id: 'third', model: 'gpt-test' }),
    mirrored(9, 'Older transcript uses only model context')].map(row => JSON.stringify(row)).join('\n') + '\n{"partial"');
  await writeFile(evidence, JSON.stringify([{
    timestamp: time(10), kind: 'deploy', provider: 'openai',
    session: 'test', target: 'release-7', environment: 'production', outcome: 'success',
  }]));
  const sources = [{ path: active, type: 'codex', label: 'Active' },
    { path: archived, type: 'codex', label: 'Archived' }, { path: evidence, type: 'evidence', label: 'Delivery' },
    { path: missing, type: 'codex', label: 'Missing' }];
  const notes: string[] = [];
  const initial = await scan(sources, [], cache, false, ['damn'], (row, phase) => notes.push(phase + ':' + row.source.label));
  assert.deepEqual(notes, ['start:Active', 'done:Active', 'start:Archived', 'done:Archived',
    'start:Delivery', 'done:Delivery', 'start:Missing', 'done:Missing']);
  assert.equal(initial.sessions.length, 1);
  assert.equal(initial.rows[1].duplicate, 3);
  assert.equal(initial.rows[1].skipped, 0);
  assert.equal(initial.rows[3].missing, true);
  const inputs = initial.events.filter(event => event.k === 'human').sort((a, b) => a.t - b.t);
  assert.deepEqual(inputs.map(event => event.t), [3, 5, 7, 9].map(minute => Date.parse(time(minute))));
  assert.deepEqual(inputs.map(event => event.prof), [1, 1, 1, 0]);
  assert.equal(initial.sourceFiles[inputs[3].sourceFile!], archived);
  const deploy = initial.events.find(event => event.k === 'deploy');
  assert.equal(initial.sourceFiles[deploy!.sourceFile!], evidence);
  assert.ok(!JSON.stringify(initial).includes(prompt));

  const cached = await scan(sources, [], cache, false, ['damn']);
  assert.deepEqual(cached.events, initial.events);
  assert.deepEqual(cached.rows.map(row => row.cached), [1, 1, 1, 0]);

  const db = new DatabaseSync(cache);
  try { db.prepare('UPDATE files SET data = ? WHERE path = ?').run('{malformed', 'codex:' + active); }
  finally { db.close(); }
  const recovered = await scan(sources, [], cache, false, ['damn']);
  assert.deepEqual(recovered.events, initial.events);
  assert.equal(recovered.rows[0].cached, 0);

  const rebuilt = await scan(sources, [archived], cache, true, ['damn']);
  assert.equal(rebuilt.events.filter(event => event.k === 'human').length, 3);
  assert.ok(!rebuilt.sourceFiles.includes(archived));
  const afterRebuild = new DatabaseSync(cache);
  try { assert.equal(afterRebuild.prepare('SELECT COUNT(*) AS count FROM files').get()!.count, 2); }
  finally { afterRebuild.close(); }
});

test('large transcript records retain their line numbers and reach the byte limit', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wrapped-stream-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'large.jsonl');
  const rows = [
    entry(0, 'session_meta', { id: 'large' }), begin(1, 'first'),
    mirrored(2, ' é'.repeat(400_000) + ' damn'),
    entry(3, 'turn_context', { turn_id: 'second' }), mirrored(4, 'another damn'),
  ];
  const bytes = Buffer.from(rows.map(row => JSON.stringify(row)).join('\n'));
  await writeFile(path, bytes);
  const read: number[] = [];
  const parsed = await parseFile('codex', path, bytes.length, 'test-key', new Set(['damn']), size => read.push(size));
  assert.ok(read.length > 1);
  assert.equal(read.at(-1), bytes.length);
  assert.deepEqual(parsed.events.map(event => [event.at, event.prof]), [[3, 1], [5, 1]]);
});
