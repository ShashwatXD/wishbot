import {
  generate,
  loadWorkspace,
  openProject,
  pickFolder,
  restoreVersion,
  WORKING_REV,
  type BuildEvent,
  type BuildTarget,
  type Version,
} from './api/client.js';
import { dom, setStatus } from './ui/dom.js';
import { render, renderBusy, type Actions, type ViewState } from './ui/render.js';

const LAST_WORKSPACE_KEY = 'wishbot.workspace';
const STATUS_TICK_MS = 100;

const state: ViewState = { workspace: null, project: null, viewing: WORKING_REV, busy: false };

const actions: Actions = {
  openApp: (dir) => void guarded(() => openApp(dir)),
  viewVersion: (rev) => {
    state.viewing = rev;
    render(state, actions);
  },
  restore: (v) => void guarded(() => restore(v)),
};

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
  localStorage.setItem(LAST_WORKSPACE_KEY, ws.dir);
  render(state, actions);
  setStatus(ws.apps.length ? `${ws.apps.length} app(s) here. Pick one or describe a new app.` : 'Describe your first app below.');
}

async function openApp(dir: string): Promise<void> {
  state.project = await openProject(dir);
  state.viewing = WORKING_REV;
  if (state.workspace) localStorage.setItem(LAST_WORKSPACE_KEY, state.workspace.dir);
  render(state, actions);
  setStatus('');
  dom.prompt.focus();
}

async function restore(v: Version): Promise<void> {
  if (!state.project || !confirm(`Restore v${v.n}? This adds a new version; nothing is deleted.`)) return;
  state.project = await restoreVersion(state.project.dir, v.sha);
  state.viewing = WORKING_REV;
  render(state, actions);
  setStatus(`Restored v${v.n} as v${state.project.versions[0]!.n}.`);
}

async function build(prompt: string): Promise<void> {
  const target: BuildTarget = state.project ? { dir: state.project.dir } : { parent: state.workspace!.dir };
  const started = performance.now();
  const progress = { phase: 'Generating…', chars: 0 };
  const outcomes: BuildEvent[] = [];
  const tick = setInterval(() => {
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    setStatus(`${progress.phase} ${secs}s · ${progress.chars.toLocaleString()} chars`);
  }, STATUS_TICK_MS);

  try {
    await generate(target, prompt, (e) => {
      if (e.type === 'status') progress.phase = e.message;
      else if (e.type === 'progress') progress.chars = e.chars;
      else outcomes.push(e);
    });
  } finally {
    clearInterval(tick);
  }

  const result = outcomes.at(-1);
  if (!result) throw new Error('Connection closed before the build finished.');
  if (result.type === 'error') throw new Error(result.message);
  if (result.type !== 'done') return;

  dom.prompt.value = '';
  state.workspace = await loadWorkspace(state.workspace!.dir);
  await openApp(result.dir);
  const secs = (result.usage.ms / 1000).toFixed(1);
  const tokens = result.usage.outputTokens ? ` · ${result.usage.outputTokens.toLocaleString()} tokens out` : '';
  setStatus(`v${result.version.n} saved · ${secs}s${tokens}${result.attempts > 1 ? ' · retried once' : ''}`);
}

dom.pick.onclick = () =>
  void guarded(async () => {
    setStatus('Choose a folder in the dialog…');
    const { dir } = await pickFolder();
    if (dir) await useWorkspace(dir);
    else setStatus('No folder chosen.');
  });

dom.newApp.onclick = () => {
  if (state.busy) return;
  state.project = null;
  render(state, actions);
  setStatus('New app: describe it below.');
  dom.prompt.focus();
};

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
render(state, actions);
if (lastWorkspace) void guarded(() => useWorkspace(lastWorkspace));
