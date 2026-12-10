import type { Usage } from './types.ts';

export const RATE_DATE = '2026-12-10';
export const RATE_SOURCES = [
  'https://developers.openai.com/api/docs/pricing',
  'https://platform.claude.com/docs/en/about-claude/pricing',
  'https://developers.openai.com/api/docs/models/gpt-5.2-codex',
  'https://ai.google.dev/gemini-api/docs/pricing',
];
type Rate = [fresh: number, output: number, read: number, write?: number, longWrite?: number];
export type Rates = Record<string, Rate>;
// Anthropic list prices per million tokens. Cache writes use the standard
// 1.25x (5 minute) and 2x (1 hour) multipliers on the input price.
const claudeRate = (fresh: number, output: number, read = fresh * .1): Rate => [fresh, output, read, fresh * 1.25, fresh * 2];
export const rates: Rates = {
  'gpt-6.2-astra': [8, 40, .4, 10, 20],
  'gpt-6.2-sol': [2, 10, .1, 2.5, 5],
  'gpt-6-astra': [10, 50, 1, 12.5, 25],
  'gpt-6.1-sol': [2, 10, .1, 2.5, 5],
  'gpt-6-sol': [2, 10, .1, 2.5, 5],
  'gpt-6.1-terra': [1, 5, .05, 1.25, 2.5],
  // Pre-GPT-6 rates (gpt-5.5 retired 2026-10-08; Sol dropped from $5/$30 to $2/$10 in GPT-6).
  'gpt-5.6-sol': [5, 30, .5],
  'gpt-5.5': [5, 30, .5],
  'gpt-5.2-codex': [1.75, 14, .175],
  'claude-fable-5-2': claudeRate(8, 40, .2),
  'claude-mythos-5-2': claudeRate(8, 40, .2),
  'claude-fable-5-1': claudeRate(10, 50),
  'claude-mythos-5-1': claudeRate(10, 50),
  'claude-fable-5': claudeRate(10, 50),
  'claude-mythos-5': claudeRate(10, 50),
  'claude-opus-5-5': claudeRate(4, 20, .2),
  'claude-opus-5': claudeRate(5, 25),
  'claude-opus-4-8': claudeRate(5, 25),
  'claude-opus-4-7': claudeRate(5, 25),
  'claude-opus-4-6': claudeRate(5, 25),
  'claude-opus-4-5': claudeRate(5, 25),
  'claude-sonnet-5-5': claudeRate(2, 10, .1),
  'claude-sonnet-5': claudeRate(2, 10),
  'claude-sonnet-4-6': claudeRate(3, 15),
  'claude-sonnet-4-5': claudeRate(3, 15),
  'claude-haiku-5-5': claudeRate(.1, .5),
  'claude-haiku-4-5': claudeRate(1, 5),
  // Google Gemini API Global rates as of RATE_DATE (gemini-3.8-flash uses intro rate through 2026-12-31).
  'gemini-4-carbon': [4, 20, .2],
  'gemini-4-argon': [4, 20, .2],
  'gemini-4-neon': [3, 15, .15],
  'gemini-4-hydrogen': [1.5, 7.5, .075],
  'gemini-3.8-flash': [.75, 3.75, .075],
};

export const n = (value: unknown): number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
export const modelFamily = (model?: string) => model
  ?.replace(/-(?:20\d{6}|20\d{2}-\d{2}-\d{2})$/, '')
  .replace(/^(gemini-[a-z0-9.-]+?)-(?:tiered-)?(?:low|medium|high|xhigh)$/i, '$1');

export function codexUsage(raw: any, requestKnown: boolean): Usage {
  const input = n(raw.input_tokens);
  const read = Math.min(input, n(raw.cached_input_tokens));
  const write = Math.min(input - read, n(raw.cache_write_input_tokens));
  return {
    fresh: input - read - write, read, write, output: n(raw.output_tokens),
    reasoning: typeof raw.reasoning_output_tokens === 'number' ? n(raw.reasoning_output_tokens) : undefined,
    requests: requestKnown && input > 0 && typeof raw.cached_input_tokens === 'number' ? 1 : undefined,
    hits: requestKnown && input > 0 && typeof raw.cached_input_tokens === 'number' ? Number(read > 0) : undefined,
  };
}

export function claudeUsage(raw: any): Usage {
  const read = n(raw.cache_read_input_tokens);
  const write = n(raw.cache_creation_input_tokens);
  const fresh = n(raw.input_tokens);
  const longWrite = raw.cache_creation ? Math.min(write, n(raw.cache_creation.ephemeral_1h_input_tokens)) : undefined;
  return {
    fresh, read, write, longWrite, output: n(raw.output_tokens),
    reasoning: typeof raw.output_tokens_details?.thinking_tokens === 'number' ? n(raw.output_tokens_details.thinking_tokens) : undefined,
    requests: fresh + read + write > 0 && typeof raw.cache_read_input_tokens === 'number' ? 1 : undefined,
    hits: fresh + read + write > 0 && typeof raw.cache_read_input_tokens === 'number' ? Number(read > 0) : undefined,
  };
}

// Antigravity transcripts record uncached fresh input in input_tokens separately
// from cache_read_tokens (each step's cache_read_tokens tracks prior fresh + read).
export function antigravityUsage(raw: any): Usage {
  const fresh = n(raw.input_tokens);
  const read = n(raw.cache_read_tokens);
  const hasCache = fresh + read > 0 && typeof raw.cache_read_tokens === 'number';
  return {
    fresh, read, write: 0, output: n(raw.output_tokens),
    requests: hasCache ? 1 : undefined,
    hits: hasCache ? Number(read > 0) : undefined,
  };
}

export function estimate(usage: Usage, model: string | undefined, custom: Rates): Usage {
  const rate = custom[model ?? ''] ?? rates[modelFamily(model) ?? ''];
  if (!Array.isArray(rate)) return usage;
  const [fresh, output, read, write, long] = rate;
  if (usage.write && (write === undefined || usage.longWrite === undefined || (usage.longWrite && long === undefined))) return usage;
  const longTokens = usage.longWrite ?? 0;
  const writeUsd = (usage.write - longTokens) * (write ?? 0) + longTokens * (long ?? 0);
  const cacheDeltaUsd = (usage.read * (fresh - read) + usage.write * fresh - writeUsd) / 1e6;
  return {
    ...usage, cacheDeltaUsd,
    estimatedUsd: (usage.fresh * fresh + usage.output * output + usage.read * read + writeUsd) / 1e6,
  };
}
