import { WORKING_REV, type Version } from '../api/client.js';
import { dom, element, replay, textButton } from '../ui/dom.js';
import { dot, skillName } from '../composer/skills.js';
import { icon } from '../ui/icons.js';
import type { Actions, LiveRun, ViewState } from '../ui/state.js';
import { liveCard, updateLiveCard, versionCard } from './run-card.js';

const EXAMPLES = [
  'Pricing calculator: seats × price per seat, 10% off above 50 seats',
  'Go-live tracker with owner, due date and status',
  'Weekly active users dashboard with a line chart',
];
const TIME_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

const seen = { dir: '', keys: new Set<string>(), live: false };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, TIME_FORMAT);

function byline(skill: string | undefined, name: string, meta: string, ...extra: Node[]): HTMLDivElement {
  const avatar = skill ? dot(skill, true) : element('span', 'avatar');
  return element('div', 'byline', avatar, element('span', '', name), element('span', 'muted', meta), element('span', 'spacer'), ...extra);
}

function notes(v: Version, name: string): HTMLElement | null {
  if (!v.notes?.length) return null;
  const items = v.notes.map((n) => element('li', '', n));
  return element('div', `notes skill-${v.stats?.skill ?? ''}`, element('div', 'notes-head', `${name} notes`), element('ul', '', ...items));
}

function versionActions(v: Version, isLatest: boolean, state: ViewState, actions: Actions): HTMLSpanElement {
  if (state.restoring === v.id) return element('span', 'actions', element('span', 'tag loading', element('span', 'spinner'), 'Restoring…'));
  const rev = isLatest ? WORKING_REV : v.id;
  const view = state.viewing === rev ? element('span', 'tag', 'Previewing') : textButton('View', () => actions.viewVersion(rev));
  const box = element('span', 'actions', view);
  if (!isLatest) box.append(textButton('Restore', () => actions.restore(v)));
  return box;
}

function turn(v: Version, isLatest: boolean, state: ViewState, actions: Actions): Node[] {
  const buttons = versionActions(v, isLatest, state, actions);
  if (v.kind !== 'build') {
    const text = v.kind === 'manual' ? `You edited the files by hand, saved as v${v.n}` : `${v.summary.replace(/^restore/, 'Restored')}, saved as v${v.n}`;
    return [element('div', 'system', icon(v.kind === 'manual' ? 'pencil' : 'restore', 14), element('span', '', text), element('span', 'spacer'), buttons)];
  }
  const reply = element('div', 'reply');
  if (v.stats) reply.append(versionCard(v, v.stats));
  const skill = v.stats?.skill;
  const name = skillName(state, skill);
  reply.append(element('div', 'reply-text', v.summary));
  const noteBox = notes(v, name);
  if (noteBox) reply.append(noteBox);
  reply.append(byline(skill, name, `v${v.n} · ${when(v.date)}`, buttons));
  return v.prompt ? [element('div', 'bubble', v.prompt), reply] : [reply];
}

function liveTurn(run: LiveRun): Node[] {
  const reply = element('div', 'reply', liveCard(run));
  if (run.error) reply.append(element('div', 'reply-text error', run.error), byline(undefined, 'Wishbot', 'Nothing was saved'));
  return [element('div', 'bubble', run.prompt), reply];
}

function emptyState(state: ViewState, actions: Actions): HTMLDivElement {
  if (!state.workspace) {
    const pick = element('button', 'primary', 'Choose folder');
    pick.type = 'button';
    pick.onclick = actions.pick;
    return element('div', 'empty', element('h2', '', 'Build an internal tool in a sentence'), element('div', '', 'Choose a folder to keep your apps in.'), pick);
  }
  const examples = EXAMPLES.map((text) => {
    const chip = element('button', 'example', text);
    chip.type = 'button';
    chip.onclick = () => actions.usePrompt(text);
    return chip;
  });
  return element('div', 'empty', element('h2', '', 'What should we build?'), element('div', '', 'Describe a tool, or start from an example.'), element('div', 'examples', ...examples));
}

type Entrance = 'enter' | 'settled' | null;

function keyed(key: string, nodes: Node[], entrance: Entrance): Node[] {
  if (!seen.keys.has(key) && entrance) nodes.forEach((n) => n instanceof HTMLElement && n.classList.add(entrance));
  seen.keys.add(key);
  return nodes;
}

export function renderLog(state: ViewState, actions: Actions): void {
  const dir = state.project?.dir ?? '';
  const switched = dir !== seen.dir;
  const entrance: Entrance = switched ? null : seen.live && !state.run ? 'settled' : 'enter';
  if (switched) {
    seen.dir = dir;
    seen.keys.clear();
    replay(dom.log, 'switch');
  }
  const versions = [...(state.project?.versions ?? [])].reverse();
  const items = versions.flatMap((v, i) => keyed(v.id, turn(v, i === versions.length - 1, state, actions), entrance));
  if (state.run) items.push(...keyed(`live:${state.run.started}`, liveTurn(state.run), 'enter'));
  if (!items.length) items.push(...keyed(`empty:${!!state.workspace}`, [emptyState(state, actions)], 'enter'));
  seen.live = !!state.run;
  dom.log.replaceChildren(...items);
  dom.log.scrollTop = dom.log.scrollHeight;
}

export function renderLive(run: LiveRun): void {
  const card = document.getElementById('live');
  if (card?.dataset.phase === run.phase) updateLiveCard(card, run);
  else card?.replaceWith(liveCard(run));
}
