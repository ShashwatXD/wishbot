import type { LlmTrace, TraceOverview } from '../api/client.js';
import { element } from '../ui/dom.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const OUTCOME_CHIP: Record<LlmTrace['outcome'], string> = { success: 'ok', retried: 'warn', failed: 'bad' };

const OUTCOME_LABEL: Record<LlmTrace['outcome'], string> = {
  success: 'Yes',
  retried: 'No, retried',
  failed: 'No, failed',
};

const TIME_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };

const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const count = (n: number) => n.toLocaleString();

function stat(label: string, value: string): HTMLDivElement {
  return element('div', 'stat', element('strong', '', value), element('span', '', label));
}

function cell(text: string, className = ''): HTMLTableCellElement {
  return element('td', className, text);
}

function row(t: LlmTrace): HTMLTableRowElement {
  const result = element('td', '', element('span', `chip ${OUTCOME_CHIP[t.outcome]}`, OUTCOME_LABEL[t.outcome]));
  if (t.error) result.title = t.error;
  return element(
    'tr',
    '',
    cell(new Date(t.at).toLocaleString(undefined, TIME_FORMAT)),
    cell(t.app, 'app-name'),
    cell(t.request, 'request'),
    cell(String(t.attempt), 'num'),
    cell(t.model, 'model-name'),
    cell(seconds(t.ms), 'num'),
    cell(`${count(t.inputTokens)} / ${count(t.outputTokens + t.thoughtTokens)}`, 'num'),
    cell(usd(t.costUsd), 'num'),
    result,
  );
}

export function renderTraces({ summary, traces }: TraceOverview): void {
  $<HTMLDivElement>('trace-summary').replaceChildren(
    stat('LLM calls', count(summary.calls)),
    stat('Total spent', usd(summary.costUsd)),
    stat('Spent this month', usd(summary.monthCostUsd)),
    stat('Builds with a final result', `${Math.round(summary.finalResultRate * 100)}% of ${count(summary.builds)}`),
    stat('Avg time per call', seconds(summary.avgMs)),
  );
  const empty = element('tr', '', element('td', 'muted', 'No LLM calls yet.'));
  $<HTMLTableSectionElement>('trace-rows').replaceChildren(...(traces.length ? traces.map(row) : [empty]));
}
