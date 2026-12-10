import type { Event, Session } from './types.ts';
import type { Repo } from './git.ts';

export function demo() {
  const sessions: Session[] = [];
  const events: Event[] = [];
  const projects = { 'repo:arcade': 'Compiler Karaoke', 'repo:cloud': 'Cloud of Theseus', 'workspace:lab': 'Soup Tracker' };
  const repos: Repo[] = [{ id: 'repo:arcade', label: projects['repo:arcade'], history: true, commits: [] }];
  const day = (month: number, date: number, hour = 20) => Date.UTC(2026, month - 1, date, hour);
  function session(id: string, provider: Session['provider'], project?: string, parent?: string) {
    const s = { id, provider, project, parent, child: Boolean(parent), surface: provider === 'claude' ? 'Claude Code' : 'Codex Desktop', path: 'Synthetic demo' };
    sessions.push(s); return s;
  }
  function add(s: Session, t: number, k: Event['k'], options: Partial<Event> = {}) {
    const at = events.length + 1;
    events.push({ s: s.id, id: 'demo-' + at, t, k, at, ...options });
  }
  const dates = [day(1, 3), day(1, 4), day(1, 10), day(2, 2), day(2, 2), day(2, 3), day(2, 4), day(5, 20), day(5, 21), day(9, 2), day(10, 5), day(10, 5), day(11, 14)];
  dates.forEach((date, index) => {
    const provider = index % 2 ? 'claude' : 'openai';
    const model = provider === 'claude' ? 'claude-sonnet-4-6' : 'gpt-6.2-sol';
    const project = index % 3 === 0 ? 'repo:arcade' : index % 3 === 1 ? 'repo:cloud' : 'workspace:lab';
    const root = session('demo-' + index, provider, project);
    for (let i = 0; i < 2 + index % 4; i++) {
      const time = date + (index * 15 + i * 100) * 1000;
      add(root, time, 'human', { terms: [i ? 'fix' : 'build'], curses: (i + index) % 4 === 1 ? ['wtf','damn','damn'] : [], prof: (i + index) % 4 === 1 ? 3 : 0, scold: i === 1 && index % 4 === 0, sure: index === 7, quick: index === 0 });
      add(root, time + 6000, 'answer', { model, replies: i === 1 ? [index % 3 ? "you're right" : 'good catch'] : [] });
      add(root, time + 5000, 'usage', { model, u: { fresh: 16500 * (i + 1), read: 89000 * i, write: provider === 'claude' ? 22000 : 0, longWrite: 0, output: 1210, reasoning: 690, requests: 1, hits: Number(i > 0) } });
    }
    if (index === 0) {
      for (let i = 0; i < 9; i++) add(root, date + 4000 + i, 'edit', { target: 'edit-' + i });
      add(root, date, 'start');
      add(root, date + 10000, 'launch');
      add(root, date + 20000, 'review', { environment: 'PR', target: 'demo-pr' });
    }
    if (index === 6) {
      for (let i = 0; i < 4; i++) {
        const child = session('demo-agent-' + i, provider, project, i === 3 ? 'demo-agent-0' : root.id);
        add(i === 3 ? sessions.find(item => item.id === 'demo-agent-0')! : root, date + i * 1000, 'spawn', { target: child.id });
        add(child, date + i * 1000 + 500, 'usage', { model, u: { fresh: 28000, read: 95000, write: 0, output: 940, requests: 1, hits: 1 } });
        add(root, date + 6000 + i, 'complete', { target: child.id });
      }
    }
    if (project === 'repo:arcade') {
      const id = 'synthetic-commit-' + index;
      add(root, date + 220000, 'commit', { target: id, outcome: 'success' });
      repos[0].commits.push({ id, t: date + 220000, authors: index % 2 ? ['synthetic-author'] : [] });
    }
    if (index === 9) {
      add(root, date + 250000, 'deploy', { target: 'demo-release', environment: 'production', outcome: 'failure' });
      add(root, date + 350000, 'deploy', { target: 'demo-release', environment: 'production', outcome: 'success' });
      for (let i = 0; i < 4; i++) add(root, date + 7000 * i, 'test', { target: 'demo-test', outcome: i === 3 ? 'success' : 'failure' });
    }
  });
  return { sessions, events, rows: [], sourceFiles: [], projects, repos };
}
