import { WORKING_REV, type AppSummary, type Version } from '../api/client.js';
import { renderLog } from '../chat/log.js';
import { renderSkills } from '../composer/skills.js';
import { renderPanel } from '../preview/panel.js';
import { attachPeek, hide as hidePeek } from '../preview/peek.js';
import { dom, element } from './dom.js';
import { icon } from './icons.js';
import type { Actions, ViewState } from './state.js';

const NEW_APP_PLACEHOLDER = 'Describe a new app, e.g. a pricing calculator with a 10% discount above 50 seats';

const folderName = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;

function navItem(label: string, meta: string, active: boolean, onClick: () => void): HTMLLIElement {
  const btn = element('button', active ? 'nav-item active' : 'nav-item', element('span', 'nav-text', label), element('span', 'nav-meta', meta));
  btn.type = 'button';
  btn.onclick = onClick;
  return element('li', '', btn);
}

function appItem(app: AppSummary, state: ViewState, actions: Actions): HTMLLIElement {
  const item = navItem(app.name, `v${app.versions}`, app.dir === state.project?.dir, () => actions.openApp(app.dir));
  const button = item.firstElementChild as HTMLButtonElement;
  button.prepend(icon('app', 15));
  attachPeek(button, app);
  return item;
}

function versionItem(v: Version, isLatest: boolean, state: ViewState, actions: Actions): HTMLLIElement {
  const rev = isLatest ? WORKING_REV : v.id;
  return navItem(v.summary, `v${v.n}`, state.viewing === rev, () => actions.viewVersion(rev));
}

function renderSidebar(state: ViewState, actions: Actions): void {
  dom.workspace.textContent = state.workspace ? folderName(state.workspace.dir) : 'Choose folder';
  dom.pick.title = state.workspace ? `${state.workspace.dir} (click to change)` : 'Choose a folder for your apps';
  dom.appsSection.hidden = !state.workspace;
  hidePeek();
  dom.apps.replaceChildren(...(state.workspace?.apps ?? []).map((a) => appItem(a, state, actions)));
  const versions = state.project?.versions ?? [];
  dom.versionsSection.hidden = !versions.length;
  dom.versions.replaceChildren(...versions.map((v, i) => versionItem(v, i === 0, state, actions)));
}

export function renderBusy(state: ViewState): void {
  const canPrompt = !state.busy && !!state.workspace;
  dom.send.disabled = !canPrompt;
  dom.prompt.disabled = !canPrompt;
  dom.pick.disabled = state.busy;
  dom.newApp.disabled = state.busy;
  dom.composerNew.disabled = state.busy;
  dom.skillButton.disabled = state.busy;
  dom.prompt.placeholder = state.project ? `Ask for a change to ${state.project.name}` : NEW_APP_PLACEHOLDER;
  document.querySelectorAll<HTMLButtonElement>('.nav-list button, .log button').forEach((btn) => (btn.disabled = state.busy));
}

export function render(state: ViewState, actions: Actions): void {
  const name = state.project?.name ?? (state.workspace ? 'New app' : 'Wishbot');
  dom.chatTitle.textContent = name;
  dom.target.replaceChildren(icon('app', 13), state.project ? state.project.name : 'New app');
  dom.target.hidden = !state.workspace;
  renderSidebar(state, actions);
  renderLog(state, actions);
  renderSkills(state, actions);
  renderPanel(state, actions);
  renderBusy(state);
}

export function mountIcons(): void {
  dom.newApp.append(icon('plus', 14));
  dom.send.append(icon('send', 16));
  dom.composerNew.append(icon('plus', 18));
  dom.pick.prepend(icon('folder', 15));
}
