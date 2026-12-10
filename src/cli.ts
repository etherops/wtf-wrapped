import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { demo } from './demo.ts';
import { enrich } from './git.ts';
import { defaultLexicon } from './parse.ts';
import { defaults, scan, sourceTypes } from './scan.ts';
import { startWebApp } from './server.ts';
import { estimate, RATE_DATE, RATE_SOURCES, modelFamily } from './usage.ts';
import type { Rates } from './usage.ts';
import type { Event, Source } from './types.ts';

async function readJson(path: string, fallback?: unknown) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (err: any) { if (err.code === 'ENOENT' && fallback !== undefined) return fallback; throw err; }
}
const preferredStatePath = process.env.WTF_WRAPPED_HOME || (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'wtf-wrapped') : join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'wtf-wrapped'));

async function prepareState(outputOverride?: string) {
  try {
    await mkdir(preferredStatePath, { recursive: true, mode: 0o700 });
    // An existing directory can pass mkdir even when writes inside it are blocked.
    const probe = await mkdtemp(join(preferredStatePath, '.write-'));
    await rm(probe, { recursive: true });
    return { cache: preferredStatePath, output: resolve(outputOverride ?? join(preferredStatePath, 'reports')) };
  } catch (error: any) {
    if (process.env.WTF_WRAPPED_HOME || !['EACCES', 'EPERM', 'EROFS'].includes(error.code)) throw error;
    const output = resolve(outputOverride ?? 'wrapped-output');
    const cache = join(output, '.state');
    await mkdir(cache, { recursive: true, mode: 0o700 });
    console.log('Using workspace storage at ' + output);
    return { cache, output };
  }
}

async function publish(path: string, data: string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const staging = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(staging, data, { mode: 0o600, flag: 'wx' });
    await rename(staging, path);
  } finally { await rm(staging, { force: true }); }
}

function openBrowser(url: string) {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open';
  const child = spawn(command, [url], { stdio: 'ignore' });
  const help = () => console.log('Open ' + url + ' in your browser.');
  child.once('error', help);
  child.once('exit', code => { if (code !== 0 && !(process.platform === 'win32' && code === 1)) help(); });
  child.unref();
}

async function main() {
  const { values } = parseArgs({ options: {
    year: { type: 'string' }, 'all-time': { type: 'boolean' }, timezone: { type: 'string' },
    cutoff: { type: 'string' }, source: { type: 'string', multiple: true }, exclude: { type: 'string', multiple: true },
    repo: { type: 'string', multiple: true }, out: { type: 'string' }, rates: { type: 'string' }, port: { type: 'string' },
    'no-open': { type: 'boolean' }, 'no-git': { type: 'boolean' }, 'only-sources': { type: 'boolean' },
    rebuild: { type: 'boolean' }, demo: { type: 'boolean' }, doctor: { type: 'boolean' },
    'dump-normalized': { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) {
    console.log('WTF Wrapped\n\n  npm start -- [--demo | --doctor] [--year YYYY | --all-time] [--timezone ZONE]\n' +
      '    [--source TYPE=PATH] [--only-sources] [--exclude PATH] [--repo PATH]\n' +
      '    [--cutoff ISO] [--rates JSON] [--port PORT] [--no-open] [--no-git] [--rebuild]\n' +
      '    [--dump-normalized --out DIR]\n\n' +
      '  Source types: ' + sourceTypes.join(', '));
    return;
  }
  if (values.year && (!/^\d{4}$/.test(values.year) || values['all-time'])) throw new Error('Choose one valid reporting year or --all-time.');
  if (values.port !== undefined && (!/^\d{1,5}$/.test(values.port) || Number(values.port) > 65535)) {
    throw new Error('Use --port with a number from 0 to 65535.');
  }
  const port = values.port === undefined ? undefined : Number(values.port);
  const timezone = values.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  new Intl.DateTimeFormat('en', { timeZone: timezone });
  let cutoff = Date.now();
  if (values.cutoff) {
    if (!/(?:Z|[+-]\d\d:\d\d)$/i.test(values.cutoff)) throw new Error('Provide --cutoff as an ISO timestamp with timezone.');
    cutoff = Date.parse(values.cutoff);
    if (!Number.isFinite(cutoff)) throw new Error('Invalid --cutoff timestamp.');
  }
  const sources: Source[] = values['only-sources'] ? [] : defaults();
  for (const value of values.source ?? []) {
    const separator = value.indexOf('=');
    const type = value.slice(0, separator);
    const path = value.slice(separator + 1);
    if (separator < 1 || !path || !sourceTypes.includes(type)) throw new Error('Invalid source. Use TYPE=PATH and see --help.');
    sources.push({ type, path: resolve(path), label: 'Explicit ' + type });
  }
  const demoOnly = values.demo && !values.doctor;
  const storage = demoOnly && !values['dump-normalized'] ? { output: resolve(values.out ?? 'wrapped-output'), cache: '' } : await prepareState(values.out);
  const config = demoOnly ? {} : await readJson(join(storage.cache, 'settings.json'), {});
  const words: string[] = config.lexicon ?? defaultLexicon;
  if (!Array.isArray(words) || words.some(word => typeof word !== 'string' || !/^[a-z]+$/i.test(word))) throw new Error('Use an array of English words for settings.lexicon.');
  const custom: Rates = values.rates ? await readJson(resolve(values.rates)) : {};
  if (!custom || Array.isArray(custom) || typeof custom !== 'object' || Object.values(custom).some(rate => !Array.isArray(rate)
      || rate.length < 3 || rate.length > 5 || rate.some(price => typeof price !== 'number' || !Number.isFinite(price) || price < 0))) {
    throw new Error('Rate overrides must map model IDs to arrays of 3–5 nonnegative rates.');
  }
  const extra = (values.repo ?? []).map(path => resolve(path));
  const excludes = (values.exclude ?? []).map(path => resolve(path));
  function finish(events: Event[]) {
    for (const event of events) if (event.u) event.u = estimate(event.u, event.model, custom);
    events.sort((left, right) => left.t - right.t || left.id.localeCompare(right.id));
    return Object.fromEntries([...new Set(events.flatMap(event => event.model ? [event.model] : []))]
      .map(model => [model, modelFamily(model)]));
  }
  const base = {
    schema: 1, timezone, cutoff, demo: false, excludes,
    year: values['all-time'] ? 'all' : values.year, rateDate: RATE_DATE, rateSources: RATE_SOURCES,
    customRates: Boolean(values.rates),
    settings: { merges: config.merges ?? {}, status: config.status ?? {}, dismissed: config.dismissed ?? [] },
  };
  function example() {
    const result = demo();
    return {
      ...base, ...result, demo: true, year: demoOnly ? base.year ?? '2026' : '2026',
      cutoff: demoOnly && values.cutoff ? cutoff : Date.UTC(2026, 11, 31, 23, 59, 59),
      excludes: [], settings: { merges: {}, status: {}, dismissed: [] }, modelAliases: finish(result.events),
    };
  }

  const app = values.doctor ? undefined : await startWebApp(port, Boolean(demoOnly), example);
  if (app) {
    console.log('WTF Wrapped is running at ' + app.url + ' · Ctrl+C to stop');
    if (!values['no-open']) openBrowser(app.url);
  }
  if (demoOnly) {
    if (values['dump-normalized']) await publish(join(storage.output, 'normalized-private.json'), JSON.stringify(example()));
    return;
  }

  const announce = (message: string) => {
    console.log(message);
    app?.progress(message);
  };
  try {
    announce('Checking ' + sources.length + ' configured session sources…');
    const cache = join(storage.cache, 'index.sqlite');
    const scanned = await scan(sources, excludes, cache, Boolean(values.rebuild), words.map(word => word.toLowerCase()), (row, phase, current) => {
      if (phase === 'start') announce('Scanning ' + row.source.label + '…');
      else if (phase === 'scanning') announce(row.source.label + ' · ' + row.found + ' files found, ' + row.cached + ' cached' +
        (current?.size ? ' · ' + Math.min(100, Math.floor(current.bytes * 100 / current.size)) + '% read of current file' : ''));
      else announce(row.source.label + ' · ' + (row.missing ? 'folder absent' :
        row.imported + '/' + row.found + ' files imported, ' + row.cached + ' cached, ' + row.duplicate + ' duplicates, ' + (row.skipped + row.unknown + row.unreadable) + ' skipped or unreadable'));
    });
    await chmod(cache, 0o600);
    if (values.doctor) {
      for (const row of scanned.rows) {
        console.log('  ' + row.source.path);
        if (row.versions.length) console.log('    Transcript versions: ' + row.versions.join(', '));
      }
      console.log('ChatGPT and ordinary Claude chats: supply an extracted conversations.json with --source chatgpt-export=PATH or claude-export=PATH.');
      return;
    }
    announce('Checking referenced local Git repositories…');
    const gitResult = await enrich(scanned.sessions, scanned.events, extra, Boolean(values['no-git']), Array.isArray(config.selfEmails) ? config.selfEmails.filter((email: unknown) => typeof email === 'string') : []);
    announce('Preparing your story…');
    const story = { ...base, ...scanned, ...gitResult, modelAliases: finish(scanned.events) };
    if (values['dump-normalized']) await publish(join(storage.output, 'normalized-private.json'), JSON.stringify(story));
    await app!.publish(story);
    console.log('Story ready at ' + app!.url + ' · ' + story.sessions.length + ' session records');
  } catch (error: any) {
    if (!app) throw error;
    console.error('Could not load local history · ' + error.message);
    app.fail('Could not load local history. Check the terminal for details or play the demo.');
  }
}
main().catch(error => {
  console.error('WTF Wrapped · ' + error.message);
  process.exitCode = 1;
});
