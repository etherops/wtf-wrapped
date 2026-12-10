export type Kind = 'launch' | 'review' | 'session' | 'human' | 'answer' | 'usage' | 'spawn' | 'complete' | 'commit' | 'deploy' | 'edit' | 'test' | 'start' | 'stop';
export type Usage = {
  fresh: number; read: number; write: number; longWrite?: number; output: number; reasoning?: number;
  requests?: number; hits?: number; estimatedUsd?: number; cacheDeltaUsd?: number;
};
export type Event = {
  id: string; t: number; s: string; k: Kind; at: number; sourceFile?: number;
  model?: string; u?: Usage; prof?: number; scold?: boolean; quick?: boolean; sure?: boolean;
  terms?: string[]; curses?: string[]; replies?: string[]; target?: string; outcome?: string; environment?: string;
};
export type Session = {
  id: string; provider: 'claude' | 'openai' | 'google'; surface: string; path: string;
  cwd?: string; parent?: string; child?: boolean; version?: string; project?: string;
};
export type Parsed = { sessions: Session[]; events: Event[]; bad: number; unknown: number };
export type Source = { type: string; path: string; label: string };
