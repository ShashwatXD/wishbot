import {
  generate,
  getSkills,
  loadWorkspace,
  openInEditor,
  openProject,
  pickFolder,
  restoreVersion,
  WORKING_REV,
  type BuildEvent,
  type BuildTarget,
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
const STATUS_TICK_MS = 100;
const RETRY_PREFIX = 'Edits did not apply';
const RESTORE_MIN_MS = 1000;
const DEFAULT_FILE = 'index.html';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const state: ViewState = {
  workspace: null,
  project: null,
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
  openApp: (dir) => void guarded(() => openApp(dir)),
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

async function openEditor(): Promise<void> {
  if (!state.project) return;
  setStatus('Opening VS Code…');
  try {
    await openInEditor(state.project.dir, state.tab === 'code' ? state.file : DEFAULT_FILE);
    setStatus('');
  } catch (err) {
    setStatus((err as Error).message, true);
  }
}

async function guarded(task: () => Promise<void>): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  renderBusy(state);
  try {
    await task();
  } catch (err) {
    setStatus((err as Error).message, true);
  } finally {
    state.busy = false;
    renderBusy(state);
  }
}

async function pick(): Promise<void> {
  setStatus('Choose a folder in the dialog…');
  const { dir } = await pickFolder();
  if (dir) await useWorkspace(dir);
  else setStatus('No folder chosen.');
}

async function useWorkspace(dir: string): Promise<void> {
  const ws = await loadWorkspace(dir);
  if (ws.isProject) {
    const parent = dir.replace(/[\\/][^\\/]+$/, '');
    state.workspace = await loadWorkspace(parent);
    await openApp(dir);
    return;
  }
  state.workspace = ws;
  state.project = null;
  state.run = null;
  localStorage.setItem(LAST_WORKSPACE_KEY, ws.dir);
  render(state, actions);
  setStatus('');
}

async function openApp(dir: string): Promise<void> {
  state.project = await openProject(dir);
  state.skill = savedSkill(state.skills, dir);
  state.viewing = WORKING_REV;
  if (!state.project.files.includes(state.file)) state.file = state.project.files.includes(DEFAULT_FILE) ? DEFAULT_FILE : (state.project.files[0] ?? DEFAULT_FILE);
  state.run = null;
  if (state.workspace) localStorage.setItem(LAST_WORKSPACE_KEY, state.workspace.dir);
  render(state, actions);
  setStatus('');
  dom.prompt.focus();
}

async function restore(v: Version): Promise<void> {
  if (!state.project) return;
  state.restoring = v.id;
  render(state, actions);
  try {
    const [project] = await Promise.all([restoreVersion(state.project.dir, v.id), sleep(RESTORE_MIN_MS)]);
    state.project = project;
    state.viewing = WORKING_REV;
  } finally {
    state.restoring = null;
    render(state, actions);
  }
  setStatus(`Restored v${v.n} as v${state.project.versions[0]!.n}.`);
}

async function build(prompt: string): Promise<void> {
  const target: BuildTarget = state.project ? { dir: state.project.dir } : { parent: state.workspace!.dir };
  const run: LiveRun = { prompt, isNew: !state.project, phase: 'generating', started: performance.now(), chars: 0 };
  const outcomes: BuildEvent[] = [];
  state.run = run;
  dom.prompt.value = '';
  render(state, actions);
  setStatus('');
  const tick = setInterval(() => renderLive(run), STATUS_TICK_MS);

  try {
    await generate(target, prompt, state.skill, (e) => {
      if (e.type === 'status' && e.message.startsWith(RETRY_PREFIX)) run.phase = 'retrying';
      else if (e.type === 'progress') run.chars = e.chars;
      else if (e.type === 'done' || e.type === 'error') outcomes.push(e);
    });
    const result = outcomes.at(-1);
    if (!result) throw new Error('Connection closed before the build finished.');
    if (result.type === 'error') throw new Error(result.message);
    if (result.type !== 'done') return;
    state.workspace = await loadWorkspace(state.workspace!.dir);
    await openApp(result.dir);
  } catch (err) {
    run.phase = 'failed';
    run.error = (err as Error).message;
    render(state, actions);
  } finally {
    clearInterval(tick);
  }
}

dom.pick.onclick = actions.pick;


dom.newApp.onclick = () => {
  if (state.busy) return;
  state.project = null;
  state.run = null;
  state.viewing = WORKING_REV;
  state.skill = savedSkill(state.skills, null);
  render(state, actions);
  setStatus('');
  dom.prompt.focus();
};
dom.composerNew.onclick = () => dom.newApp.click();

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
  .catch((err: Error) => setStatus(err.message, true));
if (lastWorkspace) void guarded(() => useWorkspace(lastWorkspace));
