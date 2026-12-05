import type { BuildStats, Version } from '../api/client.js';
import { element } from '../ui/dom.js';
import { icon, type IconName } from '../ui/icons.js';
import type { LiveRun } from '../ui/state.js';

type StepState = 'done' | 'active' | 'pending' | 'failed';
type Tone = 'ok' | 'bad' | 'run';

interface Step {
  title: string;
  detail: string;
  count?: string;
  unit?: string;
  state: StepState;
}

interface RunCard {
  label: string;
  meta: string;
  tone: Tone;
  steps: Step[];
}

const STEP_ICON: Partial<Record<StepState, IconName>> = { done: 'check', failed: 'cross' };
const TONE_ICON: Partial<Record<Tone, IconName>> = { ok: 'check', bad: 'cross' };
const NEW_APP_DETAIL = 'New app, nothing to read yet';
const READ_DETAIL = 'Sent the current files as context';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function stepItem(step: Step): HTMLLIElement {
  const mark = element('span', 'step-icon');
  const name = STEP_ICON[step.state];
  if (name) mark.append(icon(name, 13));
  const text = element('div', '', element('div', 'step-title', step.title), element('div', 'step-detail', step.detail));
  const count = step.count ? element('div', 'step-count', step.count, element('small', '', step.unit ?? '')) : element('span', '');
  return element('li', `step ${step.state}`, mark, text, count);
}

function renderCard(card: RunCard): HTMLDetailsElement {
  const name = TONE_ICON[card.tone];
  const mark = element('span', 'run-mark', ...(name ? [icon(name, 13)] : [element('span', 'spinner')]));
  const summary = element(
    'summary',
    '',
    mark,
    element('span', card.tone === 'run' ? 'run-label shimmer' : 'run-label', card.label),
    element('span', 'run-meta', card.meta),
    element('span', 'chevron', icon('chevron', 14)),
  );
  return element('details', `run ${card.tone}`, summary, element('ol', 'steps', ...card.steps.map(stepItem)));
}

export function versionCard(v: Version, stats: BuildStats): HTMLDetailsElement {
  const isNew = stats.contextFiles === 0;
  const retried = stats.attempts > 1;
  return renderCard({
    label: isNew ? `Built the app in ${seconds(stats.ms)}` : `Changed ${plural(stats.changed.length, 'file')} in ${seconds(stats.ms)}`,
    meta: retried ? 'retried once' : '',
    tone: 'ok',
    steps: [
      { title: 'Read the app', detail: isNew ? NEW_APP_DETAIL : READ_DETAIL, count: String(stats.contextFiles), unit: 'files', state: 'done' },
      { title: 'Generated the change', detail: `${stats.model} · ${seconds(stats.ms)}`, count: stats.outputTokens.toLocaleString(), unit: 'tokens', state: 'done' },
      {
        title: 'Applied it',
        detail: `${retried ? 'Edits did not match, so it rewrote the files · ' : ''}${stats.changed.join(', ')}`,
        count: String(stats.changed.length),
        unit: 'changed',
        state: 'done',
      },
      { title: `Saved as v${v.n}`, detail: 'Revert to it from the history menu', count: `$${stats.costUsd.toFixed(4)}`, unit: 'cost', state: 'done' },
    ],
  });
}

export function liveCard(run: LiveRun): HTMLDetailsElement {
  const failed = run.phase === 'failed';
  const retrying = run.phase === 'retrying';
  const card = renderCard({
    label: liveLabel(run),
    meta: seconds(performance.now() - run.started),
    tone: failed ? 'bad' : 'run',
    steps: [
      { title: 'Read the app', detail: run.isNew ? NEW_APP_DETAIL : READ_DETAIL, state: 'done' },
      {
        title: retrying ? 'Retrying with full files' : 'Generating the change',
        detail: failed ? (run.error ?? 'Failed') : 'Streaming from the model',
        count: run.chars.toLocaleString(),
        unit: 'chars',
        state: failed ? 'failed' : 'active',
      },
      { title: 'Apply it', detail: 'Check paths and apply the edits', state: 'pending' },
      { title: 'Save a version', detail: 'Nothing is saved unless every change applies', state: 'pending' },
    ],
  });
  card.id = 'live';
  card.dataset.phase = run.phase;
  return card;
}

function liveLabel(run: LiveRun): string {
  if (run.phase === 'failed') return 'Something went wrong';
  if (run.phase === 'retrying') return 'Fixing it up…';
  if (!run.chars) return 'Thinking…';
  return run.isNew ? 'Building…' : 'Writing changes…';
}

export function updateLiveCard(card: HTMLElement, run: LiveRun): void {
  card.querySelector('.run-label')!.textContent = liveLabel(run);
  card.querySelector('.run-meta')!.textContent = seconds(performance.now() - run.started);
  const count = card.querySelector('.step.active .step-count')?.firstChild;
  if (count) count.textContent = run.chars.toLocaleString();
}
