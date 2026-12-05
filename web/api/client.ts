export const WORKING_REV = 'work';
const SSE_SEPARATOR = '\n\n';
const SSE_DATA = 'data:';

export interface Version {
  n: number;
  sha: string;
  date: string;
  summary: string;
  prompt: string;
}

export interface ProjectState {
  dir: string;
  name: string;
  versions: Version[];
  files: string[];
}

export interface AppSummary {
  name: string;
  dir: string;
  versions: number;
  updated: string;
}

export interface WorkspaceState {
  dir: string;
  isProject: boolean;
  apps: AppSummary[];
}

export type BuildTarget = { dir: string } | { parent: string };

export type BuildEvent =
  | { type: 'status'; message: string }
  | { type: 'progress'; chars: number }
  | { type: 'done'; dir: string; version: Version; usage: { ms: number; outputTokens: number }; attempts: number }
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
export const openProject = (dir: string) => post<ProjectState>('/api/open', { dir });
export const restoreVersion = (dir: string, sha: string) => post<ProjectState>('/api/restore', { dir, sha });

export async function generate(target: BuildTarget, prompt: string, onEvent: (e: BuildEvent) => void): Promise<void> {
  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...target, prompt }),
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
