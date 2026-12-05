import { randomUUID } from 'node:crypto';
import { costUsd, type Prices } from '../../domain/pricing.ts';
import type { LlmTrace, TraceOverview, TraceStore, TraceSummary } from '../../domain/types.ts';

const MAX_LISTED = 200;
const MAX_REQUEST_CHARS = 300;
const MONTH_PREFIX_CHARS = 7;
const DAY_PREFIX_CHARS = 10;

export type TraceInput = Omit<LlmTrace, 'id' | 'at' | 'costUsd'>;

export class TraceService {
  private readonly store: TraceStore;
  private readonly prices: Prices;

  constructor(store: TraceStore, prices: Prices) {
    this.store = store;
    this.prices = prices;
  }

  cost(usage: Parameters<typeof costUsd>[0]): number {
    return costUsd(usage, this.prices);
  }

  async record(input: TraceInput): Promise<void> {
    const trace: LlmTrace = {
      ...input,
      id: randomUUID(),
      at: new Date().toISOString(),
      request: input.request.slice(0, MAX_REQUEST_CHARS),
      costUsd: this.cost(input),
    };
    await this.store.append(trace).catch((err: Error) => console.error('[trace] could not save:', err.message));
  }

  async spend(): Promise<{ todayUsd: number; monthUsd: number }> {
    const now = new Date().toISOString();
    const traces = await this.store.list();
    const since = (chars: number) => traces.filter((t) => t.at.startsWith(now.slice(0, chars))).reduce((sum, t) => sum + t.costUsd, 0);
    return { todayUsd: since(DAY_PREFIX_CHARS), monthUsd: since(MONTH_PREFIX_CHARS) };
  }

  async overview(): Promise<TraceOverview> {
    const traces = await this.store.list();
    return { summary: summarize(traces), traces: traces.slice(0, MAX_LISTED) };
  }
}

function summarize(traces: LlmTrace[]): TraceSummary {
  const month = new Date().toISOString().slice(0, MONTH_PREFIX_CHARS);
  const sum = (list: LlmTrace[], pick: (t: LlmTrace) => number) => list.reduce((acc, t) => acc + pick(t), 0);
  const succeeded = traces.filter((t) => t.outcome === 'success').length;
  const ended = succeeded + traces.filter((t) => t.outcome === 'failed').length;
  return {
    calls: traces.length,
    costUsd: sum(traces, (t) => t.costUsd),
    monthCostUsd: sum(traces.filter((t) => t.at.startsWith(month)), (t) => t.costUsd),
    builds: ended,
    finalResultRate: ended ? succeeded / ended : 0,
    avgMs: traces.length ? sum(traces, (t) => t.ms) / traces.length : 0,
  };
}
