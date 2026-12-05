import { WORKING_REV, type ProjectSummary, type Version } from '../api/client.js';
import { attachPeek, hide as hidePeek } from '../preview/peek.js';
import { dom, element } from '../ui/dom.js';
import { icon, type IconName } from '../ui/icons.js';
import type { Actions, ViewState } from '../ui/state.js';

const folderName = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;

function navButton(iconName: IconName, label: string, meta: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const btn = element('button', active ? 'nav-item active' : 'nav-item', icon(iconName, 15), element('span', 'nav-text', label), element('span', 'nav-meta', meta));
  btn.type = 'button';
  btn.title = label;
  btn.onclick = onClick;
  return btn;
}

function projectItem(p: ProjectSummary, state: ViewState, actions: Actions): HTMLLIElement {
  const btn = navButton(p.app ? 'app' : 'chat', p.name, p.app ? `v${p.app.versions}` : '', p.dir === state.project?.dir, () => actions.openProject(p.dir));
  if (p.app) attachPeek(btn, p.app);
  return element('li', '', btn);
}

function versionItem(v: Version, isLatest: boolean, state: ViewState, actions: Actions): HTMLLIElement {
  const rev = isLatest ? WORKING_REV : v.id;
  const btn = element('button', state.viewing === rev ? 'nav-item active' : 'nav-item', element('span', 'nav-text', v.summary), element('span', 'nav-meta', `v${v.n}`));
  btn.type = 'button';
  btn.onclick = () => actions.viewVersion(rev);
  return element('li', '', btn);
}

export function renderSidebar(state: ViewState, actions: Actions): void {
  dom.workspace.textContent = state.workspace ? folderName(state.workspace.dir) : 'Choose folder';
  dom.pick.title = state.workspace ? `${state.workspace.dir} (click to change)` : 'Choose a folder for your projects';
  dom.projectsSection.hidden = !state.workspace;
  hidePeek();
  const projects = (state.workspace?.projects ?? []).map((p) => projectItem(p, state, actions));
  dom.projects.replaceChildren(...projects);
  const versions = state.app?.versions ?? [];
  dom.versionsSection.hidden = !versions.length;
  dom.versions.replaceChildren(...versions.map((v, i) => versionItem(v, i === 0, state, actions)));
}
