import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, isAbsolute, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Event, Session } from './types.ts';

const run = promisify(execFile);
async function git(path: string, args: string[]) {
  try {
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    const result = await run('git', ['--no-pager', '-C', path, ...args], {
      env: { ...cleanEnv, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
      timeout: 8000, maxBuffer: 16 * 1024 * 1024,
    });
    return result.stdout.trim();
  } catch { return undefined; }
}

function remoteIdentity(remote?: string) {
  if (!remote) return undefined;
  try {
    const url = new URL(remote);
    if (url.host && ['ssh:', 'http:', 'https:', 'git:'].includes(url.protocol)) {
      return url.host.toLowerCase() + url.pathname.replace(/\.git\/?$/, '').replace(/\/$/, '');
    }
  } catch { /* SCP-style remote */ }
  const scp = remote.match(/^(?:[^@:\s]+@)?([\w.-]+):([\w./-]+)$/);
  return scp ? scp[1].toLowerCase() + '/' + scp[2].replace(/\.git$/, '') : undefined;
}

export type Repo = { id: string; label: string; commits: { id: string; t: number; authors: string[]; review?: string }[]; history: boolean };
type Location = { id: string; folder: string; label: string; self?: string; remote?: string };

export async function enrich(sessions: Session[], events: Event[], extra: string[], noGit: boolean, selfAliases: string[]) {
  const locations = new Map<string, Location>();
  const projects: Record<string, string> = Object.create(null);
  const repositories = new Map<string, Repo>();
  const identities = new Set(selfAliases.map(value => value.toLowerCase()));
  const paths = [...new Set([...sessions.map(session => session.cwd), ...extra].filter((path): path is string => Boolean(path && isAbsolute(path))))];
  let cursor = 0;
  if (!noGit) await Promise.all(Array.from({ length: Math.min(8, paths.length) }, async () => {
    while (cursor < paths.length) {
      const folder = paths[cursor++];
      const common = await git(folder, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
      if (!common) continue;
      const [remote, root, self] = await Promise.all([
        git(folder, ['config', '--local', '--get', 'remote.origin.url']),
        git(folder, ['rev-parse', '--show-toplevel']),
        git(folder, ['config', '--get', 'user.email']),
      ]);
      const canonical = remoteIdentity(remote);
      const id = 'repo:' + createHash('sha256').update(canonical ?? common).digest('hex').slice(0, 20);
      locations.set(folder, { id, folder, remote: canonical, label: basename(canonical ?? root ?? folder), self });
    }
  }));
  for (const location of locations.values()) if (location.self) identities.add(location.self.toLowerCase());
  for (const session of sessions) {
    if (!session.cwd || !isAbsolute(session.cwd) || !session.cwd.replace(/[\\/]/g, '')) continue;
    const folder = resolve(session.cwd);
    session.project = locations.get(folder)?.id ?? 'workspace:' + folder;
    projects[session.project] = locations.get(folder)?.label ?? basename(folder);
  }
  const sourceLocations = new Map([...sessions].map(session => [session.id, session.cwd && locations.get(resolve(session.cwd))]));
  const repoSources = new Map([...locations.values()].map(location => [location.id, location]));
  cursor = 0;
  const repoEntries = [...repoSources.values()];
  await Promise.all(Array.from({ length: Math.min(6, repoEntries.length) }, async () => {
    while (cursor < repoEntries.length) {
      const location = repoEntries[cursor++];
      const log = await git(location.folder, ['log', '--all', '--no-show-signature', '--format=%x00%H%x1f%ct%x1f%aE%x1f%(trailers:key=Co-authored-by,valueonly,separator=%x1e)%x1f%B']);
      const commits: Repo['commits'] = [];
      if (log) for (const line of log.split('\0')) {
        const [id, epoch, author, coauthors, body = ''] = line.split('\x1f');
        if (!/^[a-f0-9]{40,64}$/.test(id) || !/^\d+$/.test(epoch ?? '')) continue;
        const others = [...(coauthors ?? '').matchAll(/<([^<>]+)>/g)].map(match => match[1]);
        const authors = [...new Set([author, ...others].filter(Boolean).map(email => email.toLowerCase()))]
          .filter(email => !identities.has(email)).map(email => createHash('sha256').update(email).digest('hex').slice(0, 20));
        const subject = body.split('\n')[0];
        const pr = subject.match(/^Merge pull request #(\d+)\b/i) ?? subject.match(/\(#(\d+)\)\s*$/);
        const mr = body.match(/^See merge request [^\n!]*!(\d+)\s*$/im);
        const review = (pr || mr) ? (location.remote ?? location.id) + (pr ? '/pull/' + pr[1] : '/-/merge_requests/' + mr![1]) : undefined;
        commits.push({ id, t: Number(epoch) * 1000, authors, review });
      }
      repositories.set(location.id, { id: location.id, label: location.label, history: log !== undefined, commits });
    }
  }));
  const verified = new Map<string, string | undefined>();
  for (const event of events) {
    if (event.k !== 'commit') continue;
    const location = sourceLocations.get(event.s);
    if (!location || !event.target || !/^[a-f0-9]{7,40}$/.test(event.target)) { event.outcome = 'unknown'; continue; }
    const key = location.folder + ':' + event.target;
    if (!verified.has(key)) verified.set(key, await git(location.folder, ['rev-parse', '--verify', event.target + '^{commit}']));
    const sha = verified.get(key);
    event.outcome = sha && /^[a-f0-9]{40,64}$/.test(sha) ? 'success' : 'unknown';
    if (event.outcome === 'success') event.target = location.id + ':' + sha;
  }
  return { projects, repos: [...repositories.values()] };
}
