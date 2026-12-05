export const WORKING_REV = 'work';
export const META_DIR = '.wishbot';
export const APP_DIR = 'app';

export type VersionKind = 'build' | 'manual' | 'restore';

export interface FileContent {
  path: string;
  content: string;
}

export interface FileEdit {
  path: string;
  find: string;
  replace: string;
}

export interface Changes {
  files?: FileContent[];
  edits?: FileEdit[];
}

export const DEFAULT_SKILL = 'builder';

export interface Limits {
  maxInputTokens: number;
  maxOutputTokens: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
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

export interface Version {
  n: number;
  id: string;
  kind: VersionKind;
  date: string;
  summary: string;
  prompt: string;
  stats?: BuildStats;
  notes?: string[];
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

export type ChatKind = 'build' | 'answer' | 'error';

export interface ChatEntry {
  id: string;
  at: string;
  kind: ChatKind;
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

export type BuildTarget = { kind: 'existing'; dir: string } | { kind: 'new'; dir: string };

export type ChatTarget = { project: string } | { workspace: string };

export interface BuildOptions {
  skill?: string;
  history?: string[];
}

export interface FolderPicker {
  pick(): Promise<string | null>;
}

export type KeyCheck = 'valid' | 'invalid' | 'unknown';

export interface KeySource {
  apiKey(): string;
}

export interface KeyVerifier {
  verify(key: string): Promise<KeyCheck>;
}

export interface StoredSettings {
  geminiApiKey?: string;
}

export interface SettingsStore {
  load(): Promise<StoredSettings>;
  save(settings: StoredSettings): Promise<void>;
}

export interface SettingsSnapshot {
  model: string;
  fake: boolean;
  keyUrl: string;
  key: { source: 'app' | 'env' | null; hint: string; inEnv: boolean };
}

export interface EditorLauncher {
  open(dir: string, file: string): Promise<void>;
}

export type ReplyMode = 'build' | 'answer';

export interface LlmResult extends Changes {
  mode?: ReplyMode;
  title?: string;
  summary: string;
  notes?: string[];
}

export interface LlmUsage {
  ms: number;
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
}

export interface LlmRequest {
  system: string;
  user: string;
  request: string;
  onProgress?: (chars: number) => void;
}

export interface LlmResponse {
  result: LlmResult;
  usage: LlmUsage;
}

export interface LlmClient {
  readonly model: string;
  generate(req: LlmRequest): Promise<LlmResponse>;
}

export type BuildEvent =
  | { type: 'status'; message: string }
  | { type: 'progress'; chars: number }
  | { type: 'project'; dir: string; name: string }
  | { type: 'done'; dir: string; title?: string; version: Version; changed: string[]; usage: LlmUsage; costUsd: number; attempts: number }
  | { type: 'answer'; message: string; skill: string; usage: LlmUsage; costUsd: number }
  | { type: 'error'; message: string };

export type TraceOutcome = 'success' | 'retried' | 'failed';

export interface LlmTrace extends LlmUsage {
  id: string;
  at: string;
  model: string;
  app: string;
  request: string;
  attempt: number;
  costUsd: number;
  outcome: TraceOutcome;
  error?: string;
}

export interface TraceSummary {
  calls: number;
  costUsd: number;
  monthCostUsd: number;
  builds: number;
  finalResultRate: number;
  avgMs: number;
}

export interface TraceOverview {
  summary: TraceSummary;
  traces: LlmTrace[];
}

export interface TraceStore {
  append(trace: LlmTrace): Promise<void>;
  list(): Promise<LlmTrace[]>;
}
