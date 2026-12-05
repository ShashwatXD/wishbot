import { previewUrl, WORKING_REV, type AppSummary, type ProjectState, type Version, type WorkspaceState } from '../api/client.js';
import { dom, element, linkButton } from './dom.js';

export interface ViewState {
  workspace: WorkspaceState | null;
  project: ProjectState | null;
  viewing: string;
  busy: boolean;
}

export interface Actions {
  openApp: (dir: string) => void;
  viewVersion: (rev: string) => void;
  restore: (v: Version) => void;
}

const formatDate = (iso: string) => (iso ? new Date(iso).toLocaleString() : '');

function appItem(app: AppSummary, active: boolean, actions: Actions): HTMLLIElement {
  const li = element('li', active ? 'active' : '', element('span', '', app.name), element('span', 'muted', `${app.versions} v`));
  li.onclick = () => actions.openApp(app.dir);
  return li;
}

function versionItem(v: Version, isLatest: boolean, state: ViewState, actions: Actions): HTMLLIElement {
  const viewingThis = (isLatest && state.viewing === WORKING_REV) || v.sha === state.viewing;
  const buttons = element('span', '', linkButton('View', () => actions.viewVersion(isLatest ? WORKING_REV : v.sha)));
  if (!isLatest) buttons.append(linkButton('Restore', () => actions.restore(v)));

  const li = element(
    'li',
    viewingThis ? 'viewing' : '',
    element('div', '', `v${v.n} · ${v.summary}`),
    element('div', 'meta', element('span', '', formatDate(v.date)), buttons),
  );
  if (v.prompt) li.append(element('div', 'prompt', `“${v.prompt}”`));
  return li;
}

function renderHeader(state: ViewState): void {
  dom.workspace.textContent = state.workspace?.dir ?? 'No folder chosen';
  dom.appsSection.hidden = !state.workspace;
  if (!state.project) {
    dom.project.textContent = state.workspace ? 'New app: describe it below.' : 'Choose a folder to keep your apps in.';
    return;
  }
  dom.project.replaceChildren(
    element('strong', '', state.project.name),
    element('span', 'muted', ` · ${state.project.files.length} file(s)`),
  );
}

function renderPreview(state: ViewState): void {
  const project = state.project;
  if (!project?.versions.length) {
    dom.frame.removeAttribute('src');
    dom.previewLabel.textContent = 'No preview yet';
    dom.openTab.hidden = true;
    return;
  }
  const url = previewUrl(project.dir, state.viewing);
  dom.frame.src = `${url}?t=${Date.now()}`;
  dom.openTab.href = url;
  dom.openTab.hidden = false;
  const old = project.versions.find((v) => v.sha === state.viewing);
  dom.previewLabel.textContent = old ? `Viewing v${old.n} (older version)` : `Current files (v${project.versions[0]!.n})`;
}

export function renderBusy(state: ViewState): void {
  const canPrompt = !state.busy && !!state.workspace;
  dom.send.disabled = !canPrompt;
  dom.prompt.disabled = !canPrompt;
  dom.pick.disabled = state.busy;
  dom.newApp.disabled = state.busy;
  dom.prompt.placeholder = state.project
    ? `Ask for a change to ${state.project.name}, e.g. add a column for owner`
    : 'Describe a new app, e.g. A pricing calculator: seats × price per seat, 10% off above 50 seats';
  dom.versions.querySelectorAll('button').forEach((btn) => (btn.disabled = state.busy));
  dom.apps.querySelectorAll('li').forEach((li) => li.classList.toggle('disabled', state.busy));
}

export function render(state: ViewState, actions: Actions, withPreview = true): void {
  renderHeader(state);
  const apps = state.workspace?.apps ?? [];
  dom.apps.replaceChildren(...apps.map((a) => appItem(a, a.dir === state.project?.dir, actions)));
  const versions = state.project?.versions ?? [];
  dom.versions.replaceChildren(...versions.map((v, i) => versionItem(v, i === 0, state, actions)));
  if (withPreview) renderPreview(state);
  renderBusy(state);
}
