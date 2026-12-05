import type { Skill } from '../api/client.js';
import { dom, element } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import type { Actions, ViewState } from '../ui/state.js';

const LAST_KEY = 'wishbot.skill';
const appKey = (dir: string) => `${LAST_KEY}:${dir}`;
const GAP_PX = 8;

export const DEFAULT_SKILL = 'builder';

export const dot = (id: string, small = false) => element('span', `dot skill-${id}${small ? ' small' : ''}`);

export function skillName(state: ViewState, id: string | undefined): string {
  return state.skills.find((s) => s.id === id)?.name ?? 'Wishbot';
}

export function savedSkill(skills: Skill[], dir: string | null): string {
  const saved = (dir && localStorage.getItem(appKey(dir))) || localStorage.getItem(LAST_KEY);
  return skills.some((s) => s.id === saved) ? saved! : DEFAULT_SKILL;
}

export function saveSkill(id: string, dir: string | null): void {
  localStorage.setItem(LAST_KEY, id);
  if (dir) localStorage.setItem(appKey(dir), id);
}

function option(skill: Skill, selected: boolean, actions: Actions): HTMLButtonElement {
  const text = element(
    'span',
    '',
    element('strong', '', skill.name),
    element('span', 'muted', skill.tagline),
    element('p', '', skill.description),
  );
  const btn = element('button', 'skill-option', dot(skill.id), text, selected ? element('span', 'check', icon('check', 15)) : element('span', ''));
  btn.type = 'button';
  btn.setAttribute('role', 'option');
  btn.setAttribute('aria-selected', String(selected));
  btn.title = skill.description;
  btn.onclick = () => {
    dom.skillMenu.hidePopover();
    actions.setSkill(skill.id);
  };
  return btn;
}

export function renderSkills(state: ViewState, actions: Actions): void {
  dom.skillButton.hidden = !state.skills.length;
  dom.skillButton.replaceChildren(dot(state.skill, true), skillName(state, state.skill), element('span', 'chevron', icon('chevron', 14)));
  dom.skillList.replaceChildren(...state.skills.map((s) => option(s, s.id === state.skill, actions)));
}

export function mountSkills(): void {
  dom.skillMenu.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState !== 'open') return;
    const anchor = dom.skillButton.getBoundingClientRect();
    const left = Math.max(GAP_PX, anchor.right - dom.skillMenu.offsetWidth);
    dom.skillMenu.style.top = `${anchor.top - dom.skillMenu.offsetHeight - GAP_PX}px`;
    dom.skillMenu.style.left = `${left}px`;
  });
}
