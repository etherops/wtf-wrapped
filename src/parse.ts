import { createHmac } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, sep } from 'node:path';
import { createZstdDecompress } from 'node:zlib';
import type { Event, Parsed, Session } from './types.ts';
import { antigravityUsage, claudeUsage, codexUsage, n } from './usage.ts';

export const defaultLexicon = ['fuck', 'fucking', 'fucked', 'fucker', 'shit', 'shitty', 'bullshit', 'damn', 'dammit', 'wtf', 'asshole', 'goddamn', 'bitch'];

const vocabulary = new Set('fix test build deploy app code server project session dashboard model agent browser file token cost cache bug commit merge ship refactor run install update remove implement'.split(' '));
function replySignals(text: string) {
  const prose = text.toLowerCase().replaceAll('’', "'").replace(/```[\s\S]*?(?:```|$)/g, '');
  return { replies: ["you're right", "i was wrong", "my mistake", "good catch", "i missed", "you're correct"].filter(phrase => new RegExp('\\b' + phrase + '\\b').test(prose)) };
}
export function languageSignals(text: string, words: Set<string>) {
  const prose = text.replace(/(?:```|~~~)[\s\S]*?(?:(?:```|~~~)|$)/g, '')
    .replace(/`[^`\n]+`|“[^”]+”|"[^"\n]+"/g, '')
    .split('\n').filter(line => !/^\s*(?:>|at \S+ \(|\[?(?:ERROR|WARN|INFO)\b|Traceback\b|https?:\/\/)/.test(line)).join('\n');
  const tokens = prose.toLowerCase().match(/[a-z]+/g) ?? [];
  return {
    terms: tokens.filter(word => vocabulary.has(word)),
    curses: tokens.filter(word => words.has(word)),
    prof: tokens.reduce((count, word) => count + Number(words.has(word)), 0),
    scold: /\b(?:you (?:ignored|forgot|missed|ignored|made up|lied about) (?:my|the|what i)|i (?:already|just|literally) told you|stop (?:making shit up|ignoring|guessing|hallucinating)|can you (?:read|follow) (?:my|the) instructions)\b/i.test(prose),
    quick: /\b(?:quick fix|one[- ]line change)\b/i.test(prose),
    sure: /\bare you sure\b/i.test(prose),
  };
}
const content = (value: any): string => typeof value === 'string' ? value : Array.isArray(value)
  ? value.filter(block => block && ['text', 'input_text', 'output_text'].includes(block.type)).map(block => block.text ?? '').join('\n') : '';
const timestamp = (value: unknown): number => typeof value === 'number'
  ? (value < 1e11 ? value * 1e3 : value)
  : typeof value === 'string' ? Date.parse(value) : NaN;
const string = (value: unknown): string | undefined => typeof value === 'string' && value.length ? value : undefined;
const fragment = (value: unknown, key: string) => {
  try { return createHmac('sha256', key).update(JSON.stringify(value) ?? '').digest('hex').slice(0, 32); }
  catch { return ''; }
};
function parseObject(value: any) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return undefined; }
}

type Tool = { name: string; args: any };
function toolEvidence(tool: Tool | undefined, result: any, failed: boolean): Partial<Event>[] {
  if (!tool) return [];
  const raw = typeof result === 'string' ? result : content(result);
  const structured = parseObject(result) ?? parseObject(raw);
  const command = string(tool.args?.command ?? tool.args?.cmd ?? tool.args?.CommandLine);
  const explicitExit = raw.match(/(?:Process exited with code|Command exited with code|Exit code:)\s*(\d+)/i);
  const exit = structured?.exit_code ?? (explicitExit ? Number(explicitExit[1]) : undefined);
  const ok = !failed && (exit === undefined || exit === 0);
  const evidence: Partial<Event>[] = [];
  if (ok && command) {
    if (/\b(?:npm (?:run dev|start)|pnpm (?:run )?(?:dev|start)|vite|next dev|uvicorn|python3? -m http\.server)\b/.test(command)
      && /(?:Local:\s*https?:\/\/|listening (?:at|on)|Uvicorn running on|Serving HTTP on)/i.test(raw)) evidence.push({ k: 'launch' });
    const provider = /\bfirebase\s+deploy\b/.test(command) && /Deploy complete!/i.test(raw) ? 'Firebase' :
      /\bgcloud\s+app\s+deploy\b/.test(command) && /Deployed service \[/i.test(raw) ? 'App Engine' :
      /\bgcloud\s+run\s+deploy\b/.test(command) && /has been deployed|has been deployed and is serving/i.test(raw) ? 'Cloud Run' :
      /\bwrangler\s+(?:pages\s+)?deploy\b/.test(command) && /Current Version ID:|Deployment complete!/i.test(raw) ? 'Cloudflare' : '';
    if (provider) evidence.push({ k: 'deploy', environment: provider, outcome: 'success' });
    const review = raw.match(/https?:\/\/[\w.-]+\/[\w./-]+\/(pull|merge_requests)\/\d+\b/);
    if (review && /\b(?:gh pr create|glab mr create)\b/.test(command)) evidence.push({ k: 'review', target: review[0], environment: review[1] === 'pull' ? 'PR' : 'MR' });
    const release = raw.match(/Production:\s*(https:\/\/[\w.-]+)/i);
    if (release && /\bvercel\b/.test(command) && exit === 0) evidence.push({ k: 'deploy', target: release[1], environment: 'production', outcome: 'success' });
  }
  const sha = raw.match(/^\[[^\]\n]+ ([a-f0-9]{7,40})\] .+$/m)?.[1];
  if (ok && sha && command && /\bgit\s+commit\b/.test(command)) evidence.push({ k: 'commit', target: sha });
  if (command && /^(?:npm (?:run )?test|pnpm (?:run )?test|pytest|cargo test|go test|node --test|uv run pytest|python3? -m pytest)(?:\s|$)/.test(command) && (exit !== undefined || failed)) {
    evidence.push({ k: 'test', target: command, outcome: ok ? 'success' : 'failure' });
  }
  if (ok && /^(?:Edit|Write|MultiEdit|apply_patch|edit_file|write_file|replace_file_content|multi_replace_file_content|write_to_file)$/.test(tool.name)) {
    const path = string(tool.args?.file_path ?? tool.args?.Path ?? tool.args?.TargetFile);
    const patch = typeof tool.args === 'string' ? tool.args : '';
    const edited = path ? [path] : [...patch.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map(match => match[1]);
    evidence.push(...edited.map(target => ({ k: 'edit' as const, target })));
  }
  if (/^(?:spawn_agent|Agent|Task|invoke_subagent)$/.test(tool.name)) {
    const target = string(structured?.agent_id ?? structured?.agentId ?? structured?.conversationId
      ?? raw.match(/"conversationId"\s*:\s*"([a-z0-9-]+)"/i)?.[1]
      ?? raw.match(/\bagentId:\s*([a-z0-9-]+)/i)?.[1]);
    if (ok && target) evidence.push({ k: 'spawn', target });
  }
  const deployment = structured?.deployment ?? structured;
  if (deployment && ['success', 'failure', 'unknown'].includes(deployment.outcome)
    && string(deployment.environment) && string(deployment.release_id)) {
    evidence.push({ k: 'deploy', target: deployment.release_id, environment: deployment.environment, outcome: failed ? 'failure' : deployment.outcome });
  }
  return evidence;
}

async function* records(path: string, byteLimit: number, onBytes?: (bytes: number) => void) {
  if (!byteLimit) return;
  const raw = createReadStream(path, { end: byteLimit - 1, highWaterMark: 1024 * 1024 });
  const stream = path.endsWith('.zst') ? raw.pipe(createZstdDecompress()).setEncoding('utf8') : raw.setEncoding('utf8');
  const fragments: string[] = [];
  let number = 0;
  for await (const chunk of stream) {
    onBytes?.(raw.bytesRead);
    let start = 0;
    for (let end = chunk.indexOf('\n'); end !== -1; end = chunk.indexOf('\n', start)) {
      let line = chunk.slice(start, end);
      if (fragments.length) {
        fragments.push(line);
        line = fragments.join('');
        fragments.length = 0;
      }
      yield { line, number: ++number, trailing: false };
      start = end + 1;
    }
    if (start < chunk.length) fragments.push(chunk.slice(start));
  }
  const remainder = fragments.join('');
  if (remainder.trim()) yield { line: remainder, number: ++number, trailing: true };
}

export type AntigravityMeta = { cwd?: string; parent?: string; surface?: string };

function unwrapAntigravityArgs(raw: any): any {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return parseObject(raw) ?? raw;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = typeof v === 'string' ? (parseObject(v) ?? v) : v;
  return out;
}

function cleanAntigravityUserText(raw: string): string {
  const cleaned = raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '');
  const reqMatch = cleaned.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  return (reqMatch ? reqMatch[1] : cleaned).trim();
}

function antigravityConversationId(path: string): string {
  const parts = path.split(sep);
  const brainIdx = parts.lastIndexOf('brain');
  if (brainIdx !== -1 && parts[brainIdx + 1]) return parts[brainIdx + 1];
  return basename(dirname(path));
}

async function parseAntigravity(path: string, size: number, key: string, words: Set<string>, meta?: AntigravityMeta, onBytes?: (bytes: number) => void): Promise<Parsed> {
  const parsed: Parsed = { sessions: [], events: [], bad: 0, unknown: 0 };
  const cid = antigravityConversationId(path);
  const s = 'google:' + cid;
  const surface = meta?.surface ?? (path.split(sep).includes('antigravity-cli') ? 'Antigravity CLI' : 'Antigravity');
  const session: Session = {
    id: s, provider: 'google', surface, path,
    cwd: meta?.cwd,
    parent: meta?.parent ? 'google:' + meta.parent : undefined,
    child: Boolean(meta?.parent),
  };
  const events = new Map<string, Event>();
  const pendingTools: Tool[] = [];
  let model: string | undefined;
  let sawValidRow = false;
  for await (const { line, number, trailing } of records(path, size, onBytes)) {
    if (!line.trim()) continue;
    let row: any;
    try { row = JSON.parse(line); } catch { if (!trailing) parsed.bad++; continue; }
    if (!row || typeof row !== 'object') { parsed.unknown++; continue; }
    const t = timestamp(row.created_at ?? row.timestamp);
    if (!Number.isFinite(t)) continue;
    sawValidRow = true;
    const stepId = row.step_index ?? number;
    function add(k: Event['k'], identity: unknown, extra: Partial<Event> = {}) {
      const id = s + ':' + k + ':' + fragment(identity, key);
      events.set(id, { id, s, k, t, at: number, ...extra });
      return id;
    }
    if (row.type === 'USER_INPUT') {
      pendingTools.length = 0;
      const text = cleanAntigravityUserText(string(row.content) ?? '');
      if (text) add('human', [stepId, text], languageSignals(text, words));
      continue;
    }
    if (row.type === 'PLANNER_RESPONSE') {
      pendingTools.length = 0;
      model = string(row.model) ?? model;
      if (typeof row.output_tokens === 'number' || typeof row.input_tokens === 'number') {
        add('usage', [stepId, row.output_tokens, row.input_tokens, row.cache_read_tokens], { model, u: antigravityUsage(row) });
      }
      const calls = Array.isArray(row.tool_calls) ? row.tool_calls : [];
      if (calls.length) {
        for (const call of calls) {
          if (call && typeof call.name === 'string') {
            pendingTools.push({ name: call.name, args: unwrapAntigravityArgs(call.args) });
          }
        }
      } else {
        const text = string(row.content) ?? '';
        if (text.trim()) add('answer', [stepId, text], { model, ...replySignals(text) });
      }
      continue;
    }
    if (['SYSTEM_MESSAGE', 'CHECKPOINT', 'ERROR_MESSAGE', 'CONVERSATION_HISTORY'].includes(row.type)) continue;
    if (pendingTools.length) {
      const tool = pendingTools.shift();
      const failed = Boolean(row.error) || row.status === 'ERROR' || row.status === 'FAILED';
      for (const item of toolEvidence(tool, row.content ?? '', failed)) {
        if (item.k) {
          const target = item.k === 'deploy' && !item.target ? fragment([s, stepId], key) : ['edit', 'test'].includes(item.k) ? fragment(item.target, key) : item.target;
          add(item.k, [stepId, target], { ...item, target });
        }
      }
    }
  }
  if (sawValidRow) parsed.sessions.push(session);
  else if (size && !parsed.bad) parsed.unknown++;
  parsed.events = [...events.values()];
  return parsed;
}

export async function parseFile(type: string, path: string, size: number, key: string, words: Set<string>, onBytes?: (bytes: number) => void, meta?: AntigravityMeta): Promise<Parsed> {
  if (type === 'antigravity') return parseAntigravity(path, size, key, words, meta, onBytes);
  if (['chatgpt-export', 'claude-export', 'claude-desktop', 'evidence'].includes(type)) return parseJson(type, path, words, key);
  const parsed: Parsed = { sessions: [], events: [], bad: 0, unknown: 0 };
  const openai = type === 'codex';
  const prefix = openai ? 'openai:' : 'claude:';
  const sessions = new Map<string, Session>();
  const events = new Map<string, Event>();
  const tools = new Map<string, Tool>();
  let current: Session | undefined;
  let model: string | undefined;
  let turn = '';
  let sawHumanEvent = false;
  const fallbackHumanIds = new Set<string>();
  let previousUsage: Record<string, number> | undefined;
  let previousRequestKnown = false;
  let fallbackAnswer: Event | undefined;
  const usageKeys = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens'];
  for await (const { line, number, trailing } of records(path, size, onBytes)) {
    if (!line.trim()) continue;
    let row: any;
    try { row = JSON.parse(line); } catch { if (!trailing) parsed.bad++; continue; }
    if (!row || typeof row !== 'object') { parsed.unknown++; continue; }
    const t = timestamp(row.timestamp);
    const payload = row.payload ?? {};
    if (openai && row.type === 'session_meta') {
      const native = string(payload.id ?? payload.session_id);
      if (!native) continue;
      const sub = payload.source?.subagent;
      const parent = string(sub?.thread_spawn?.parent_thread_id ?? payload.parent_thread_id);
      const origin = string(payload.originator) ?? '';
      const surface = /desktop/i.test(origin) ? 'Codex Desktop' : /tui/i.test(origin) || payload.source === 'cli'
        ? 'Codex CLI/TUI' : payload.source === 'vscode' ? 'Codex editor integration' : 'Codex (surface unknown)';
      current = { id: prefix + native, provider: 'openai', surface, path, cwd: string(payload.cwd), version: string(payload.cli_version), parent: parent && prefix + parent, child: Boolean(sub) };
      sessions.set(current.id, current);
      continue;
    }
    if (!openai && string(row.sessionId ?? row.session_id)) {
      const subagent = path.split(sep).includes('subagents') || Boolean(row.agentId);
      const native = row.sessionId ?? row.session_id;
      const childId = row.agentId ?? basename(path, '.jsonl').replace(/^agent-/, '');
      const id = prefix + (subagent ? childId : native);
      if (!sessions.has(id)) sessions.set(id, {
        id, provider: 'claude', surface: /desktop|cowork/i.test(row.entrypoint ?? '') ? 'Claude Desktop' : 'Claude Code',
        path, cwd: string(row.cwd), version: string(row.version), child: subagent, parent: subagent ? prefix + native : undefined,
      });
      current = sessions.get(id);
      if (current && !current.cwd) current.cwd = string(row.cwd);
    }
    if (!current || !Number.isFinite(t)) continue;
    const s = current.id;
    function add(k: Event['k'], identity: unknown, extra: Partial<Event> = {}) {
      const id = s + ':' + k + ':' + fragment(identity, key);
      events.set(id, { id, s, k, t, at: number, ...extra });
      return id;
    }
    function addTool(call: string, result: any, failed: boolean) {
      for (const item of toolEvidence(tools.get(call), result, failed)) {
        if (item.k) {
          const target = item.k === 'deploy' && !item.target ? fragment([s,call], key) : ['edit', 'test'].includes(item.k) ? fragment(item.target, key) : item.target;
          add(item.k, [call, target], { ...item, target });
        }
      }
      tools.delete(call);
    }
    if (openai) {
      if (row.type === 'turn_context') {
        model = string(payload.model);
        const nextTurn = string(payload.turn_id);
        if (nextTurn && nextTurn !== turn) {
          turn = nextTurn;
          sawHumanEvent = false;
          fallbackHumanIds.clear();
          fallbackAnswer = undefined;
        }
      }
      if (row.type === 'event_msg') {
        if (['task_started', 'turn_started'].includes(payload.type)) {
          const nextTurn = string(payload.turn_id) ?? String(t);
          if (nextTurn !== turn) {
            turn = nextTurn;
            fallbackAnswer = undefined;
            sawHumanEvent = false;
            fallbackHumanIds.clear();
          }
        }
        if (payload.type === 'user_message' && string(payload.message)) {
          // Codex can put the same input into its model context before or after
          // announcing it as a user message. Prefer the latter for known turns.
          if (turn) {
            for (const id of fallbackHumanIds) events.delete(id);
            fallbackHumanIds.clear();
            sawHumanEvent = true;
          }
          const identity = [turn || t, payload.message];
          const existing = events.get(s + ':human:' + fragment(identity, key));
          add('human', existing && existing.t !== t ? [...identity, t] : identity, languageSignals(payload.message, words));
        }
        if (payload.type === 'task_complete' && fallbackAnswer && string(payload.last_agent_message)) events.set(fallbackAnswer.id, fallbackAnswer);
        if (payload.type === 'token_count' && payload.info?.total_token_usage) {
          const currentUsage = payload.info.total_token_usage;
          const latest = payload.info.last_token_usage;
          const reset = previousUsage && n(currentUsage.total_tokens) < n(previousUsage.total_tokens);
          const delta = Object.fromEntries(usageKeys.map(name => [name, Math.max(0, n(currentUsage[name]) - (reset ? 0 : n(previousUsage?.[name])))]));
          if (delta.total_tokens || delta.input_tokens || delta.output_tokens) {
            // A first cumulative snapshot can include history outside the captured request.
            // Keep that usage visible but only attribute its last known request.
            const exact = latest && ['input_tokens', 'output_tokens', 'cached_input_tokens'].every(name => n(latest[name]) === delta[name]);
            const hasPriorUsage = Boolean(previousUsage) && !reset;
            if (!hasPriorUsage && latest && !exact) {
              if (!current.child) {
                const residual = Object.fromEntries(usageKeys.map(name => [name, Math.max(0, delta[name] - n(latest[name]))]));
                add('usage', [t, 'unattributed', currentUsage.total_tokens], { u: codexUsage(residual, false) });
              }
              if (n(latest.input_tokens) || n(latest.output_tokens)) {
                add('usage', [t, 'latest', currentUsage.total_tokens], { model, u: codexUsage(latest, true) });
              }
            } else {
              add('usage', [t, currentUsage.total_tokens], { model: exact ? model : undefined, u: codexUsage(delta, Boolean(exact)) });
            }
            previousUsage = currentUsage;
            previousRequestKnown = Boolean(exact);
          } else if (!previousRequestKnown && !previousUsage) previousUsage = currentUsage;
        }
      }
      if (row.type !== 'response_item') continue;
      if (payload.type === 'message') {
        const text = content(payload.content);
        if (!text.trim()) continue;
        if (payload.role === 'user' && !sawHumanEvent && !/^\s*(?:# AGENTS\.md|<environment_context>|<permissions instructions>|<turn_aborted>|<user_shell_command>|<subagent_notification>)/.test(text)) {
          const identity = [turn || t, text];
          const existing = events.get(s + ':human:' + fragment(identity, key));
          const id = add('human', existing && existing.t !== t ? [...identity, t] : identity, languageSignals(text, words));
          if (turn) fallbackHumanIds.add(id);
        }
        if (payload.role === 'assistant' && payload.phase === 'final_answer') {
          fallbackAnswer = undefined;
          add('answer', payload.id ?? [turn, text], { model, ...replySignals(text) });
        } else if (payload.role === 'assistant' && !payload.phase) {
          fallbackAnswer = { id: s + ':answer:' + fragment(payload.id ?? [turn, text], key), s, k: 'answer', t, at: number, model, ...replySignals(text) };
        }
      }
      if (['function_call', 'custom_tool_call'].includes(payload.type) && string(payload.call_id)) {
        tools.set(payload.call_id, { name: payload.name, args: parseObject(payload.arguments) ?? payload.input });
      }
      if (['function_call_output', 'custom_tool_call_output'].includes(payload.type)) addTool(payload.call_id, payload.output, false);
    } else {
      const message = row.message ?? {};
      if (row.type === 'user') {
        const text = content(message.content);
        for (const block of Array.isArray(message.content) ? message.content : []) {
          if (block?.type === 'tool_result') addTool(block.tool_use_id, block.content, Boolean(block.is_error));
        }
        if (text.trim() && !row.isMeta && !row.isCompactSummary && !row.toolUseResult && !/^\s*<(?:local-command|command-name|system-reminder|task-notification)/.test(text)) {
          add('human', row.uuid ?? [t, text], languageSignals(text, words));
        }
      }
      if (row.type === 'assistant' && message.model !== '<synthetic>') {
        model = string(message.model);
        const id = message.id ?? row.uuid ?? number;
        if (message.usage && typeof message.usage.output_tokens === 'number') {
          const usage = claudeUsage(message.usage);
          // Claude can serialize several content blocks for one API message.
          // Preserve the most complete usage snapshot for that message.
          const old = events.get(s + ':usage:' + fragment(id, key))?.u;
          if (!old || usage.output >= old.output) add('usage', id, { model, u: usage });
        }
        if (content(message.content).trim() && !['tool_use', 'pause_turn'].includes(message.stop_reason)
          && !(Array.isArray(message.content) && message.content.some((item: any) => item?.type === 'tool_use'))) {
          add('answer', id, { model, ...replySignals(content(message.content)) });
        }
        for (const block of Array.isArray(message.content) ? message.content : []) {
          if (block?.type === 'tool_use') tools.set(block.id, { name: block.name, args: block.input });
        }
      }
    }
  }
  if (!sessions.size && size && !parsed.bad) parsed.unknown++;
  parsed.sessions = [...sessions.values()];
  parsed.events = [...events.values()];
  return parsed;
}

async function parseJson(type: string, path: string, words: Set<string>, key: string): Promise<Parsed> {
  const parsed: Parsed = { sessions: [], events: [], bad: 0, unknown: 0 };
  if ((await stat(path)).size > 256 * 1024 * 1024) throw new Error('JSON size limit exceeded');
  let value: any;
  try { value = JSON.parse(await readFile(path, 'utf8')); } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    parsed.bad++; return parsed;
  }
  const openai = type === 'chatgpt-export';
  const prefix = openai ? 'openai:' : 'claude:';
  if (type === 'evidence') {
    const knownKinds = new Set(['deploy', 'start', 'stop', 'complete']);
    for (const [at, row] of (Array.isArray(value) ? value : []).entries()) {
      const t = timestamp(row?.timestamp);
      if (!row || !Number.isFinite(t) || !knownKinds.has(row.kind) || !['openai', 'claude', 'google'].includes(row.provider) || !string(row.session)) { parsed.unknown++; continue; }
      if (row.kind === 'deploy' && (!string(row.target) || !string(row.environment) || !['success', 'failure', 'unknown'].includes(row.outcome))) { parsed.unknown++; continue; }
      const s = row.provider + ':' + row.session;
      parsed.events.push({ s, id: 'evidence:' + fragment([row, at], key), k: row.kind, t, at: at + 1, target: string(row.target), outcome: string(row.outcome), environment: string(row.environment) });
    }
    if (!Array.isArray(value)) parsed.unknown++;
    return parsed;
  }
  if (type === 'claude-desktop') {
    const native = string(value?.cliSessionId ?? value?.sessionId);
    const t = timestamp(value?.createdAt);
    if (!native || !Number.isFinite(t)) { parsed.unknown++; return parsed; }
    const s = prefix + native;
    parsed.sessions.push({ id: s, provider: 'claude', surface: 'Claude Desktop (metadata)', path, cwd: string(value.cwd) });
    parsed.events.push({ s, id: s + ':desktop-metadata', t, k: 'session', at: 1 });
    return parsed;
  }
  const conversations = Array.isArray(value) ? value : [];
  if (!Array.isArray(value)) parsed.unknown++;
  for (const [index, chat] of conversations.entries()) {
    const native = string(chat?.conversation_id ?? chat?.id ?? chat?.uuid);
    if (!native) { parsed.unknown++; continue; }
    const s = prefix + native;
    const messages = [];
    if (openai && chat.mapping && typeof chat.mapping === 'object') {
      const seen = new Set();
      let cursor = chat.current_node;
      if (typeof cursor !== 'string') {
        // Without a declared active branch, only use mappings with a single leaf.
        const nodes = Object.entries(chat.mapping) as [string, any][];
        const leaves = nodes.filter(([, node]) => Array.isArray(node?.children) && node.children.length === 0);
        if (leaves.length === 1) cursor = leaves[0][0];
      }
      while (typeof cursor === 'string' && !seen.has(cursor) && Object.hasOwn(chat.mapping, cursor)) {
        seen.add(cursor);
        const node = chat.mapping[cursor];
        if (node?.message) messages.push(node.message);
        cursor = node?.parent;
      }
      messages.reverse();
    } else if (!openai && Array.isArray(chat.chat_messages)) messages.push(...chat.chat_messages);
    else { parsed.unknown++; continue; }
    parsed.sessions.push({ id: s, provider: openai ? 'openai' : 'claude', surface: openai ? 'ChatGPT account export' : 'Claude account export', path });
    for (const message of messages) {
      const role = openai ? message.author?.role : message.sender;
      const k = role === 'user' || role === 'human' ? 'human' : role === 'assistant' ? 'answer' : undefined;
      if (!k || message.metadata?.is_visually_hidden_from_conversation || message.status === 'in_progress') continue;
      if (openai && k === 'answer' && message.recipient && message.recipient !== 'all') continue;
      const t = timestamp(message.create_time ?? message.created_at);
      const text = openai ? (message.content?.parts ?? []).filter((part: unknown) => typeof part === 'string').join('\n')
        : content(message.content) || string(message.text) || '';
      if (!text.trim() || !Number.isFinite(t)) continue;
      parsed.events.push({ s, id: s + ':' + k + ':' + fragment(message.id ?? message.uuid ?? [t, text], key), t, k, at: index + 1,
        ...(k === 'human' ? languageSignals(text, words) : { ...replySignals(text), model: string(message.metadata?.model_slug ?? message.model) }) });
    }
  }
  return parsed;
}
