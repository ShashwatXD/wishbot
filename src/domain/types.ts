export const WORKING_REV = 'work';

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

export type BuildTarget = { kind: 'existing'; dir: string } | { kind: 'new'; parent: string };

export interface FolderPicker {
  pick(): Promise<string | null>;
}

export interface LlmResult extends Changes {
  title?: string;
  summary: string;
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
  generate(req: LlmRequest): Promise<LlmResponse>;
}

export type BuildEvent =
  | { type: 'status'; message: string }
  | { type: 'progress'; chars: number }
  | { type: 'done'; dir: string; version: Version; changed: string[]; usage: LlmUsage; attempts: number }
  | { type: 'error'; message: string };
