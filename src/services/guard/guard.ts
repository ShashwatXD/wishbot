import { LlmError, UserError } from '../../domain/errors.ts';
import type { Limits, LlmResult } from '../../domain/types.ts';
import type { TraceService } from '../trace/trace.service.ts';

const CHARS_PER_TOKEN = 3.5;
const MAX_FILES = 20;
const MAX_EDITS = 60;
const MAX_FILE_CHARS = 200_000;
const MAX_TOTAL_CHARS = 400_000;

const usd = (n: number) => `$${n.toFixed(2)}`;

export const estimateTokens = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

export class BuildGuard {
  private readonly traces: TraceService;
  private readonly limits: Limits;

  constructor(traces: TraceService, limits: Limits) {
    this.traces = traces;
    this.limits = limits;
  }

  async beforeCall(system: string, user: string): Promise<void> {
    const { maxInputTokens, maxOutputTokens, dailyBudgetUsd, monthlyBudgetUsd } = this.limits;
    const inputTokens = estimateTokens(system) + estimateTokens(user);
    if (inputTokens > maxInputTokens) {
      throw new UserError(
        `This app is too large to send in one request (about ${inputTokens.toLocaleString()} tokens; the limit is ${maxInputTokens.toLocaleString()}). Split it or remove large files.`,
      );
    }
    const worstCase = this.traces.cost({ ms: 0, inputTokens, outputTokens: maxOutputTokens, thoughtTokens: 0 });
    const { todayUsd, monthUsd } = await this.traces.spend();
    if (todayUsd + worstCase > dailyBudgetUsd) {
      throw new UserError(`Today's AI budget is used up (${usd(todayUsd)} of ${usd(dailyBudgetUsd)}). Try again tomorrow, or raise WISHBOT_DAILY_BUDGET_USD.`);
    }
    if (monthUsd + worstCase > monthlyBudgetUsd) {
      throw new UserError(`This month's AI budget is used up (${usd(monthUsd)} of ${usd(monthlyBudgetUsd)}). Raise WISHBOT_MONTHLY_BUDGET_USD to continue.`);
    }
  }

  checkOutput(result: LlmResult): void {
    const files = result.files ?? [];
    const edits = result.edits ?? [];
    if (files.length > MAX_FILES) throw new LlmError(`The model tried to write ${files.length} files; the limit is ${MAX_FILES}.`);
    if (edits.length > MAX_EDITS) throw new LlmError(`The model sent ${edits.length} edits; the limit is ${MAX_EDITS}.`);
    const sizes = [...files.map((f) => f.content?.length ?? 0), ...edits.map((e) => (e.replace?.length ?? 0) + (e.find?.length ?? 0))];
    const largest = Math.max(0, ...sizes);
    if (largest > MAX_FILE_CHARS) throw new LlmError(`The model returned a file of ${largest.toLocaleString()} characters; the limit is ${MAX_FILE_CHARS.toLocaleString()}.`);
    const total = sizes.reduce((a, b) => a + b, 0);
    if (total > MAX_TOTAL_CHARS) throw new LlmError(`The model returned ${total.toLocaleString()} characters in total; the limit is ${MAX_TOTAL_CHARS.toLocaleString()}.`);
  }
}
