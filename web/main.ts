import {
  generate,
  getSkills,
  loadProject,
  loadWorkspace,
  openInEditor,
  pickFolder,
  restoreVersion,
  WORKING_REV,
  type BuildEvent,
  type BuildTarget,
  type ProjectState,
  type Version,
} from './api/client.js';
import { renderLive } from './chat/log.js';
import { DEFAULT_SKILL, mountSkills, saveSkill, savedSkill } from './composer/skills.js';
import { mountPanel, renderPanel } from './preview/panel.js';
import { mountResizer } from './preview/resizer.js';
import { dom, setStatus } from './ui/dom.js';
import { mountIcons, render, renderBusy } from './ui/render.js';
import type { Actions, LiveRun, ViewState } from './ui/state.js';

const LAST_WORKSPACE_KEY = 'wishbot.workspace';
const LAST_PROJECT_KEY = 'wishbot.project';
const STATUS_TICK_MS = 100;
const RETRY_PREFIX = 'Edits did not apply';
const RESTORE_MIN_MS = 1000;
const DEFAULT_FILE = 'index.html';

const UNEXPECTED = 'Something went wrong. Reload the page; if you just updated Wishbot, restart the server.';

function errorText(err: unknown): string {
  if (err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError) {
    console.error(err);
    return UNEXPECTED;
  }
  return (err as Error).message;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const state: ViewState = {
  workspace: null,
  project: null,
  app: null,
  viewing: WORKING_REV,
  busy: false,
  run: null,
  restoring: null,
  skills: [],
  skill: DEFAULT_SKILL,
  tab: 'preview',
  device: 'desktop',
  file: DEFAULT_FILE,
};

const actions: Actions = {
  pick: () => void guarded(pick),
  usePrompt: (text) => {
    dom.prompt.value = text;
    dom.prompt.focus();
  },
  openProject: (dir) => void guarded(() => openProject(dir)),
  newProject: () => {
    if (state.busy || !state.workspace) return;
    showProject(null);
    dom.prompt.focus();
  },
  viewVersion: (rev) => {
    state.viewing = rev;
    render(state, actions);
  },
  restore: (v) => void guarded(() => restore(v)),
  setTab: (tab) => {
    state.tab = tab;
    renderPanel(state, actions);
  },
  setDevice: (device) => {
    state.device = device;
    renderPanel(state, actions);
  },
  setSkill: (id) => {
    state.skill = id;
    saveSkill(id, state.project?.dir ?? null);
    render(state, actions);
    dom.prompt.focus();
  },
  selectFile: (file) => {
    state.file = file;
    state.tab = 'code';
    renderPanel(state, actions);
  },
};

async function guarded(task: () => Promise<void>): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  renderBusy(state);
  try {
    await task();
  } catch (err) {
    setStatus(errorText(err), true);
  } finally {
    state.busy = false;
    renderBusy(state);
  }
}

function remember(key: string, value: string | null): void {
  if (value) localStorage.setItem(key, value);
  else localStorage.removeItem(key);
}

async function pick(): Promise<void> {
  setStatus('Choose a folder in the dialog…');
  const { dir } = await pickFolder();
  if (dir) await useWorkspace(dir);
  else setStatus('No folder chosen.');
}

async function useWorkspace(dir: string): Promise<void> {
  state.workspace = await loadWorkspace(dir);
  remember(LAST_WORKSPACE_KEY, state.workspace.dir);
  setStatus('');
  const last = localStorage.getItem(LAST_PROJECT_KEY);
  const project = (state.workspace.projects ?? []).find((p) => p.dir === last);
  if (project) return openProject(project.dir);
  showProject(null);
}

async function openProject(dir: string): Promise<void> {
  showProject(await loadProject(dir));
  setStatus('');
  dom.prompt.focus();
}

function showProject(project: ProjectState | null): void {
  state.project = project;
  state.app = project?.app ?? null;
  state.viewing = WORKING_REV;
  state.run = null;
  state.skill = savedSkill(state.skills, project?.dir ?? null);
  const files = state.app?.files ?? [];
  if (!files.includes(state.file)) state.file = files.includes(DEFAULT_FILE) ? DEFAULT_FILE : (files[0] ?? DEFAULT_FILE);
  remember(LAST_PROJECT_KEY, project?.dir ?? null);
  render(state, actions);
}

async function restore(v: Version): Promise<void> {
  if (!state.app || !state.project) return;
  state.restoring = v.id;
  render(state, actions);
  try {
    const [app] = await Promise.all([restoreVersion(state.app.dir, v.id), sleep(RESTORE_MIN_MS)]);
    state.app = { ...app, name: state.project.name };
    state.project = { ...state.project, app: state.app };
    state.viewing = WORKING_REV;
  } finally {
    state.restoring = null;
    render(state, actions);
  }
  setStatus(`Restored v${v.n} as v${state.app.versions[0]!.n}.`);
}

async function openEditor(): Promise<void> {
  if (!state.app) return;
  setStatus('Opening VS Code…');
  try {
    await openInEditor(state.app.dir, state.tab === 'code' ? state.file : DEFAULT_FILE);
    setStatus('');
  } catch (err) {
    setStatus(errorText(err), true);
  }
}

async function refreshAfterRun(projectDir: string): Promise<void> {
  state.workspace = await loadWorkspace(state.workspace!.dir);
  await openProject(projectDir);
}

async function build(prompt: string): Promise<void> {
  const target: BuildTarget = state.project ? { project: state.project.dir } : { workspace: state.workspace!.dir };
  const run: LiveRun = { prompt, isNew: !state.app, phase: 'generating', started: performance.now(), chars: 0 };
  let projectDir = state.project?.dir ?? null;
  let finished = false;
  state.run = run;
  dom.prompt.value = '';
  render(state, actions);
  setStatus('');
  const tick = setInterval(() => renderLive(run), STATUS_TICK_MS);

  try {
    await generate(target, prompt, state.skill, (e: BuildEvent) => {
      if (e.type === 'project') projectDir = e.dir;
      else if (e.type === 'status' && e.message.startsWith(RETRY_PREFIX)) run.phase = 'retrying';
      else if (e.type === 'progress') run.chars = e.chars;
      else if (e.type === 'done' || e.type === 'answer') finished = true;
      else if (e.type === 'error') throw new Error(e.message);
    });
    if (!finished) throw new Error('Connection closed before the build finished.');
    clearInterval(tick);
    await refreshAfterRun(projectDir!);
  } catch (err) {
    clearInterval(tick);
    if (projectDir) return refreshAfterRun(projectDir).catch(() => undefined);
    run.phase = 'failed';
    run.error = errorText(err);
    render(state, actions);
  }
}

dom.pick.onclick = actions.pick;
dom.newProject.onclick = actions.newProject;

dom.promptForm.onsubmit = (e) => {
  e.preventDefault();
  const prompt = dom.prompt.value.trim();
  if (!prompt || !state.workspace) return;
  void guarded(() => build(prompt));
};

dom.prompt.onkeydown = (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) dom.promptForm.requestSubmit();
};

const lastWorkspace = localStorage.getItem(LAST_WORKSPACE_KEY);
mountIcons();
mountPanel(actions, () => void openEditor());
mountResizer();
mountSkills();
render(state, actions);
void getSkills()
  .then((skills) => {
    state.skills = skills;
    state.skill = savedSkill(skills, state.project?.dir ?? null);
    render(state, actions);
  })
  .catch((err: unknown) => setStatus(errorText(err), true));
if (lastWorkspace) void guarded(() => useWorkspace(lastWorkspace));
