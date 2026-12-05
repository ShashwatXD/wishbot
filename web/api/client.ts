export const WORKING_REV = 'work';
const SSE_SEPARATOR = '\n\n';
const SSE_DATA = 'data:';

export interface Version {
  n: number;
  id: string;
  kind: 'build' | 'manual' | 'restore';
  date: string;
  summary: string;
  prompt: string;
  stats?: BuildStats;
  notes?: string[];
}

export interface Skill {
  id: string;
  name: string;
  tagline: string;
  description: string;
}

export interface BuildStats {
  skill: string;
  model: string;
  contextFiles: number;
  changed: string[];
  ms: number;
  outputTokens: number;
  costUsd: number;
  attempts: number;
}

export interface AppState {
  dir: string;
  name: string;
  versions: Version[];
  history: Version[];
  files: string[];
}

export interface AppSummary {
  name: string;
  dir: string;
  versions: number;
  updated: string;
}

export interface ProjectSummary {
  dir: string;
  name: string;
  created: string;
  updated: string;
  app: AppSummary | null;
}

export interface WorkspaceState {
  dir: string;
  projects: ProjectSummary[];
}

export interface ChatEntry {
  id: string;
  at: string;
  kind: 'build' | 'answer' | 'error';
  prompt: string;
  text: string;
  skill: string;
  versionId?: string;
  base?: string;
}

export interface ProjectState {
  dir: string;
  name: string;
  chat: ChatEntry[];
  app: AppState | null;
}

export type BuildTarget = { project: string } | { workspace: string };

export interface LlmTrace {
  id: string;
  at: string;
  model: string;
  app: string;
  request: string;
  attempt: number;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  costUsd: number;
  outcome: 'success' | 'retried' | 'failed';
  error?: string;
}

export interface TraceOverview {
  summary: { calls: number; costUsd: number; monthCostUsd: number; builds: number; finalResultRate: number; avgMs: number };
  traces: LlmTrace[];
}

export type BuildEvent =
  | { type: 'status'; message: string }
  | { type: 'progress'; chars: number }
  | { type: 'project'; dir: string; name: string }
  | { type: 'done'; dir: string; title?: string; version: Version; changed: string[]; usage: { ms: number; outputTokens: number }; costUsd: number; attempts: number }
  | { type: 'answer'; message: string; skill: string; costUsd: number }
  | { type: 'error'; message: string };

async function post<T>(route: string, body: unknown): Promise<T> {
  const res = await fetch(route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export const pickFolder = () => post<{ dir: string | null }>('/api/pick-folder', {});
export const loadWorkspace = (dir: string) => post<WorkspaceState>('/api/workspace', { dir });
export const loadProject = (dir: string) => post<ProjectState>('/api/project', { dir });
export interface SettingsSnapshot {
  model: string;
  fake: boolean;
  keyUrl: string;
  key: { source: 'app' | 'env' | null; hint: string; inEnv: boolean };
}

export const getSettings = () => post<SettingsSnapshot>('/api/settings', {});
export const saveKey = (key: string) => post<SettingsSnapshot & { verified: boolean }>('/api/settings/key', { key });
export const removeKey = () => post<SettingsSnapshot>('/api/settings/key/remove', {});
export const getSkills = () => post<Skill[]>('/api/skills', {});
export const getTraces = () => post<TraceOverview>('/api/traces', {});
export const openInEditor = (dir: string, file: string) => post<{ ok: true }>('/api/open-editor', { dir, file });
export const revertTo = (project: string, id: string) => post<ProjectState>('/api/revert', { project, id });

export async function generate(target: BuildTarget, prompt: string, skill: string, onEvent: (e: BuildEvent) => void): Promise<void> {
  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...target, prompt, skill }),
  });
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  let pending = '';
  for await (const text of readStream(res.body.pipeThrough(new TextDecoderStream()))) {
    const messages = (pending + text).split(SSE_SEPARATOR);
    pending = messages.pop() ?? '';
    messages.map((m) => m.trim()).filter((m) => m.startsWith(SSE_DATA)).forEach((m) => onEvent(parseEvent(m)));
  }
}

async function* readStream(stream: ReadableStream<string>): AsyncGenerator<string> {
  const reader = stream.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    yield value;
  }
}

function parseEvent(message: string): BuildEvent {
  return JSON.parse(message.slice(SSE_DATA.length)) as BuildEvent;
}

export function previewUrl(dir: string, rev: string): string {
  const bin = Array.from(new TextEncoder().encode(dir), (b) => String.fromCharCode(b)).join('');
  const encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `/p/${encoded}/${rev}/`;
}
