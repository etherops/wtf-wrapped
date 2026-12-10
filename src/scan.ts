import { createHash, randomUUID } from 'node:crypto';
import { open, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseFile } from './parse.ts';
import type { AntigravityMeta } from './parse.ts';
import type { Event, Parsed, Session, Source } from './types.ts';

export type ScanRow = { source: Source; found: number; imported: number; cached: number; duplicate: number; skipped: number; unreadable: number; unknown: number; missing: boolean; versions: string[] };
type ScanProgress = (row: ScanRow, phase: 'start' | 'scanning' | 'done', current?: { bytes: number; size: number }) => void;
export const sourceTypes = ['codex', 'claude', 'claude-desktop', 'claude-export', 'chatgpt-export', 'antigravity', 'evidence'];
export function defaults(): Source[] {
  const home = homedir();
  const codex = process.env.CODEX_HOME || join(home, '.codex');
  const claude = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  const gemini = process.env.GEMINI_HOME || join(home, '.gemini');
  const roots = [
    { type: 'codex', path: join(codex, 'sessions'), label: 'Codex active sessions' },
    { type: 'codex', path: join(codex, 'archived_sessions'), label: 'Codex archived sessions' },
    { type: 'claude', path: join(claude, 'projects'), label: 'Claude Code transcripts' },
    { type: 'antigravity', path: join(gemini, 'antigravity', 'brain'), label: 'Antigravity sessions' },
    { type: 'antigravity', path: join(gemini, 'antigravity-cli', 'brain'), label: 'Antigravity CLI sessions' },
  ];
  if (process.platform === 'darwin') {
    for (const mode of ['local-agent-mode-sessions', 'claude-code-sessions']) {
      roots.push({ type: 'claude-desktop', path: join(home, 'Library', 'Application Support', 'Claude', mode), label: 'Claude Desktop / ' + mode });
    }
  }
  return roots;
}

function inside(root: string, file: string) {
  const rel = relative(root, file);
  return !rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep));
}
const fileMatches = (type: string, file: string) => type === 'codex' ? (file.endsWith('.jsonl') || file.endsWith('.jsonl.zst'))
  : type === 'claude' ? file.endsWith('.jsonl')
  : type === 'antigravity' ? basename(file) === 'transcript.jsonl'
  : type === 'claude-desktop' ? /^local_[\da-f-]+\.json$/i.test(basename(file)) : file.endsWith('.json');

function loadAntigravityMeta(rootPath: string): Map<string, AntigravityMeta> {
  const map = new Map<string, AntigravityMeta>();
  const isCliRoot = rootPath.split(sep).includes('antigravity-cli');
  const dbPath = join(basename(rootPath) === 'brain' ? dirname(rootPath) : rootPath, 'conversation_summaries.db');
  try {
    const db = new DatabaseSync(dbPath, { open: true, readOnly: true });
    try {
      const rows = db.prepare('SELECT conversation_id, workspace_uris, parent_conversation_id, source FROM conversation_summaries').all() as any[];
      for (const row of rows) {
        if (typeof row.conversation_id !== 'string' || !row.conversation_id) continue;
        let cwd: string | undefined;
        if (typeof row.workspace_uris === 'string' && row.workspace_uris.trim()) {
          try {
            const uris = JSON.parse(row.workspace_uris);
            const first = Array.isArray(uris) ? uris.find((u: unknown) => typeof u === 'string' && u.startsWith('file://')) : undefined;
            if (first) cwd = fileURLToPath(first);
          } catch { /* ignore malformed workspace_uris */ }
        }
        const parent = typeof row.parent_conversation_id === 'string' && row.parent_conversation_id ? row.parent_conversation_id : undefined;
        const surface = isCliRoot || row.source === 'CORTEX_TRAJECTORY_SOURCE_CLI' ? 'Antigravity CLI' : 'Antigravity';
        map.set(row.conversation_id, { cwd, parent, surface });
      }
    } finally { db.close(); }
  } catch { /* metadata DB optional */ }
  return map;
}

function antigravityIdFor(file: string): string {
  const parts = file.split(sep);
  const brainIdx = parts.lastIndexOf('brain');
  return brainIdx !== -1 && parts[brainIdx + 1] ? parts[brainIdx + 1] : basename(dirname(file));
}

async function* files(root: string, type: string, exclusions: string[], row: ScanRow, depth = 0): AsyncGenerator<string> {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); }
  catch { row.unreadable++; return; }
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (exclusions.some(exclusion => inside(exclusion, path))) continue;
    if (entry.isDirectory() && depth < (type === 'claude-desktop' ? 2 : 12)) yield* files(path, type, exclusions, row, depth + 1);
    if (entry.isFile() && fileMatches(type, path)) yield path;
  }
}

async function fingerprint(path: string, size: number, mtime: number, ctime: number, inode: number, device: number) {
  const handle = await open(path, 'r');
  try {
    const prefix = Buffer.alloc(Math.min(size, 4096));
    const suffix = Buffer.alloc(Math.min(size, 4096));
    await handle.read(prefix, 0, prefix.length, 0);
    await handle.read(suffix, 0, suffix.length, Math.max(0, size - suffix.length));
    return createHash('sha256').update([size, mtime, ctime, inode, device].join(':')).update(prefix).update(suffix).digest('hex');
  } finally { await handle.close(); }
}

export async function scan(sources: Source[], excludes: string[], cacheFile: string, rebuild: boolean, words: string[], progress?: ScanProgress) {
  const db = new DatabaseSync(cacheFile);
  try {
    db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, salt TEXT); CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, stamp TEXT, data TEXT);');
    db.prepare('INSERT OR IGNORE INTO config VALUES (1, ?)').run(randomUUID());
    const key = db.prepare('SELECT salt FROM config WHERE id=1').get()!.salt as string;
    const read = db.prepare('SELECT stamp,data FROM files WHERE path=?');
    const write = db.prepare('INSERT OR REPLACE INTO files VALUES (?, ?, ?)');
    const rows: ScanRow[] = [];
    const sessionMap = new Map<string, Session>();
    const events = new Map<string, Event>();
    const sourceFiles: string[] = [];
    const visited = new Set<string>();
    const wordSet = new Set(words);
    const canonical = async (path: string) => realpath(resolve(path)).catch(() => resolve(path));
    const exclusions = await Promise.all(excludes.map(canonical));
    const rule = (version: number) => createHash('sha256').update(JSON.stringify([version, words])).digest('hex');
    const defaultRule = rule(17);
    const codexRule = rule(20);
    const antigravityRule = rule(19);

    for (const source of sources) {
      const row: ScanRow = { source, found: 0, imported: 0, cached: 0, duplicate: 0, skipped: 0, unreadable: 0, unknown: 0, missing: false, versions: [] };
      rows.push(row);
      progress?.(row, 'start');
      const path = await canonical(source.path);
      let info;
      try { info = await stat(path); } catch (error: any) {
        if (error.code === 'ENOENT') row.missing = true; else row.unreadable++;
        progress?.(row, 'done');
        continue;
      }
      if (exclusions.some(exclusion => inside(exclusion, path))) {
        row.skipped++;
        progress?.(row, 'done');
        continue;
      }
      const candidates = info.isDirectory() ? files(path, source.type, exclusions, row) : [path];
      const agMeta = source.type === 'antigravity' ? loadAntigravityMeta(info.isDirectory() ? path : dirname(path)) : undefined;
      const versions = new Set<string>();
      let nextUpdate = Date.now() + 5000;
      function reportProgress(current?: { bytes: number; size: number }) {
        if (progress && Date.now() >= nextUpdate) {
          progress(row, 'scanning', current);
          nextUpdate = Date.now() + 5000;
        }
      }
      for await (const file of candidates) {
        row.found++;
        reportProgress();
        const identity = source.type + ':' + file;
        if (visited.has(identity)) { row.duplicate++; continue; }
        visited.add(identity);
        try {
          const item = await stat(file);
          if (!item.isFile()) { row.skipped++; continue; }
          const meta = source.type === 'antigravity' ? agMeta?.get(antigravityIdFor(file)) : undefined;
          const metaStamp = meta ? createHash('sha256').update(JSON.stringify(meta)).digest('hex').slice(0, 16) : '';
          const stamp = (source.type === 'codex' ? codexRule : source.type === 'antigravity' ? antigravityRule + metaStamp : defaultRule)
            + await fingerprint(file, item.size, item.mtimeMs, item.ctimeMs, item.ino, item.dev);
          const saved = rebuild ? undefined : read.get(identity);
          let parsed: Parsed | undefined;
          if (saved?.stamp === stamp) {
            try {
              parsed = JSON.parse(saved.data as string);
              row.cached++;
            } catch { /* Reparse a damaged cache entry from its original file. */ }
          }
          if (!parsed) {
            parsed = await parseFile(source.type, file, item.size, key, wordSet,
              progress && (bytes => reportProgress({ bytes, size: item.size })), meta);
            const after = await stat(file);
            if (after.size === item.size && after.mtimeMs === item.mtimeMs && after.ino === item.ino) write.run(identity, stamp, JSON.stringify(parsed));
          }
          row.unknown += parsed.unknown;
          row.skipped += parsed.bad;
          if (parsed.sessions.length || parsed.events.length) row.imported++;
          for (const session of parsed.sessions) {
            if (session.version) versions.add(session.version);
            const previous = sessionMap.get(session.id);
            if (!previous) sessionMap.set(session.id, session);
            else {
              const desktop = [previous, session].some(item => item.surface === 'Claude Desktop (metadata)');
              if (desktop && previous.surface !== session.surface) {
                const transcript = previous.surface === 'Claude Desktop (metadata)' ? session : previous;
                sessionMap.set(session.id, { ...transcript, surface: 'Claude Desktop' });
              } else if (previous.surface === 'Codex (surface unknown)' && session.surface !== previous.surface) sessionMap.set(session.id, session);
            }
          }
          const sourceFile = sourceFiles.length;
          if (parsed.events.length) sourceFiles.push(file);
          for (const event of parsed.events) {
            if (events.has(event.id)) row.duplicate++;
            events.set(event.id, { ...event, sourceFile });
          }
        } catch { row.unreadable++; }
      }
      row.versions = [...versions].sort();
      progress?.(row, 'done');
    }
    if (rebuild) {
      const remove = db.prepare('DELETE FROM files WHERE path=?');
      for (const item of db.prepare('SELECT path FROM files').all()) if (!visited.has(item.path as string)) remove.run(item.path);
    }
    const transcriptSessions = new Set([...events.values()].filter(event => event.k === 'human' || event.k === 'answer').map(event => event.s));
    return {
      rows, sourceFiles, sessions: [...sessionMap.values()],
      events: [...events.values()].filter(event => sessionMap.has(event.s) && !(event.k === 'session' && transcriptSessions.has(event.s))),
    };
  } finally { db.close(); }
}
