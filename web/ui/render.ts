import { renderLog } from '../chat/log.js';
import { renderSkills } from '../composer/skills.js';
import { renderPanel } from '../preview/panel.js';
import { renderHistory } from '../history/history.js';
import { renderSidebar } from '../sidebar/sidebar.js';
import { dom } from './dom.js';
import { icon } from './icons.js';
import type { Actions, ViewState } from './state.js';

const NEW_PROJECT_PLACEHOLDER = 'Describe an app or ask a question';
const CHAT_PLACEHOLDER = 'Ask a question or describe the app you want';

function placeholder(state: ViewState): string {
  if (state.app) return `Ask for a change to ${state.project?.name ?? 'this app'}`;
  return state.project ? CHAT_PLACEHOLDER : NEW_PROJECT_PLACEHOLDER;
}

export function renderBusy(state: ViewState): void {
  const canPrompt = !state.busy && !!state.workspace;
  dom.send.disabled = !canPrompt;
  dom.prompt.disabled = !canPrompt;
  dom.pick.disabled = state.busy;
  dom.newProject.disabled = state.busy || !state.workspace;
  dom.skillButton.disabled = state.busy;
  dom.prompt.placeholder = placeholder(state);
  document.querySelectorAll<HTMLButtonElement>('.nav-list button, .log button').forEach((btn) => (btn.disabled = state.busy));
}

export function render(state: ViewState, actions: Actions): void {
  const title = state.project?.name ?? (state.workspace ? 'New project' : 'Wishbot');
  dom.chatTitle.textContent = title;
  dom.target.replaceChildren(icon(state.app ? 'app' : 'folder', 13), state.project?.name ?? 'New project');
  dom.target.hidden = !state.workspace;
  renderSidebar(state, actions);
  renderHistory(state, actions);
  renderLog(state, actions);
  renderSkills(state, actions);
  renderPanel(state, actions);
  renderBusy(state);
}

export function mountIcons(): void {
  dom.newProject.append(icon('plus', 14));
  dom.send.append(icon('send', 16));
  dom.pick.prepend(icon('folder', 15));
}
