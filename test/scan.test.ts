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

test('scan parses Antigravity transcripts, skips transcript_full, and links metadata DB', async t => {
  const { mkdir } = await import('node:fs/promises');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wrapped-ag-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const agCli = join(root, 'antigravity-cli');
  const logsDir = join(agCli, 'brain', 'conv-1', '.system_generated', 'logs');
  await mkdir(logsDir, { recursive: true });
  const db = new DatabaseSync(join(agCli, 'conversation_summaries.db'));
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, workspace_uris text, parent_conversation_id text, source text)');
    db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)').run('conv-1', JSON.stringify(['file://' + root]), '', '');
  } finally { db.close(); }
  const transcript = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: time(1), content: '<USER_REQUEST>\nFix this damn test\n</USER_REQUEST>\n<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: time(2), model: 'gemini-4-neon-high', input_tokens: 1000, output_tokens: 200, cache_read_tokens: 500, tool_calls: [
      { name: 'edit_file', args: { Path: JSON.stringify('/tmp/demo.ts') } },
      { name: 'run_command', args: { CommandLine: JSON.stringify('git commit -m "fix"') } },
      { name: 'invoke_subagent', args: { TypeName: JSON.stringify('research'), Role: JSON.stringify('Helper') } },
    ] },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: time(3), content: 'Made 1 replacement in /tmp/demo.ts' },
    { step_index: 3, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: time(4), content: 'Command exited with code 0.\n\n[main abcdef1] fix' },
    { step_index: 4, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: time(5), content: 'Created the following subagent:\n{"conversationId": "sub-99"}' },
    { step_index: 5, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: time(6), model: 'gemini-4-neon-high', input_tokens: 200, output_tokens: 100, cache_read_tokens: 1500, content: "You're right, fixed it." },
  ].map(r => JSON.stringify(r)).join('\n') + '\n';
  await writeFile(join(logsDir, 'transcript.jsonl'), transcript);
  await writeFile(join(logsDir, 'transcript_full.jsonl'), transcript);
  const cache = join(root, 'index.sqlite');
  const result = await scan([{ type: 'antigravity', path: join(agCli, 'brain'), label: 'Antigravity CLI' }], [], cache, false, ['damn']);
  assert.equal(result.rows[0].found, 1);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].id, 'google:conv-1');
  assert.equal(result.sessions[0].provider, 'google');
  assert.equal(result.sessions[0].surface, 'Antigravity CLI');
  assert.equal(result.sessions[0].cwd, root);
  assert.equal(result.events.filter(e => e.k === 'human')[0].prof, 1);
  assert.equal(result.events.filter(e => e.k === 'usage').length, 2);
  assert.equal(result.events.filter(e => e.k === 'edit').length, 1);
  assert.equal(result.events.filter(e => e.k === 'commit')[0].target, 'abcdef1');
  assert.equal(result.events.filter(e => e.k === 'spawn')[0].target, 'sub-99');
  assert.deepEqual(result.events.filter(e => e.k === 'answer')[0].replies, ["you're right"]);
});

test('scan reads zstd-compressed Codex rollouts and baselines inherited usage on forked children and resumed roots', async t => {
  const { zstdCompressSync } = await import('node:zlib');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wrapped-zst-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const childFile = join(root, 'child.jsonl.zst');
  const childRows = [
    entry(0, 'session_meta', { id: 'child-1', originator: 'Codex Desktop', source: { subagent: { thread_spawn: { parent_thread_id: 'parent-1' } } } }),
    entry(1, 'event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: 500_000_000, cached_input_tokens: 450_000_000, output_tokens: 1_000_000, total_tokens: 501_000_000 },
        last_token_usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, total_tokens: 50_000 },
      },
    }),
    entry(2, 'turn_context', { turn_id: 't1', model: 'gpt-6.1-sol' }),
    entry(3, 'event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: 500_010_000, cached_input_tokens: 450_008_000, output_tokens: 1_000_500, total_tokens: 501_010_500 },
        last_token_usage: { input_tokens: 10_000, cached_input_tokens: 8_000, output_tokens: 500, total_tokens: 10_500 },
      },
    }),
  ];
  const resumedRootFile = join(root, 'resumed-root.jsonl.zst');
  const resumedRootRows = [
    entry(4, 'session_meta', { id: 'root-resumed', originator: 'Codex Desktop' }),
    entry(5, 'turn_context', { turn_id: 't2', model: 'gpt-6.2-sol' }),
    entry(6, 'event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: 460_000_000, cached_input_tokens: 420_000_000, output_tokens: 2_000_000, total_tokens: 462_000_000 },
        last_token_usage: { input_tokens: 20_000, cached_input_tokens: 15_000, output_tokens: 800, total_tokens: 20_800 },
      },
    }),
  ];
  await writeFile(childFile, zstdCompressSync(Buffer.from(childRows.map(r => JSON.stringify(r)).join('\n') + '\n')));
  await writeFile(resumedRootFile, zstdCompressSync(Buffer.from(resumedRootRows.map(r => JSON.stringify(r)).join('\n') + '\n')));
  const cache = join(root, 'index.sqlite');
  const result = await scan([{ type: 'codex', path: root, label: 'Codex zst' }], [], cache, false, []);
  assert.equal(result.rows[0].found, 2);
  assert.equal(result.sessions.length, 2);
  const childSession = result.sessions.find(s => s.id === 'openai:child-1')!;
  assert.equal(childSession.child, true);
  assert.equal(childSession.parent, 'openai:parent-1');
  const childUsage = result.events.filter(e => e.s === 'openai:child-1' && e.k === 'usage');
  assert.equal(childUsage.length, 1);
  assert.equal(childUsage[0].model, 'gpt-6.1-sol');
  assert.equal(childUsage[0].u?.fresh, 2_000);
  assert.equal(childUsage[0].u?.read, 8_000);
  assert.equal(childUsage[0].u?.output, 500);
  const rootUsage = result.events.filter(e => e.s === 'openai:root-resumed' && e.k === 'usage');
  assert.equal(rootUsage.length, 1);
  assert.equal(rootUsage[0].model, 'gpt-6.2-sol');
  assert.equal(rootUsage[0].u?.fresh, 5_000);
  assert.equal(rootUsage[0].u?.read, 15_000);
  assert.equal(rootUsage[0].u?.output, 800);
});
