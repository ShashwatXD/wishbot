import type { AppState, ProjectState, Skill, Version, WorkspaceState } from '../api/client.js';

export interface LiveRun {
  prompt: string;
  isNew: boolean;
  phase: 'generating' | 'retrying' | 'failed';
  started: number;
  chars: number;
  error?: string;
}

export type PanelTab = 'preview' | 'code';
export type Device = 'desktop' | 'mobile';

export interface ViewState {
  workspace: WorkspaceState | null;
  project: ProjectState | null;
  app: AppState | null;
  viewing: string;
  busy: boolean;
  run: LiveRun | null;
  restoring: string | null;
  skills: Skill[];
  skill: string;
  tab: PanelTab;
  device: Device;
  file: string;
}

export interface Actions {
  pick: () => void;
  openProject: (dir: string) => void;
  newProject: () => void;
  viewVersion: (rev: string) => void;
  restore: (v: Version) => void;
  usePrompt: (text: string) => void;
  setTab: (tab: PanelTab) => void;
  setDevice: (device: Device) => void;
  selectFile: (file: string) => void;
  setSkill: (id: string) => void;
}
