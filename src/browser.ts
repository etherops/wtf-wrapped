(async () => {
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const endpoint = location.pathname === '/demo' ? '/api/demo' : '/api/story';
async function loadStory() {
  for (;;) {
    const response = await fetch(endpoint);
    const result = await response.json();
    if (response.status === 202) {
      $('startup-message').textContent = result.message;
      await new Promise(resolve => setTimeout(resolve, 1000));
    } else if (response.ok) return result;
    else throw new Error(result.message || 'WTF Wrapped could not load your story.');
  }
}
const data = await loadStory();
const html = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const num = (value: number) => Math.abs(value) >= 1e6 ? spoken(value) : Intl.NumberFormat().format(value);
const usd = (value: number) => Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
const pct = (a: number, b: number) => b ? new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(a / b) : '—';
const dayMs = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const serial = (label: string) => Date.parse(label);
const zone = new Intl.DateTimeFormat('en-CA', { timeZone: data.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: data.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = (ms: number) => {
  const parts = Object.fromEntries(zone.formatToParts(ms).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
};
const time = (ms: number) => day(ms) + ' ' + clock.format(ms);
const n = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const sessions = new Map<string, any>(data.sessions.map((item: any) => [item.id, item]));
const allEvents: any[] = data.events.filter((event: any) => event.t <= data.cutoff);
const chapterList = [
  ['intro', 'Your year'], ['harness','Favorite harness'], ['marathon','Longest session'], ['hours','Peak hour'], ['rhythm', 'On repeat'], ['projects', 'Side quests'], ['models', 'Top model'],
  ['tokens', 'Token burn'], ['cost', 'API cost'], ['cache', 'Cache hits'], ['agents', 'Entourage'],
  ['incidents', 'Hot mic'], ['words','Swear jar'], ['replies','Talk-back charts'], ['shipped', 'Git history'], ['launch','Apps launched'], ['reviews','PRs/MRs'], ['awards', 'Awards'], ['share', 'Share'],
];
const localKey = 'wtf-wrapped:' + (data.demo ? 'demo' : 'private');
let stored;
try { stored = JSON.parse(localStorage.getItem(localKey) ?? '{}'); } catch { stored = {}; }
const settings = {
  merges: { ...data.settings.merges, ...stored?.merges },
  status: { ...data.settings.status, ...stored?.status },
  dismissed: new Set<string>([...data.settings.dismissed, ...(stored?.dismissed ?? [])]),
};
let tone = stored?.tone ?? 'gentle';
let incidentHidden = Boolean(stored?.incidentHidden);
let modelOrder = 'answers';
let projectFilter = 'all';
let selectedDay = '';
let selectedAward = 'auto';
let selectedCards: string[] = ['tokens','harness','new-repos','reviews','cache-hits','cost','agents','streak','model','peak-hour','talkback','deploys','sessions','days','projects','comebacks'];
let shareLayout = 'feed';
let shareMessage = '';
const byDay = new Map<number, string>();
const dateOf = (event: any) => {
  if (!byDay.has(event.t)) byDay.set(event.t, day(event.t));
  return byDay.get(event.t)!;
};
const save = () => {
  try {
    localStorage.setItem(localKey, JSON.stringify({ ...settings, dismissed: [...settings.dismissed], tone, incidentHidden }));
    return true;
  } catch { return false; }
};
const chapterId = () => {
  const id = location.hash.slice(1);
  return chapterList.some(([key]) => key === id) ? id : 'intro';
};
const statusFor = (key: string, end: string) => {
  const item = settings.status[key];
  return typeof item?.date === 'string' && item.date <= end ? item : undefined;
};
function projectKey(key?: string) {
  const seen = new Set();
  while (key && typeof settings.merges[key] === 'string' && Object.hasOwn(data.projects, settings.merges[key]) && !seen.has(key)) {
    seen.add(key); key = settings.merges[key];
  }
  return key;
}
const visits = allEvents.filter(event => event.k === 'human' || event.k === 'session');
const years = [...new Set(visits.map(event => dateOf(event).slice(0, 4)))].sort().reverse() as string[];
const today = day(data.cutoff);
const defaultYear = years.includes(today.slice(0, 4)) ? today.slice(0, 4) : years[0] ?? today.slice(0, 4);
const period = $<HTMLSelectElement>('period');
period.innerHTML = [...new Set([...(data.year && /^\d{4}$/.test(data.year) ? [data.year] : []), ...years, defaultYear])]
  .map(year => '<option>' + html(year) + '</option>').join('') + '<option value="all">All time</option><option value="custom">Custom dates</option>';
period.value = data.year ?? defaultYear;
$('zone').textContent = data.timezone;
$('privacy').textContent = data.demo ? 'SYNTHETIC DEMO' : 'PRIVATE • LOCAL';
const dateInput = (id: string) => $<HTMLInputElement>(id);
dateInput('from').value = visits.length ? dateOf(visits[0]) : today;
dateInput('through').value = today;
let customStart = dateInput('from').value;
let customEnd = today;

function bounds() {
  if (period.value === 'all') return { from: allEvents.length ? dateOf(allEvents[0]) : today, end: today, label: 'All time' };
  if (period.value === 'custom') return { from: customStart, end: customEnd < today ? customEnd : today, label: customStart + ' – ' + customEnd };
  const end = period.value + '-12-31';
  return { from: period.value + '-01-01', end: end < today ? end : today, label: period.value };
}
function addTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value); else map.set(key, [value]);
}

function summarize() {
  const range = bounds();
  const events = allEvents.filter(event => { const date = dateOf(event); return date >= range.from && date <= range.end; });
  const roots = new Set<string>();
  const human: any[] = [];
  const answers: any[] = [];
  const days = new Map<string, any[]>();
  const matching = new Map<string, any[]>();
  const useRows = new Map<string, any>();
  const refs = new Map<string, string>();
  const usage = { fresh: 0, read: 0, write: 0, output: 0, reasoning: 0, reasoningRecords: 0, requests: 0, hits: 0, reviews: 0, priced: 0, unpriced: 0, cost: 0, savings: 0, total: 0, records: 0 };
  let unknownModel = 0;
  const agentEdges = new Map<string, { id: string; parent: string }>();
  const confirmedComplete = new Set<string>();
  const agentRoots = new Set<string>();
  const releaseKeys = new Set<string>();
  const deploys: any[] = [];
  const commitKeys = new Set<string>();
  const commits: any[] = [];
  const intervals: [number, number][] = [];
  const previous = new Map<string, number>();
  for (const event of events) {
    const session = sessions.get(event.s);
    if (!session) continue;
    addTo(matching, event.s, event);
    const child = session.child;
    if (child && session.parent && event.k !== 'session') agentEdges.set(session.id, { id: session.id, parent: session.parent });
    if (!child && ['human', 'answer', 'session'].includes(event.k)) roots.add(event.s);
    if (!child && event.k === 'human') {
      human.push(event);
      addTo(days, dateOf(event), event);
    }
    if (!child && event.k === 'answer') {
      answers.push(event);
      if (!event.model) unknownModel++;
    }
    if (['human', 'answer', 'usage', 'test', 'edit', 'commit', 'deploy', 'spawn', 'complete'].includes(event.k)) {
      const before = previous.get(event.s);
      if (before !== undefined && event.t - before <= 300000) intervals.push([before, event.t]);
      previous.set(event.s, event.t);
    }
    if (event.model && ((!child && event.k === 'answer') || event.u)) refs.set(event.model, data.modelAliases[event.model] ?? event.model);
    if (event.u || (event.k === 'answer' && !child && event.model)) {
      // Usage without a model still contributes to overall totals.
      const key = event.model ? (refs.get(event.model) ?? event.model) : '';
      let row = useRows.get(key);
      if (!row) {
        row = { model: key, raw: new Set(), answers: 0, sessions: new Set(), tokens: 0, unpriced: 0, priced: 0, cost: 0, read: 0, input: 0, hits: 0, requests: 0 };
        useRows.set(key, row);
      }
      if (event.model) row.raw.add(event.model);
      if (event.k === 'answer' && !child) { row.answers++; row.sessions.add(event.s); }
      if (event.u) {
        const u = event.u;
        const input = n(u.fresh) + n(u.read) + n(u.write);
        const total = input + n(u.output);
        row.hits += n(u.hits); row.requests += n(u.requests);
        row.tokens += total; row.read += n(u.read); row.input += input;
        usage.total += total; usage.records++;
        for (const name of ['fresh', 'read', 'write', 'output', 'reasoning', 'requests', 'hits'] as const) usage[name] += n(u[name]);
        if (typeof u.reasoning === 'number') usage.reasoningRecords++;
        if (typeof u.estimatedUsd === 'number') {
          row.cost += u.estimatedUsd; row.priced += total; usage.cost += u.estimatedUsd; usage.priced += total; usage.savings += n(u.cacheDeltaUsd);
        } else { row.unpriced += total; usage.unpriced += total; }
        if (event.model === 'codex-auto-review') usage.reviews += total;
      }
    }
    if (event.k === 'spawn' && event.target) {
      const target = event.target.includes(':') || data.demo ? event.target : session.provider + ':' + event.target;
      if (target !== session.id) agentEdges.set(target, { id: target, parent: session.id });
    }
    if (event.k === 'complete' && event.target) confirmedComplete.add(event.target.includes(':') || data.demo ? event.target : session.provider + ':' + event.target);
    if (event.k === 'commit' && event.outcome === 'success' && !commitKeys.has(event.target)) {
      commitKeys.add(event.target); commits.push(event);
    }
    if (event.k === 'deploy') {
      const identity = [projectKey(session.project) ?? session.id, event.environment, event.target].join('\0');
      if (event.outcome !== 'success' || !releaseKeys.has(identity)) deploys.push(event);
      if (event.outcome === 'success') releaseKeys.add(identity);
    }
  }
  let active = 0;
  let endInterval = -Infinity;
  for (const [from, end] of intervals.sort((a, b) => a[0] - b[0])) {
    active += Math.max(0, end - Math.max(from, endInterval));
    endInterval = Math.max(endInterval, end);
  }
  let streak = 0;
  let high = 0;
  let previousDay = -Infinity;
  for (const date of [...days.keys()].sort()) {
    const ms = serial(date);
    streak = ms - previousDay === dayMs ? streak + 1 : 1;
    high = Math.max(high, streak); previousDay = ms;
  }
  const busiest = [...days].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];

  const projects = new Map<string, any>();
  for (const event of allEvents) {
    const date = dateOf(event);
    if (date > range.end) break;
    const session = sessions.get(event.s);
    if (!session || session.child || !['human', 'start', 'stop'].includes(event.k)) continue;
    const key = projectKey(session.project);
    if (!key) continue;
    let item = projects.get(key);
    if (!item) {
      item = { key, label: data.projects[key] ?? 'Workspace', dates: new Set<string>(), providers: new Set<string>(), returns: [], evidence: [], started: [], stopped: [], state: 'active' };
      projects.set(key, item);
    }
    if (event.k === 'human') {
      if (!item.dates.has(date)) {
        const gap = item.last ? (serial(date) - serial(item.last)) / dayMs : 0;
        if (gap >= 30 && date >= range.from) item.returns.push({ gap, event });
        item.dates.add(date); item.last = date;
      }
      if (date >= range.from) {
        item.providers.add(session.provider);
        if (item.evidence.length < 5) item.evidence.push(event);
      }
    } else if (event.k === 'start') item.started.push(date);
    else item.stopped.push({ date, state: ['finished', 'paused', 'abandoned'].includes(event.outcome) ? event.outcome : 'stopped' });
  }
  for (const item of projects.values()) {
    item.first = item.dates.values().next().value;
    const override = statusFor(item.key, range.end);
    const explicit = [item.stopped.at(-1), override].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
    item.state = explicit?.state ?? (item.dates.size >= 2 && (serial(range.end) - serial(item.last)) / dayMs >= 30 ? 'sleeper' : 'active');
    item.startedInRange = item.started.some((date: string) => date >= range.from && date <= range.end);
    item.stoppedInRange = Boolean(explicit?.date >= range.from && explicit?.date <= range.end && explicit.state !== 'active');
    item.observed = item.evidence.length > 0;
  }
  const projectList = [...projects.values()].filter(item => item.observed || item.startedInRange || item.stoppedInRange || (period.value !== 'custom' && item.state === 'sleeper'))
    .sort((a, b) => (b.last ?? '').localeCompare(a.last ?? '') || a.label.localeCompare(b.label));
  const repoIds = new Set<string>();
  for (const id of roots) {
    const project = sessions.get(id)?.project;
    if (project?.startsWith('repo:')) repoIds.add(project);
  }
  const others = new Set();
  const repositoryCommits = new Set();
  const reviewsFound = new Map<string,string>();
  for (const e of events) if (e.k === 'review' && e.target) reviewsFound.set(e.target.replace(/^https?:\/\//,''), 'Opened in session');
  const newRepos: string[] = [];
  let historyRepos = 0;
  for (const repo of data.repos) {
    if (repo.history) historyRepos++;
    const first = repo.commits.reduce((t: number,c: any) => Math.min(t,c.t),Infinity);
    if (first <= data.cutoff && day(first) >= range.from && day(first) <= range.end) newRepos.push(repo.label);
    for (const commit of repo.commits) {
      const date = day(commit.t);
      if (commit.t > data.cutoff || date < range.from || date > range.end) continue;
      if (commit.review) reviewsFound.set(commit.review,'Recorded in Git history');
      repositoryCommits.add(repo.id + ':' + commit.id);
      for (const author of commit.authors) others.add(author);
    }
  }
  const agents = [...agentEdges.values()];
  const depths = new Map<string, number>();
  for (const agent of agents) {
    const seen = new Set([agent.id]);
    let ptr = agent.parent;
    while (agentEdges.has(ptr) && !seen.has(ptr)) {
      seen.add(ptr); ptr = agentEdges.get(ptr)!.parent;
    }
    if (seen.has(ptr)) continue;
    agentRoots.add(ptr);
    depths.set(agent.id, seen.size);
  }
  const scolds = human.filter(event => event.scold && !settings.dismissed.has(event.id));
  const spicy = human.filter(event => event.prof > 0 && !settings.dismissed.has(event.id));
  const swearCount = spicy.reduce((sum, event) => sum + event.prof, 0);
  const awards: { id: string; name: string; line: string; evidence: any[]; priority: number }[] = [];
  const award = (id: string, name: string, line: string, evidence: any[], priority: number) => {
    awards.push({ id, name, line, evidence, priority });
  };
  for (const [id, list] of matching) {
    if (sessions.get(id)?.child) continue;
    const quick = list.find(event => event.k === 'human' && event.quick);
    const edits = [...new Map(list.filter(event => event.k === 'edit').map(event => [event.target, event])).values()];
    if (quick && edits.length >= 5) award('quick', 'The Smallest Possible Change', 'One quick fix. ' + num(edits.length) + ' files entered the chat.', [quick, ...edits], 10);
    const reassurance = list.filter(event => event.k === 'human' && event.sure);
    if (reassurance.length >= 3) award('sure', 'The Reassurance Pipeline', 'Trust, but verify. Then verify the verification.', reassurance, 6);
    const answered = [...new Map(list.filter(event => event.k === 'answer' && event.model).map(event => [data.modelAliases[event.model] ?? event.model, event])).values()];
    if (answered.length >= 3) award('audition', 'The Model Audition', 'One conversation. ' + num(answered.length) + ' models auditioned.', answered, 7);
    const tests = new Map<string, any[]>();
    for (const event of list) if (event.k === 'test') addTo(tests, event.target, event);
    const recovery = [...tests.values()].flatMap(sequence => sequence.map((event, index) => event.outcome === 'success' && index >= 3
      && sequence.slice(index - 3, index).every(retry => retry.outcome === 'failure') ? sequence.slice(index - 3, index + 1) : null)).find(Boolean);
    if (recovery) award('green', 'Green on the Fourth Try', 'The first three runs were character development.', recovery, 9);
    const late = list.find(event => event.k === 'commit' && event.outcome === 'success' && clock.format(event.t) === '23:59');
    if (late) award('midnight', 'The 11:59 Club', 'A verified commit at 23:59. Technically today.', [late], 8);
    const firstCommit = list.find(event => event.k === 'commit' && event.outcome === 'success');
    const inputs = list.filter(event => event.k === 'human');
    if (firstCommit && inputs.length && inputs.every(event => event.prof === 0)) award('quiet', 'The Quiet Professional', 'A verified commit and zero recorded swear words in the same session.', [firstCommit, ...inputs], 5);
  }
  const children = new Map<string, typeof agents>();
  for (const agent of agents) addTo(children, agent.parent, agent);
  for (const root of agentRoots) {
    const direct = children.get(root) ?? [];
    if (direct.length >= 3) {
      const nested = direct.some(agent => children.has(agent.id));
      const evidence = [...(matching.get(root) ?? []).filter(event => event.k === 'spawn'), ...direct.flatMap(agent => (matching.get(agent.id) ?? []).slice(0, 1))];
      award('committee', 'The Committee to Rename a Variable', nested ? 'You delegated delegation.' : 'Somehow this became a meeting.', evidence, 8);
    }
  }
  for (const item of projectList) for (const comeback of item.returns) if (comeback.gap >= 60) award('lazarus', 'The Lazarus Repo', num(comeback.gap) + ' days later, the tab was still open.', [comeback.event], 9);
  const categories: Record<string, string> = { quick: 'rhythm', sure: 'incidents', audition: 'models', green: 'shipped', midnight: 'shipped', quiet: 'shipped', committee: 'agents', lazarus: 'projects' };
  const picked = new Set<string>();
  const rankedAwards = awards.sort((a, b) => b.priority - a.priority || b.evidence.length - a.evidence.length || a.id.localeCompare(b.id))
    .filter(item => { const category = categories[item.id]; if (picked.has(category) || (category === 'incidents' && incidentHidden)) return false; picked.add(category); return true; }).slice(0, 3);
  return {
    reviewsFound, newRepos, range, events, roots, human, answers, days, high, busiest, usage, useRows, unknownModel, agents, children, agentRoots, depths, confirmedComplete,
    projects: projectList, repoIds, commits, deploys, others, repositoryCommits, historyRepos, spicy, scolds, swearCount, active, rankedAwards, matching,
  };
}

type Stats = ReturnType<typeof summarize>;
const stat = (label: string, value: string | number) => '<div class="stat"><strong>' + html(value) + '</strong><span class="stat-label">' + html(label) + '</span></div>';
const metric = (label: string, value: number) => stat(label, num(value));
const list = (rows: string[]) => rows.length ? '<ul class="rows">' + rows.map(row => '<li>' + row + '</li>').join('') + '</ul>' : '<p class="quiet">No matching records.</p>';
const headline = (kicker: string, title: string, subtitle: string) => '<div class="kicker">' + html(kicker) + '</div><h1 tabindex="-1">' + html(title) + '</h1><p class="lead">' + html(subtitle) + '</p>';
const evidence = (events: any[], cap = 12) => list(events.slice(0, cap).map(event => {
  const session = sessions.get(event.s);
  return '<strong>' + html(time(event.t)) + '</strong> · ' + html(session?.surface ?? '') + ' · ' + html(event.k) +
    '<div class="quiet">' + html(data.sourceFiles?.[event.sourceFile] ?? session?.path ?? '') + (event.at ? ' · record ' + num(event.at) : '') + '</div>';
}));
const detail = (rule: string, events: any[] = []) => '<details class="details"><summary>How counted</summary><p>' +
  html(rule) + '</p>' + (events.length ? '<h3>Local evidence samples</h3>' + evidence(events) : '') + '</details>';
const blank = (message: string) => '<p class="quiet">' + html(message) + '</p>';

function overview(stats: Stats) {
  const first = stats.events[0];
  const last = stats.events.at(-1);
  const surfaces = new Map<string, { sessions: number; metadataOnly: number; messages: number; answers: number }>();
  for (const id of stats.roots) {
    const surface = sessions.get(id)?.surface ?? 'Surface unknown';
    const row = surfaces.get(surface) ?? { sessions: 0, metadataOnly: 0, messages: 0, answers: 0 };
    row.sessions++;
    const records = stats.matching.get(id) ?? [];
    const messages = records.filter(event => event.k === 'human').length;
    const answers = records.filter(event => event.k === 'answer').length;
    if (!messages && !answers) row.metadataOnly++;
    row.messages += messages;
    row.answers += answers;
    surfaces.set(surface, row);
  }
  return headline(data.demo ? 'SYNTHETIC DEMO • ' + stats.range.label : 'YOUR LOCAL HARNESS • ' + stats.range.label,
    'Your year in code', stats.roots.size ? 'Your activity across local harnesses.' : 'No activity in this period.') +
    (stats.roots.size ? '' :
      '<p>Open Sources &amp; coverage to check discovered folders. You can also <a href="/demo">play the demo</a>.</p>') +
    (first ? blank('Observed ' + dateOf(first) + ' through ' + dateOf(last) + ' · ' + data.timezone) : '') +
    (surfaces.size ? '<h2>Sessions by surface</h2>' + list([...surfaces]
      .sort(([left, a], [right, b]) => b.sessions - a.sessions || left.localeCompare(right))
      .map(([name, row]) => '<div class="row-head"><strong>' + html(name) + '</strong><span>' + num(row.sessions) + ' sessions</span></div>' +
        blank(num(row.messages) + ' messages · ' + num(row.answers) + ' final answers' +
          (row.metadataOnly ? ' · ' + num(row.metadataOnly) + ' with metadata only' : '')))) : '') +
    detail('Sessions are distinct root conversations with a human message, a final answer or verified desktop metadata in this period. Active days and project activity require a recorded human message. Git-backed workspaces share a repo identity.', stats.human);
}
function activityCalendar(stats: Stats) {
  const end = serial(stats.range.end);
  const from = Math.max(serial(stats.range.from), end - 370 * dayMs);
  const leading = Number.isFinite(from) ? new Date(from).getUTCDay() : 0;
  const focus = stats.days.has(selectedDay) ? selectedDay : stats.busiest?.[0];
  const squares = Array.from({ length: leading }, () => '<span class="day placeholder" aria-hidden="true"></span>');
  for (let ms = from; ms <= end; ms += dayMs) {
    const date = iso(ms);
    const count = stats.days.get(date)?.length ?? 0;
    squares.push(count ? '<button class="day" type="button" aria-pressed="' + (date === focus) + '" data-day="' + date + '" data-level="' + Math.min(4, Math.ceil(Math.log2(count + 1))) +
      '" aria-label="' + date + ', ' + count + ' messages" title="' + date + ' · ' + count + ' messages"></button>' :
      '<span class="day blank" title="' + date + ' · no recorded messages" aria-hidden="true"></span>');
  }
  return '<section class="activity-calendar"><h2>Daily activity</h2><div class="heatmap" aria-label="Daily user messages">' + squares.join('') + '</div><div class="calendar-footer"><p aria-live="polite">' +
    (focus ? html(focus) + ' · ' + num(stats.days.get(focus)!.length) + ' messages' : 'No recorded messages') + '</p><span class="calendar-key">Less ' + [0,1,2,3,4].map(level => '<i class="day" data-level="' + level + '"></i>').join('') + ' More</span></div></section>';
}
function rhythm(stats: Stats) {
  const focus = selectedDay || stats.busiest?.[0];
  const focusEvents = focus ? stats.days.get(focus) ?? [] : [];
  return headline('ACTIVITY', 'It was a quick fix', stats.busiest ? 'Busiest day was ' + stats.busiest[0] + ' with ' + num(stats.busiest[1].length) + ' messages.' : 'No human messages in this period.') +
    (focus ? '<h2>' + html(focus) + '</h2>' + evidence(focusEvents, 24) : '') +
    detail('Active time unions gaps of up to five minutes between recorded events in each conversation. Concurrent work overlaps count once.', focusEvents);
}
function projects(stats: Stats) {
  const p = stats.projects;
  const states = ['all', 'active', 'sleeper', 'paused', 'finished', 'abandoned', 'stopped'];
  const visible = projectFilter === 'all' ? p : p.filter(item => item.state === projectFilter);
  return headline('PROJECTS', 'The project shelf', 'Some made it to production. Some made it to a very elaborate README.') +
    '<label>Show <select id="project-filter">' + states.map(state => '<option ' + (projectFilter === state ? 'selected' : '') + '>' + state + '</option>').join('') + '</select></label>' +
    list(visible.map(item => '<div class="row-head"><strong>' + html(item.label) + '</strong><span class="quiet">' + html(item.state) + '</span></div>' +
      blank([item.first && 'First seen ' + item.first, item.last && 'Last seen ' + item.last, item.returns.length && 'Comeback after ' + item.returns.at(-1).gap + ' days'].filter(Boolean).join(' · ')) +
      '<details><summary>Activity and labels</summary>' + evidence(item.evidence, 5) + '<div class="controls"><label>Status <select data-project="' +
      html(item.key) + '">' + states.slice(1).filter(state => !['sleeper', 'stopped'].includes(state)).map(state =>
      '<option' + (item.state === state ? ' selected' : '') + '>' + state + '</option>').join('') +
      '</select></label><label>Merge into <select data-merge="' + html(item.key) + '"><option value="">Choose project</option>' +
      Object.entries(data.projects).filter(([key]) => projectKey(key) !== item.key).sort((a, b) => String(a[1]).localeCompare(String(b[1])))
        .map(([key, label]) => '<option value="' + html(key) + '">' + html(label) + '</option>').join('') + '</select></label></div></details>')) +
    '<div class="controls"><button id="labels-download" type="button">Export local labels</button><button id="undo-merge" type="button"' +
    (Object.keys(settings.merges).length ? '' : ' disabled') + '>Undo last merge</button></div>' +
    detail('First seen uses all loaded human history through the cutoff. Start and stop require explicit evidence, with manual labels counted by their date. A sleeper has activity on at least two days and a 30-day gap. A comeback is an observed return after that gap.', p.flatMap(item => item.evidence));
}
function models(stats: Stats) {
  const field = modelOrder === 'sessions' ? 'sessions' : modelOrder === 'tokens' ? 'tokens' : 'answers';
  const count = (item: any): number => field === 'sessions' ? item.sessions.size : n(item[field]);
  const models = [...stats.useRows.values()].filter(item => item.model && count(item)).sort((a, b) => count(b) - count(a) || a.model.localeCompare(b.model));
  const switches = [...stats.matching].flatMap(([id, events]) => {
    if (sessions.get(id)?.child) return [];
    const sequence: any[] = [];
    for (const event of events) if (event.k === 'answer' && event.model && sequence.at(-1)?.model !== event.model) sequence.push(event);
    return sequence.length > 1 ? [sequence] : [];
  });
  return headline('MODELS', 'Meet the band', models.length ? models[0].model + ' leads by ' + field + '.' : 'Model identity is unavailable for these records.') +
    '<label>Rank by <select id="model-order">' + ['answers', 'sessions', 'tokens'].map(key =>
      '<option' + (key === modelOrder ? ' selected' : '') + '>' + key + '</option>').join('') + '</select></label>' +
    list(models.map(item => '<div class="row-head"><strong>' + html(item.model) + '</strong><strong>' + num(count(item)) + '</strong></div>' +
      '<div class="meter" aria-hidden="true"><span style="width:' + count(item) / count(models[0]) * 100 + '%"></span></div>' +
      blank([...item.raw].join(', ')))) +
    blank(num(stats.answers.length - stats.unknownModel) + ' of ' + num(stats.answers.length) + ' final answers identify a model.') +
    '<details><summary>' + num(switches.length) + ' sessions with model switches</summary>' +
    list(switches.slice(0, 30).map(sequence => html(sequence.map(event => event.model).join(' → ')) + evidence(sequence, 12))) + '</details>' +
    detail('Answer and session rankings use identifiable model IDs and combine dated snapshots under the same family. Token rankings include model telemetry from child runs. Unknown model usage is listed in the token tab.', stats.answers.filter(event => event.model));
}
function storyStandings(title: string, rows: [string,number][], denominator: number) {
  if (!rows.length) return '';
  return '<section class="story-standings"><h2>' + html(title) + '</h2><ol>' + rows.map(([label,count],i) =>
    '<li><span>' + (i+1) + '</span><strong>' + html(label) + '</strong><span>' + num(count) + ' · ' + pct(count,denominator) + '</span></li>').join('') + '</ol></section>';
}
function chapterHighlights(id: string, stats: Stats) {
  const panel = (...items: string[]) => '<div class="usage-highlights">' + items.join('') + '</div>';
  switch (id) {
    case 'intro': return panel(metric('Sessions', stats.roots.size), metric('Active days', stats.days.size), metric('Projects touched', stats.projects.filter(p => p.observed).length),
      metric('Your messages', stats.human.length), metric('Final answers', stats.answers.length), metric('Repos in session history', stats.repoIds.size));
    case 'rhythm': return panel(metric('Active days', stats.days.size), metric('Messages on busiest day',stats.busiest?.[1].length ?? 0), stat('Estimated active time', (stats.active / 3600000).toFixed(1) + 'h'));
    case 'projects': return panel(metric('First seen', stats.projects.filter(item => item.first && item.first >= stats.range.from).length),
      metric('Recorded starts', stats.projects.filter(item => item.startedInRange).length), metric('Recorded stops', stats.projects.filter(item => item.stoppedInRange).length),
      metric('Comebacks', stats.projects.reduce((sum, item) => sum + item.returns.length, 0)), metric('Sleepers', stats.projects.filter(item => item.state === 'sleeper').length),
      metric('Marked abandoned', stats.projects.filter(item => item.stoppedInRange && item.state === 'abandoned').length), metric('Multiple model providers', stats.projects.filter(item => item.providers.size > 1).length));
    case 'agents': return panel(metric('Child runs', stats.agents.length), metric('Max depth', [...stats.depths.values()].reduce((best, depth) => Math.max(best, depth), 0)),
      metric('Max fan-out', [...stats.children.values()].reduce((best, list) => Math.max(best, list.length), 0)),
      metric('Confirmed completed', stats.agents.filter(agent => stats.confirmedComplete.has(agent.id)).length));
    case 'incidents': return incidentHidden ? '' : panel(metric(tone === 'clean' ? 'Strong language matches' : 'Swear words', stats.swearCount),
      metric(tone === 'clean' ? 'Messages with strong language' : 'Spicy messages', stats.spicy.length),
      metric('Direct scolding matches', stats.scolds.length), stat('Matched per 100 human messages', stats.human.length ? (stats.spicy.length / stats.human.length * 100).toFixed(1) : '—'));
    case 'shipped': return panel(metric('Harness-linked commits verified', stats.commits.length), stat('Repo history commits', stats.historyRepos ? num(stats.repositoryCommits.size) : '—'),
      stat('Other Git contributors', stats.historyRepos ? num(stats.others.size) : '—'),
      stat('Verified deployments', stats.deploys.length ? num(stats.deploys.filter(e => e.outcome === 'success').length) : '—'),
      stat('Failed deploy attempts', stats.deploys.length ? num(stats.deploys.filter(e => e.outcome === 'failure').length) : '—'),
      stat('Unknown deploy outcomes', stats.deploys.length ? num(stats.deploys.length - stats.deploys.filter(e => e.outcome === 'success').length - stats.deploys.filter(e => e.outcome === 'failure').length) : '—'));
    case 'awards': return stats.rankedAwards.map(w => '<div class="earned-award"><strong>★ ' + html(w.name) + '</strong><p>' + html(w.line) + '</p></div>').join('');
    case 'models': {
      const known = stats.answers.filter(e => e.model);
      const switches = [...stats.matching].filter(([id,events]) => !sessions.get(id)?.child && new Set(events.filter(e => e.k === 'answer' && e.model).map(e => e.model)).size > 1);
      const topFive = [...stats.useRows.values()].filter(row => row.model && row.answers).sort((a,b) => b.answers-a.answers || a.model.localeCompare(b.model)).slice(0,5);
      const leaders = '<ol class="model-leaders" aria-label="Top five models by final answers">' + topFive.map((row,i) =>
        '<li><span>' + (i+1) + '</span><strong>' + html(row.model) + '</strong><span>' + num(row.answers) + ' answers</span></li>').join('') + '</ol>';
      return panel(metric('Models answering',new Set(known.map(e => data.modelAliases[e.model] ?? e.model)).size),stat('Replies with model ID',pct(known.length,stats.answers.length)),metric('Sessions with model switches',switches.length)) + leaders;
    }
    case 'launch': return panel(metric('Successful deployments',stats.deploys.filter(e => e.outcome === 'success').length),metric('Failed deployments',stats.deploys.filter(e => e.outcome === 'failure').length),metric('Local server starts',stats.events.filter(e => e.k === 'launch').length)) +
      '<ul class="launch-apps" aria-label="Apps launched">' + [...stats.newRepos].sort((a,b) => a.localeCompare(b)).map(name => '<li>' + html(name) + '</li>').join('') + '</ul>';
    case 'reviews': return panel(metric('Seen in Git history',[...stats.reviewsFound.values()].filter(v => v === 'Recorded in Git history').length),metric('Additional requests from sessions',[...stats.reviewsFound.values()].filter(v => v === 'Opened in session').length));
    case 'harness': {
      const rows = ranking(stats.human.map(e => sessions.get(e.s).surface));
      return panel(metric('Active harnesses', rows.length), metric('Your messages', stats.human.length)) +
        '<ol class="harness-ranking" aria-label="All harnesses by user messages">' + rows.map(([name,count]) =>
          '<li><strong>' + html(name) + '</strong><span>' + num(count) + ' · ' + pct(count,stats.human.length) + '</span></li>').join('') + '</ol>';
    }
    case 'hours': return panel(metric('Active days',stats.days.size),stat('Between midnight and 6 am',pct(stats.human.filter(e => Number(clock.format(e.t).slice(0,2))<6).length,stats.human.length)));
    case 'marathon': {
      const threads = ranking(stats.human.map(e => e.s));
      return panel(metric('Conversations with prompts',threads.length),stat('Average prompts per conversation',threads.length ? (stats.human.length/threads.length).toFixed(1) : '—')) +
        '<ol class="model-leaders" aria-label="Top five longest conversations">' + threads.slice(0,5).map(([id,count],i) => {
          const session = sessions.get(id);
          return '<li><span>' + (i+1) + '</span><strong>' + html(data.projects[session.project] ?? session.surface) + ' · ' + html(dateOf(stats.matching.get(id)![0])) + '</strong><span>' + num(count) + ' messages</span></li>';
        }).join('') + '</ol>';
    }
    case 'words': return incidentHidden ? '' : panel(metric('Distinct swear words',swearRanking(stats).length),metric('Total swear words',stats.swearCount)) + storyStandings('Swear jar standings',swearRanking(stats),stats.swearCount);
    case 'replies': {
      const matched = stats.answers.filter(e => e.replies?.length);
      return panel(metric('Replies with a concession',matched.length),stat('Share of final replies',pct(matched.length,stats.answers.length))) + storyStandings('Talk-back standings',ranking(matched.flatMap(e => e.replies)),stats.answers.length);
    }
    default: return usageHighlights(id,stats);
  }
}
function usageHighlights(id: string, stats: Stats) {
  const u = stats.usage;
  const amount = (value: number) => u.records ? spoken(value) : '—';
  let items: string[];
  if (id === 'tokens') {
    items = [stat('Estimated API cost', u.priced ? usd(u.cost) : '—'), stat('Requests hitting cache', pct(u.hits,u.requests)),
      stat('Input served from cache', pct(u.read,u.fresh + u.read + u.write)), stat('Fresh input', amount(u.fresh)), stat('Cached input', amount(u.read)),
      stat('Cache writes', amount(u.write)), stat('Output', amount(u.output)),
      stat('Reasoning within output', u.reasoningRecords ? spoken(u.reasoning) : '—')];
  } else if (id === 'cost') {
    items = [stat(u.savings < 0 ? 'Net cache premium' : 'Net cache savings', u.priced ? usd(Math.abs(u.savings)) : '—'),
      stat('Tokens with known rates', pct(u.priced,u.total)), stat('Unpriced tokens',amount(u.unpriced))];
  } else if (id === 'cache') {
    items = [stat('Input served from cache', pct(u.read,u.fresh + u.read + u.write)),
      stat('Measured requests', u.requests ? num(u.requests) : '—')];
  } else return '';
  return '<div class="usage-highlights">' + items.join('') + '</div>';
}
function tokens(stats: Stats) {
  const u = stats.usage;
  const rows = [...stats.useRows.values()].filter(item => item.tokens).sort((a,b) => b.tokens - a.tokens);
  return '<h2>Biggest token burners</h2>' +
    list(rows.map(item => '<div class="row-head"><strong>' + html(item.model || 'Unattributed model') + '</strong><strong>' + spoken(item.tokens) + '</strong></div>' +
      blank(pct(item.read, item.input) + ' cached input · ' + (item.priced ? usd(item.cost) + ' estimated' : 'cost unavailable') +
        (item.unpriced ? ' · ' + spoken(item.unpriced) + ' unpriced' : '')))) +
    detail('Total = fresh + cache-read + cache-write + output. Cache-hit requests include at least one cached token. The rate covers requests with explicit cache counters. The USD subtotal uses standard API token rates checked ' + data.rateDate +
      (data.customRates ? ' with local overrides.' : '.') + ' Cache savings include write premiums. Usage with unknown prices or write duration is excluded from the cost subtotal. Tier, context premiums, tool fees and billing are outside this estimate.', stats.events.filter(event => event.u)) +
    '<p class="quiet">' + data.rateSources.map((url: string, i: number) => '<a href="' + html(url) + '" target="_blank" rel="noreferrer">' + (['OpenAI rates', 'Anthropic rates', 'Codex model rates', 'Google Gemini rates'][i] ?? 'Rates') + '</a>').join(' · ') + '</p>';
}
function incidentControls() {
  return '<div class="controls"><label><input id="hide-incidents" type="checkbox"' + (incidentHidden ? ' checked' : '') +
    '> Hide incident stats</label><label>Tone <select id="tone">' + ['gentle', 'spicy', 'clean'].map(value => '<option' + (tone === value ? ' selected' : '') + '>' + value + '</option>').join('') + '</select></label></div>';
}
type Card = { id: string; label: string; value: string };
function publicCards(stats: Stats): Card[] {
  const u = stats.usage;
  const cards = [
    { id: 'sessions', label: 'Sessions', value: num(stats.roots.size) },
    { id: 'days', label: 'Active days', value: num(stats.days.size) },
    { id: 'projects', label: 'Projects touched', value: num(stats.projects.filter(item => item.observed).length) },
    { id: 'streak', label: 'Longest streak · days', value: num(stats.high) },
    { id: 'comebacks', label: 'Project comebacks', value: num(stats.projects.reduce((sum, item) => sum + item.returns.length, 0)) },
  ];
  const favorite = ranking(stats.human.map(e => sessions.get(e.s).surface))[0];
  if (favorite) cards.push({ id:'harness', label:'Favorite harness', value:favorite[0] });
  cards.push({id:'new-repos',label:'Apps launched (first commit)',value:num(stats.newRepos.length)}, {id:'reviews',label:'PRs/MRs',value:num(stats.reviewsFound.size)});
  if (stats.agents.length) cards.push({ id: 'agents', label: 'Agent runs', value: num(stats.agents.length) });
  if (stats.commits.length) cards.push({ id: 'commits', label: 'Verified commits', value: num(stats.commits.length) });
  if (stats.deploys.some(event => event.outcome === 'success')) cards.push({ id: 'deploys', label: 'Verified deployments', value: num(stats.deploys.filter(event => event.outcome === 'success').length) });
  if (u.records) cards.push({ id: 'tokens', label: 'Tokens processed', value: spoken(u.total) });
  if (u.fresh + u.read + u.write) cards.push({ id: 'cache', label: 'Cached input tokens', value: pct(u.read, u.fresh + u.read + u.write) });
  if (u.requests) cards.push({ id: 'cache-hits', label: 'Cache-hit requests', value: pct(u.hits, u.requests) });
  if (u.priced) cards.push({ id: 'cost', label: 'Estimated API cost · USD', value: usd(u.cost) });
  const model = [...stats.useRows.values()].filter(r => r.model && r.answers).sort((a,b) => b.answers - a.answers)[0];
  if (model) cards.push({id:'model',label:'Most-played model',value:model.model});
  const peak = ranking(stats.human.map(e => clock.format(e.t).slice(0,2)))[0];
  if (peak) cards.push({id:'peak-hour',label:'Peak coding hour',value:peak[0] + ':00'});
  const phrase = ranking(stats.answers.flatMap(e => e.replies ?? []))[0];
  if (phrase) cards.push({id:'talkback',label:'Most repeated concession',value:'“' + phrase[0] + '”'});
  if (!incidentHidden) {
    const winner = swearRanking(stats)[0];
    if (winner && tone !== 'clean') cards.push({id:'swear',label:'Swear word of the year',value:winner[0]});
    cards.push({ id: 'spicy', label: tone === 'clean' ? 'Strong language matches' : 'Swear words', value: num(stats.swearCount) });
    cards.push({ id: 'scolds', label: 'Scolding matches', value: num(stats.scolds.length) });
  }
  return cards;
}
function projection(stats: Stats) {
  const available = publicCards(stats);
  const cards = selectedCards.map(id => available.find(card => card.id === id)).filter((card): card is Card => Boolean(card));
  const award = selectedAward === 'auto' ? stats.rankedAwards[0] : stats.rankedAwards.find(item => item.id === selectedAward);
  return {
    period: /^\d{4}$/.test(period.value) ? period.value : period.value === 'custom' ? stats.range.from + ' – ' + stats.range.end : 'All time',
    demo: Boolean(data.demo),
    cards,
    award: award ? { label: award.name, line: award.line } : undefined,
    line: tone === 'spicy' ? 'So much for a quick fix.' : tone === 'clean' ? 'My year with AI coding tools.' : 'On repeat this year.',
  };
}
type PublicReport = ReturnType<typeof projection>;

// Each chapter gets a distinct, flat poster graphic drawn on the same grid.
const artwork: Record<string, { ink: string; bright: string; accent: string; mark: string[] }> = {
  intro: { ink: '#412183', bright: '#cfef5b', accent: '#ef98ff', mark: ['.A....A.','..X..X..','...XX...','XXXXXXXX','XXXXXXXX','...XX...','..X..X..','.A....A.'] },
  harness: { ink: '#192e43', bright: '#8bffc3', accent: '#ffca76', mark: [
    'XXXXXXXX','X......X','X.A....X','X..A...X','X.A.AA.X','X......X','XXXXXXXX','..XXXX..',
  ] },
  launch: { ink: '#472751', bright: '#ffc96d', accent: '#ff796a', mark: [
    '.....XXX','....XAXX','...XXXXX','..XXXXX.','.AXXXX..','AA.XX...','.A.A....','A.......',
  ] },
  reviews: { ink: '#24434e', bright: '#abff9c', accent: '#ffb8dd', mark: [
    '.XX..AA.','.XX..AA.','.X....A.','.X...AA.','.X.AA...','.XX.....','.XX.....','.XX.....',
  ] },
  share: { ink: '#4f3274', bright: '#ff9eda', accent: '#ceff79', mark: [
    '......XX','....XXXX','..XXXXAX','XXXXAAX.','.XAAXX..','..AXX...','..AX....','..A.....',
  ] },
  marathon: { ink: '#6b276d', bright: '#ffe388', accent: '#f889d4', mark: ['XXX.....','XXX....A','XXXXX...','..XXX...','..XXXXX.','....XXX.','A...XXXX','.....XXX'] },
  hours: { ink: '#334288', bright: '#b9fcff', accent: '#a499ff', mark: ['..XX..A.','.XXX....','XXXX...A','XXXX....','XXXXX...','.XXXXXX.','..XXXXX.','....XX..'] },
  rhythm: { ink: '#1c655b', bright: '#e1ff69', accent: '#fff1b2', mark: ['.......X','......XX','.....XXX','....XXXX','...XXXXX','..XXXXXX','.XXXXXXX','XXXXXXXX'] },
  projects: { ink: '#7b327e', bright: '#ffe783', accent: '#ffa4f3', mark: ['XXXX....','XXXX.AA.','XXXX.AA.','XXXX....','....XXXX','.AA.XXXX','.AA.XXXX','....XXXX'] },
  models: { ink: '#4a3392', bright: '#fcce7f', accent: '#d9fa9b', mark: ['...XX...','...XX...','..XXXX..','..XXXX..','.AXXXXA.','.AXXXXA.','AAXXXXAA','AAXXXXAA'] },
  tokens: { ink: '#6c3ac5', bright: '#e8ff85', accent: '#fba5fc', mark: ['..XXXX..','.XXXXXX.','XXAAAAXX','XXAAAAXX','XXAAAAXX','XXAAAAXX','.XXXXXX.','..XXXX..'] },
  cost: { ink: '#136375', bright: '#e9ff8d', accent: '#ffb0cd', mark: ['XX....AA','XX...AA.','....AA..','...AA...','..AA....','.AA.....','AA....XX','A.....XX'] },
  cache: { ink: '#91395a', bright: '#fff0a1', accent: '#fcbddd', mark: ['..XXXXX.','.XX...XX','XX.....X','X......X','X......X','X.....XX','XX...XX.','.XXXXX..'] },
  agents: { ink: '#176453', bright: '#f0ff98', accent: '#c1fcca', mark: ['...XX...','...XX...','...AA...','.AAAAAA.','.A....A.','.A....A.','XXX..XXX','XXX..XXX'] },
  words: { ink: '#472041', bright: '#ffcb67', accent: '#ff8595', mark: [
    '.AAAAAA.', '..XXXX..', '.XXXXXX.', '.X....X.', '.X.AA.X.', '.X.AA.X.', '.X....X.', '.XXXXXX.',
  ] },
  replies: { ink: '#173b64', bright: '#86efec', accent: '#bda8ff', mark: [
    'XXXXXX..', 'X....X..', 'XXXXXX..', '.XX.....', '...AAAAA', '...A...A', '...AAAAA', '.....AA.',
  ] },
  incidents: { ink: '#802257', bright: '#ffe194', accent: '#fdb1de', mark: ['...XX...','.A.XX.A.','.A.XX.A.','AA.XX.AA','AA.XX.AA','.A....A.','..XXXX..','...XX...'] },
  shipped: { ink: '#24559e', bright: '#d1ff9e', accent: '#ade7ff', mark: ['......XX','.....XXX','....XXX.','...XXX..','X.XXX...','XXXX....','.XX.....','........'] },
  awards: { ink: '#6a438e', bright: '#fff19d', accent: '#ffc8ef', mark: ['.XXXXXX.','AXXXXXXA','AXXXXXXA','.XXXXXX.','..XXXX..','...XX...','...XX...','..XXXX..'] },
};

function drawArtwork(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, chapter: string) {
  const { ink, bright, accent, mark } = artwork[chapter];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 512, size / 512);
  const square = (left: number, top: number, width: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(left, top, width, width);
  };
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = -224 + col * 56;
      const top = -224 + row * 56;
      const pixel = mark[row][col];
      if (pixel === '.') {
        if ((row + col) % 2 === 0) square(left + 24, top + 24, 8, ink);
      } else {
        square(left + 7, top + 7, 52, ink);
        square(left, top, 52, pixel === 'X' ? bright : accent);
      }
    }
  }
  ctx.restore();
}

const compact = (number: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(number);
const spoken = (value: number) => Intl.NumberFormat('en', { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1 }).format(value);
function ranking(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
}
function maskCurse(word: string) {
  const masks: Record<string,string> = { fuck:'f*ck', fucking:'f*cking', fucked:'f*cked', fucker:'f*cker', shit:'sh#t', shitty:'sh#tty', bullshit:'bullsh#t', damn:'d&mn', dammit:'d&mmit', wtf:'wt%', asshole:'a$$hole', goddamn:'godd&mn', bitch:'b*tch' };
  return masks[word] ?? (word.length < 3 ? word.slice(0,-1) + '*' : word[0] + '*' + word.slice(2));
}
function swearRanking(s: Stats): [string,number][] {
  return ranking(s.spicy.flatMap(e => e.curses ?? [])).map(([word,count]) => [maskCurse(word),count]);
}
const podium = (rows: [string,number][]) => rows.slice(0,3).map(([label,count],i) => '#' + (i+1) + ' ' + label + ' × ' + num(count)).join('  ·  ');
function storySlide(id: string, s: Stats) {
  const u = s.usage;
  const streak = s.high;
  const top = [...s.useRows.values()].filter(item => item.model && item.answers).sort((a,b) => b.answers-a.answers || a.model.localeCompare(b.model))[0];
  const projectCount = s.projects.filter(item => item.observed).length;
  const winners = s.rankedAwards;
  switch (id) {
    case 'harness': {
      const rows = ranking(s.human.map(e => sessions.get(e.s).surface));
      return ['Your most-used harness',rows[0]?.[0] ?? 'Unrecorded','',rows.length ? pct(rows[0][1],s.human.length) + ' of your messages landed here.' : 'No user messages in this period.'];
    }
    case 'marathon': {
      const best = ranking(s.human.map(e => e.s))[0];
      const session = best && sessions.get(best[0]);
      return ['Your longest conversation',num(best?.[1] ?? 0),'messages.',session ? 'One thread in ' + session.surface + (data.projects[session.project] ? ' on ' + data.projects[session.project] : '') + '. At some point the quick question moved in.' : 'No recorded conversations.'];
    }
    case 'hours': {
      const hours = ranking(s.human.map(e => clock.format(e.t).slice(0,2)));
      return ['When you hit send', hours.length ? hours[0][0] + ':00' : 'Unknown',hours.length ? 'peak hour.' : '',hours.length ? num(hours[0][1]) + ' messages in that local hour. Your keyboard had office hours.' : 'No dated user messages.'];
    }
    case 'words': {
      if (incidentHidden) return ['Swear jar','Off the record.','','You hid your language stats.'];
      const winner = swearRanking(s)[0];
      if (!winner) return ['Your swear jar', s.human.length ? 'Squeaky clean.' : 'No entries.', '', s.human.length ? 'Zero recorded swears. Somewhere, a rubber duck is proud of you.' : 'No user messages in this period.'];
      return ['Your swear word of the year',winner[0],'',num(winner[1]) + ' mentions. ' + pct(winner[1],s.swearCount) + ' of your entire swear jar.'];
    }
    case 'replies': {
      const rows = ranking(s.answers.flatMap(e => e.replies ?? []));
      const models = ranking(s.answers.filter(e => e.replies?.length).map(e => e.model ?? 'unidentified model'));
      return ['The walk-back charts',rows[0] ? '“' + rows[0][0] + '”' : 'Radio silence','',rows.length ? podium(rows) + '. Most matching replies came from ' + models[0][0] + '.' : 'No recorded replies matched the tracked concessions.'];
    }
    case 'launch': return ['The launch party',num(s.newRepos.length),'Apps launched','Counted by first local Git commit. Confirmed deployments are tallied separately.'];
    case 'reviews': return ['Code review',num(s.reviewsFound.size),'PRs/MRs', 'Distinct pull and merge requests found in session logs and local Git history.'];
    case 'intro': return [(/^[0-9]{4}$/.test(s.range.label) ? 'Your ' + s.range.label + ' in code' : s.range.label + ' in code') + (data.demo ? ' · Demo' : ''),
      'WTF', 'WRAPPED', s.roots.size ? num(s.roots.size) + ' sessions. ' + num(s.days.size) + ' active days. You and the machines had a year.'
        : 'No sessions in this period. Check your date range and source coverage in Settings.'];
    case 'rhythm': return ['Your longest streak', compact(streak), streak === 1 ? 'day straight.' : 'days straight.', s.busiest ? 'Peak chaos landed on ' + s.busiest[0] + '. You sent ' + num(s.busiest[1].length) + ' messages that day.' : 'No dated human messages in this window.'];
    case 'projects': {
      const most = ranking(s.human.map(e => projectKey(sessions.get(e.s)?.project)).filter(Boolean))[0];
      return ['Your side quests',compact(projectCount),'projects touched.',(most ? 'On repeat: ' + (data.projects[most[0]] ?? 'Workspace') + ' (' + num(most[1]) + ' messages). ' : '') + s.projects.filter(p => p.returns.length).length + ' came back after a month away.'];
    }
    case 'models': return ['Your most-played model', top?.model.replace(/^claude-/,'Claude ').replace(/^gpt-/i,'GPT-').replace(/^gemini-/i,'Gemini ') ?? 'Unknown', '', top ? num(top.answers) + ' answers. ' + (top.answers === 1 ? 'A short set.' : 'You kept coming back for an encore.') : 'These sessions didn’t record a model for their final answers.'];
    case 'tokens': return ['Your token burn', u.records ? spoken(u.total) : 'Unknown', u.records ? 'tokens.' : '', u.records ? 'That “quick question” had character development.' : 'These sessions didn’t record token usage.'];
    case 'cost': return ['At standard API rates', u.priced ? usd(u.cost) : 'Unpriced', '', u.priced ? 'Estimated API equivalent for ' + pct(u.priced,u.total) + ' of recorded tokens. Your subscription bill is a separate number.' : 'No matching rate for the recorded usage in this window.'];
    case 'cache': return ['Your greatest reruns', u.requests ? pct(u.hits,u.requests) : 'Unknown', u.requests ? 'cache hits.' : '', u.requests ? 'Share of measured requests that reused cached input.' : 'A request hit rate needs per-request cache counters.'];
    case 'agents': return ['Your entourage', compact(s.agents.length), s.agents.length === 1 ? 'sidekick.' : 'sidekicks.', s.agents.length ? num(s.agentRoots.size) + ' sessions delegated. Deepest chain: ' + Math.max(0,...s.depths.values()) + ' levels. Help brought help.' : 'A solo set. No child runs with recorded parent links.'];
    case 'incidents': {
      if (incidentHidden) return ['Your hot mic','Off the','record.','You hid your language stats.'];
      const chart = tone === 'clean' ? '' : podium(swearRanking(s));
      return ['Your hot mic',compact(s.swearCount),tone === 'clean' ? 'strong words.' : 'swear words.', (chart ? chart + '. ' : '') + num(s.scolds.length) + ' messages gave the machine a talking-to.'];
    }
    case 'shipped': return ['What made it out', compact(s.commits.length), s.commits.length === 1 ? 'verified commit.' : 'verified commits.', s.deploys.length ? num(s.deploys.filter(e => e.outcome === 'success').length) + ' deployments verified from recorded outcomes.' : num(s.repositoryCommits.size) + ' commits in local Git history across ' + num(s.historyRepos) + ' repositories with history.'];
    default: return ['Your year-end award', winners[0]?.name ?? 'Take a bow.', '', winners[0]?.line ?? 'Pick your highlights for the closing card.'];
  }
}

function canvasDraw(canvas: HTMLCanvasElement, share: PublicReport) {
  const w = 1080;
  const h = shareLayout === 'story' ? 1920 : 1350;
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d');
  if (!c) return;
  c.fillStyle = '#211044'; c.fillRect(0, 0, w, h);
  c.save();
  c.beginPath(); c.rect(0, 0, w, h*.38); c.clip();
  drawArtwork(c, w*.81, h*.19, w*.39, 'share');
  c.restore();
  c.textBaseline = 'top';
  const text = (value: string, left: number, top: number, size: number, color: string, max = 940) => {
    c.font = '900 ' + size + 'px system-ui, sans-serif';
    const width = c.measureText(value).width;
    if (width > max) c.font = '900 ' + Math.floor(size * max / width) + 'px system-ui, sans-serif';
    c.fillStyle = color; c.fillText(value, left, top);
  };
  text((share.demo ? 'DEMO / ' : '') + share.period, 68, h*.048, 32, '#c6ff55');
  text('WTF', 62, h*.107, 125, '#ffffff');
  text('WRAPPED', 64, h*.107 + 128, 94, '#c6ff55', 540);
  const columns = share.cards.length > 12 ? 3 : 2;
  const columnWidth = (w - 132) / columns;
  const rows = Math.max(1,Math.ceil(share.cards.length / columns));
  const step = Math.min(h*.115, h*(share.award ? .46 : .58)/rows);
  const valueSize = Math.min(65,step*.48);
  share.cards.forEach((card,i) => {
    const x = 66 + (i % columns)*columnWidth;
    const y = h*.32 + Math.floor(i/columns)*step;
    c.fillStyle = i % 2 ? '#fa96e4' : '#c6ff55';
    c.fillRect(x,y,columnWidth-24,4);
    text(card.value,x,y+8,valueSize,'#fff',columnWidth-24);
    text(card.label,x,y+10+valueSize,Math.min(28,step*.23),'#ddd0ff',columnWidth-24);
  });
  if (share.award) {
    text(share.award.label, 70, h*.80, 52, '#c6ff55');
    text(share.award.line, 70, h*.86, 30, '#fff');
  }
  text(share.line, 70, h*.944, 30, '#ddd0ff');
}
const publicCss = `
*{box-sizing:border-box}body{margin:0;background:#211044;color:white;font:600 1.1rem system-ui,sans-serif}
header,article{padding:clamp(2rem,7vw,8rem);min-height:70svh;display:grid;align-content:center;overflow-wrap:anywhere}
header{background:radial-gradient(ellipse at 95% 40%,#a74aff 0 12%,transparent 12.2% 17%,#9e70ff 17.2% 23%,transparent 23.2%),#211044}
h1,strong{font:1000 clamp(3rem,12vw,12rem)/.92 system-ui,sans-serif;letter-spacing:-.07em;margin:0;max-width:10ch}
header h1{color:#caff57}h2{margin:0 0 1rem;font-size:1.35rem}article{background:#caed68;color:#15131a}
article:nth-of-type(2n){background:#ff8aa9}article:nth-of-type(3n){background:#99aaff}
nav ul{padding:1rem 5vw;display:flex;gap:1rem;flex-wrap:wrap;list-style:none}a{color:white}button{padding:1rem 2rem;font:inherit}
@media print{@page{margin:12mm}body{background:white;color:black}nav,button{display:none}header.print{padding:0;min-height:0;background:none}
header.print h1{font-size:1.1rem;color:black}header.print p{margin:.3rem 0}article{padding:2rem 0;min-height:0;break-inside:avoid;break-before:page;background:white!important;color:black}
header.print+article{break-before:auto}strong{font-size:5rem}}`;
function publicHtml(share: PublicReport, print = false) {
  const pages = share.cards.map(card => ({ label: card.label, body: '<strong>' + html(card.value) + '</strong>' }));
  if (share.award) pages.push({ label: share.award.label, body: '<p>' + html(share.award.line) + '</p>' });
  const cover = '<header' + (print ? ' class="print"' : '') + '><h1>WTF Wrapped</h1><p>' + html(share.demo ? 'Synthetic demo · ' + share.period : share.period) + '</p><p>' + html(share.line) + '</p></header>';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>WTF Wrapped</title><style>' + publicCss + '</style><main>' + cover +
    (print ? '' : '<nav aria-label="Recap"><ul>' + pages.map((page, i) => '<li><a href="#card-' + i + '">' + html(page.label) + '</a></li>').join('') + '</ul></nav>') +
    pages.map((page, i) => '<article id="card-' + i + '"><h2>' + html(page.label) + '</h2>' + page.body + '</article>').join('') +
    (print ? '<button id="print-recap">Print / Save PDF</button><script src="' + html(location.origin + '/print.js') + '"></script>' : '') + '</main></html>';
}
function download(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href; anchor.download = name;
  document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
}
const caption = (share: PublicReport) => 'WTF Wrapped · ' + (share.demo ? 'Synthetic demo · ' : '') + share.period + '\n' +
  share.cards.map(card => card.value + ' ' + card.label.toLowerCase()).join(' · ') +
  (share.award ? '\n' + share.award.label + '. ' + share.award.line : '') + '\n' + share.line;
function closing(stats: Stats) {
  const options = publicCards(stats);
  const share = projection(stats);
  return headline('Your Wrapped', 'Drop your highlights.', 'Choose any highlights to include.') +
    '<div class="studio"><canvas id="preview" class="share-preview" role="img" aria-label="' + html(caption(share)) + '"></canvas><div class="studio-options"><details id="customize"><summary>Customize card</summary><ul class="share-select">' + options.map(card => '<li><label><input type="checkbox" data-card="' + card.id + '"' +
      (share.cards.some(item => item.id === card.id) ? ' checked' : '') + '> ' + html(card.label) + '</label><span>' + html(card.value) + '</span></li>').join('') + '</ul>' +
    '<div class="controls"><label>Award <select id="award"><option value="auto">Top award</option><option value=""' + (selectedAward === '' ? ' selected' : '') + '>None</option>' + stats.rankedAwards.map(item =>
      '<option value="' + item.id + '"' + (item.id === selectedAward ? ' selected' : '') + '>' + html(item.name) + '</option>').join('') +
    '</select></label><label>Format <select id="share-layout"><option value="feed">Feed</option><option value="story"' + (shareLayout === 'story' ? ' selected' : '') + '>Story</option></select></label></div>' +
    (share.cards.length ? '<ol class="share-select" aria-label="Card order">' + share.cards.map((card, i) =>
      '<li>' + html(card.label) + ' <button type="button" data-up="' + card.id + '" aria-label="Move ' + html(card.label) + ' up"' + (i === 0 ? ' disabled' : '') + '>↑</button></li>').join('') + '</ol>' : '') +
    '</details>' +
    '<div class="controls"><button id="copy-png" type="button">Copy PNG</button><button id="png" type="button">Save PNG</button><button id="pdf" type="button">Print / Save PDF</button>' +
    '<button id="public-html" type="button">Save interactive HTML</button><button id="native" type="button">Share image</button><button id="caption" type="button">Copy caption</button></div>' +
    '<p class="quiet" id="share-status" role="status">' + html(shareMessage) + '</p><textarea id="caption-fallback" aria-label="Caption to copy" hidden rows="5" style="width:100%"></textarea></div></div>';
}
let stats: Stats;
let currentBoundaries = '';
let revision = 0;
let lastRevision = -1;
function chart(title: string, values: string[]) {
  return headline('Full ranking',title,'Counts for the selected period.') + list(ranking(values).map(([label,count]) => '<strong>' + html(label) + '</strong> · ' + num(count)));
}
function marathon(s: Stats) {
  return '<h2>Longest conversations</h2>' + list(ranking(s.human.map(e => e.s)).slice(0,20).map(([id,count]) => {
    const session = sessions.get(id);
    return html(data.projects[session.project] ?? session.surface) + ' · ' + num(count) + ' messages' + blank(session.surface + ' · ' + time(s.matching.get(id)![0].t));
  }));
}
function cost(s: Stats) {
  const rows = [...s.useRows.values()].filter(row => row.tokens).sort((a,b) => b.cost - a.cost);
  return '<h2>Estimated spend by model</h2>' + list(rows.map(row => html(row.model || 'Unattributed model') + ' · ' + (row.priced ? usd(row.cost) : 'Rate unavailable') + blank(pct(row.priced,row.tokens) + ' pricing coverage · ' + spoken(row.unpriced) + ' unpriced tokens'))) + detail('USD estimates apply available model rates to recorded usage. Subscription charges and tool fees are outside this estimate.');
}
function cache(s: Stats) {
  const rows = [...s.useRows.values()].filter(row => row.input).sort((a,b) => b.read - a.read);
  return '<h2>Cache reuse by model</h2>' + list(rows.map(row => html(row.model || 'Unattributed model') + ' · ' + pct(row.read,row.input) + ' of input cached' + blank(pct(row.hits,row.requests) + ' request hit rate · ' + spoken(row.read) + ' tokens reused')));
}
function launch(s: Stats) {
  return chart('Local server starts by project',s.events.filter(e => e.k === 'launch').map(e => data.projects[sessions.get(e.s)?.project] ?? 'Unidentified project')) +
    '<h2>Deployment outcomes</h2>' + list(s.deploys.map(e => html(e.environment) + ' · ' + html(e.outcome) + ' · ' + html(time(e.t))));
}
function reviews(s: Stats) {
  return '<h2>PRs/MRs in local records</h2>' + list([...s.reviewsFound].map(([key,source]) => html(key) + blank(source)));
}
const breakdowns = {
  intro: overview, marathon, rhythm, projects, models, tokens, cost, cache, launch, reviews,
};
let currentSlide = '';
let detailOpen = false;
let customizeOpen = false;
function render(focus = false) {
  const key = [period.value, customStart, customEnd].join(':');
  if (currentBoundaries !== key || lastRevision !== revision) {
    stats = summarize();
    currentBoundaries = key;
    lastRevision = revision;
  }
  const id = chapterId();
  const changed = id !== currentSlide;
  detailOpen = !changed && Boolean($<HTMLDetailsElement>('breakdown')?.open);
  customizeOpen = !changed && Boolean($<HTMLDetailsElement>('customize')?.open);
  currentSlide = id;
  const index = chapterList.findIndex(([key]) => key === id);
  document.body.dataset.slide = id;
  $('chapters').innerHTML = chapterList.map(([key, name], i) => '<a href="#' + key + '" title="' + name + '" aria-label="' + name + '"' +
    (key === id ? ' aria-current="step"' : '') + (i < index ? ' class="seen"' : '') + '></a>').join('');
  $('position').textContent = String(index+1).padStart(2,'0') + ' / ' + chapterList.length + '   ·   ' + chapterList[index][1];
  $<HTMLButtonElement>('previous').disabled = index === 0;
  $('next').textContent = index === 0 ? 'Play my Wrapped →' : id === 'share' ? 'Replay ↺' : id === 'awards' ? 'Make my card →' : 'Next →';
  if (id === 'share') {
    $('chapter').innerHTML = closing(stats);
    $<HTMLDetailsElement>('customize').open = customizeOpen;
    canvasDraw($<HTMLCanvasElement>('preview'), projection(stats));
  } else {
    const [label, number, unit, line] = storySlide(id, stats);
    const long = number.length > 16 ? ' long' : number.length > 7 ? ' medium' : '';
    const visual = id === 'rhythm' ? activityCalendar(stats) : '<div class="art-zone" aria-hidden="true"><canvas id="slide-art" width="1200" height="600"></canvas></div>';
    $('chapter').innerHTML = '<div class="stage">' + visual +
      '<div class="story-copy"><p class="eyebrow">' + html(label) + '</p><h1 class="hero' + long + '" tabindex="-1"><span>' + html(number) +
      '</span>' + (unit ? '<em>' + html(unit) + '</em>' : '') + '</h1><p class="punch">' + html(line) + '</p>' +
      (!stats.events.length && id === 'intro' && !allEvents.length ? '<a href="/demo">Play the demo →</a>' : '') +
      '</div><div class="chapter-figures">' + chapterHighlights(id,stats) + (id === 'incidents' ? incidentControls() : '') + '</div></div>' + (!(id in breakdowns) ? '' : '<details id="breakdown"><summary>Explore more</summary><div id="details-panel"></div></details>');
    const c = $<HTMLCanvasElement>('slide-art')?.getContext('2d');
    if (c) {
      const palette = artwork[id];
      c.fillStyle = palette.ink;
      c.fillRect(0,0,1200,600);
      // Cropped diagonal bands frame the chapter mark across the landscape panel.
      for (let i = 0; i < 4; i++) {
        const offset = i * 87;
        c.fillStyle = i % 2 ? palette.accent : palette.bright;
        for (const edge of [-320,990]) {
          c.beginPath();
          c.moveTo(edge + offset,0);
          c.lineTo(edge + offset + 32,0);
          c.lineTo(edge + offset - 170,600);
          c.lineTo(edge + offset - 202,600);
          c.closePath();
          c.fill();
        }
      }
      drawArtwork(c,600,300,650,id);
    }
    const drawer = $<HTMLDetailsElement>('breakdown');
    const fill = () => {
      if (drawer.open && !$('details-panel').hasChildNodes()) {
        $('details-panel').innerHTML = breakdowns[id as keyof typeof breakdowns](stats);
      }
    };
    if (drawer) {
      drawer.ontoggle = fill;
      if (detailOpen) { drawer.open = true; fill(); }
    }
  }
  if (focus) {
    window.scrollTo(0,0);
    $('chapter').querySelector<HTMLElement>('h1')?.focus({preventScroll:true});
  }
}
function move(delta: number) {
  const index = chapterList.findIndex(([key]) => key === chapterId());
  if (chapterList[index + delta]) location.hash = chapterList[index + delta][0];
}

$('sources').innerHTML = (data.demo ? blank('All example data is synthetic.') : '') + list(data.rows.map((row: any) =>
  '<strong>' + html(row.source.label) + '</strong>' + blank(row.source.path) +
  blank(row.missing ? 'Folder absent' : num(row.imported) + '/' + num(row.found) + ' files imported · ' + num(row.duplicate) + ' duplicates · ' +
    num(row.skipped) + ' malformed · ' + num(row.unknown) + ' unknown · ' + num(row.unreadable) + ' unreadable') +
  (row.versions.length ? blank('Versions ' + row.versions.join(', ')) : ''))) +
  blank('ChatGPT and ordinary Claude chats can be imported from account exports. Claude Desktop metadata alone covers session creation, with additional fields when a matching transcript exists.') +
  (data.excludes.length ? blank('Excluded ' + data.excludes.join(', ')) : '');
window.addEventListener('hashchange', () => { shareMessage = ''; render(true); });
$('share-top').onclick = () => { location.hash = 'share'; };
$('previous').onclick = () => move(-1);
$('next').onclick = () => chapterId() === 'share' ? location.hash = 'intro' : move(1);
$('settings-open').onclick = () => $<HTMLDialogElement>('settings').showModal();
document.addEventListener('keydown', event => {
  if ($<HTMLDialogElement>('settings').open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      (event.target as HTMLElement).closest('button, input, select, textarea, summary, a, [contenteditable]')) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') move(event.key === 'ArrowRight' ? 1 : -1);
});
let touch: { x: number; y: number } | undefined;
$('chapter').addEventListener('touchstart', event => {
  const target = event.target as HTMLElement;
  touch = undefined;
  if (target.closest('button, select, details, .heatmap, .share-preview')) return;
  touch = { x: event.touches[0].clientX, y: event.touches[0].clientY };
}, { passive: true });
$('chapter').addEventListener('touchend', event => {
  if (!touch) return;
  const dx = event.changedTouches[0].clientX - touch.x;
  const dy = event.changedTouches[0].clientY - touch.y;
  touch = undefined;
  if (Math.abs(dx) > 85 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
}, { passive: true });
period.onchange = () => {
  $('custom').hidden = period.value !== 'custom';
  $('filter-error').textContent = '';
  selectedDay = '';
  render();
};
$('filters').addEventListener('submit', event => {
  event.preventDefault();
  const from = dateInput('from').value;
  const through = dateInput('through').value;
  if (!from || !through || through < from || from > today) {
    $('filter-error').textContent = 'Choose a valid date range starting on or before the report cutoff.';
    return;
  }
  $('filter-error').textContent = '';
  customStart = from; customEnd = through; selectedDay = ''; render();
});
function rerenderControl(target: HTMLElement) {
  const controlId = target.id;
  const payload = Object.entries(target.dataset)[0];
  render();
  const replacement = controlId ? $(controlId) : payload
    ? Array.from($('chapter').querySelectorAll<HTMLElement>('button, input, select')).find(item => item.dataset[payload[0]] === payload[1]) : undefined;
  replacement?.closest('details')?.setAttribute('open', '');
  replacement?.focus();
}
$('chapter').addEventListener('change', event => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  const { card, project, merge } = target.dataset;
  if (target.id === 'model-order') modelOrder = target.value;
  if (target.id === 'project-filter') projectFilter = target.value;
  if (target.id === 'share-layout') shareLayout = target.value;
  if (target.id === 'award') selectedAward = target.value;
  if (target.id === 'tone') { tone = target.value; save(); }
  if (target.id === 'hide-incidents') { incidentHidden = (target as HTMLInputElement).checked; save(); revision++; }
  if (card) {
    selectedCards = projection(stats).cards.map(item => item.id).filter(id => id !== card && publicCards(stats).some(item => item.id === id));
    if ((target as HTMLInputElement).checked) selectedCards.push(card);
  }
  if (project) { settings.status[project] = { state: target.value, date: stats.range.end }; save(); revision++; }
  if (merge && target.value && projectKey(target.value) !== merge) { settings.merges[merge] = target.value; save(); revision++; }
  rerenderControl(target);
});
$('chapter').addEventListener('click', async event => {
  const button = (event.target as HTMLElement).closest('button');
  if (!button) return;
  const { day: focus, dismiss, up } = button.dataset;
  if (focus) { selectedDay = focus; rerenderControl(button); return; }
  if (dismiss) { settings.dismissed.add(dismiss); revision++; save(); rerenderControl(button); return; }
  if (up) {
    selectedCards = projection(stats).cards.map(item => item.id);
    const index = selectedCards.indexOf(up);
    if (index > 0) [selectedCards[index - 1], selectedCards[index]] = [selectedCards[index], selectedCards[index - 1]];
    rerenderControl(button); return;
  }
  if (button.id === 'undo-merge') {
    const key = Object.keys(settings.merges).at(-1);
    if (key) { delete settings.merges[key]; revision++; save(); rerenderControl(button); }
    return;
  }
  if (button.id === 'labels-download') {
    download(new Blob([JSON.stringify({ ...settings, dismissed: [...settings.dismissed] }, null, 2)], { type: 'application/json' }), 'wtf-wrapped-private-labels.json');
    return;
  }
  if (!['copy-png', 'png', 'pdf', 'public-html', 'native', 'caption'].includes(button.id)) return;
  const share = projection(stats);
  const status = (message: string) => { shareMessage = message; $('share-status').textContent = message; };
  if (!share.cards.length && !share.award) { status('Choose a stat or an award first.'); return; }
  if (button.id === 'caption') {
    try { await navigator.clipboard.writeText(caption(share)); status('Caption copied.'); }
    catch {
      const box = $<HTMLTextAreaElement>('caption-fallback');
      box.value = caption(share); box.hidden = false; box.select();
      status('Caption is selected and ready to copy.');
    }
  }
  if (button.id === 'public-html') download(new Blob([publicHtml(share)], { type: 'text/html' }), 'wtf-wrapped-public.html');
  if (button.id === 'pdf') {
    const href = URL.createObjectURL(new Blob([publicHtml(share, true)], { type: 'text/html' }));
    const tab = window.open(href, '_blank');
    if (tab) { tab.opener = null; status('Use Print / Save PDF in the public recap tab.'); }
    else { download(new Blob([publicHtml(share, true)], { type: 'text/html' }), 'wtf-wrapped-print.html'); status('Open the downloaded recap and print from the browser menu.'); }
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  }
  if (['copy-png', 'png', 'native'].includes(button.id)) {
    const canvas = $<HTMLCanvasElement>('preview');
    try {
      if (button.id === 'copy-png' && (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')) {
        status('Image copying is unavailable in this browser. Use Save PNG.');
        return;
      }
      const image = new Promise<Blob>((resolve,reject) => canvas.toBlob(blob =>
        blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'));
      if (button.id === 'copy-png') {
        // Start the clipboard write during the click, while image encoding finishes.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
        status('PNG copied. Ready to paste.');
        return;
      }
      const blob = await image;
    const name = 'wtf-wrapped-' + shareLayout + '.png';
    const file = new File([blob], name, { type: 'image/png' });
    if (button.id === 'native' && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'WTF Wrapped' }); status('Image handed off to the share destination.'); return; }
      catch (error: any) { if (error.name === 'AbortError') { status('Sharing canceled.'); return; } }
    }
    download(blob, name);
    status(button.id === 'native' ? 'PNG downloaded. Attach it to your post and use Copy caption.' : 'PNG downloaded.');
    } catch {
      status(button.id === 'copy-png' ? 'Could not copy the image. Use Save PNG.' : 'Could not export the PNG.');
    }
  }
});
render();
$('paging').hidden = false;
$<HTMLButtonElement>('settings-open').disabled = false;
$<HTMLButtonElement>('share-top').disabled = false;
})().catch(error => {
  const chapter = document.getElementById('chapter');
  if (!chapter) return;
  chapter.innerHTML = '<div class="stage"><div class="story-copy"><h1 class="hero medium">Couldn’t load your story.</h1>' +
    '<p class="punch" id="startup-error"></p><a href="">Retry</a> · <a href="/demo">Play the demo</a></div></div>';
  document.getElementById('startup-error')!.textContent = error instanceof TypeError
    ? 'Check that the WTF Wrapped server is still running, then retry.'
    : error.message;
});
