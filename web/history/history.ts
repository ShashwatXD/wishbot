import { WORKING_REV, type Version } from '../api/client.js';
import { dom, element } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import type { Actions, ViewState } from '../ui/state.js';

const GAP_PX = 6;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function ago(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < MINUTE_MS) return 'just now';
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)}m ago`;
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function label(v: Version): string {
  const text = v.kind === 'manual' ? 'Edited by hand' : v.prompt || v.summary;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function row(v: Version, current: string, state: ViewState, actions: Actions): HTMLLIElement {
  const isCurrent = v.id === current;
  const rev = isCurrent ? WORKING_REV : v.id;
  const viewing = state.viewing === rev;
  const meta = `v${v.n} · ${ago(v.date)}${viewing && !isCurrent ? ' · previewing' : ''}`;
  const view = element('button', 'history-view', element('span', 'history-dot'), element('span', 'history-body', element('span', 'history-text', label(v)), element('span', 'history-meta', meta)));
  view.type = 'button';
  view.title = `Preview v${v.n}: ${v.summary}`;
  view.onclick = () => actions.viewVersion(rev);
  const end = isCurrent ? element('span', 'history-current', 'Current') : element('button', 'history-revert', 'Revert');
  if (!isCurrent) {
    (end as HTMLButtonElement).type = 'button';
    end.title = `Make v${v.n} the current version`;
    end.onclick = () => {
      dom.historyMenu.hidePopover();
      actions.revert(v);
    };
  }
  const cls = ['history-row', isCurrent && 'current', viewing && 'viewing'].filter(Boolean).join(' ');
  return element('li', cls, view, end);
}

export function renderHistory(state: ViewState, actions: Actions): void {
  const history = state.app?.history ?? [];
  const current = state.app?.versions[0]?.id ?? '';
  dom.historyButton.hidden = !history.length;
  dom.historyList.replaceChildren(...history.map((v) => row(v, current, state, actions)));
}

export function mountHistory(): void {
  dom.historyButton.append(icon('history', 17));
  dom.historyMenu.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState !== 'open') return;
    const anchor = dom.historyButton.getBoundingClientRect();
    dom.historyMenu.style.top = `${anchor.bottom + GAP_PX}px`;
    dom.historyMenu.style.left = `${Math.max(GAP_PX, anchor.right - dom.historyMenu.offsetWidth)}px`;
  });
}
