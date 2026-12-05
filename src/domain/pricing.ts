import type { LlmUsage } from './types.ts';

const TOKENS_PER_MILLION = 1_000_000;

export interface Prices {
  inputPerMillion: number;
  outputPerMillion: number;
}

export function costUsd(usage: LlmUsage, prices: Prices): number {
  const billedOutput = usage.outputTokens + usage.thoughtTokens;
  return (usage.inputTokens * prices.inputPerMillion + billedOutput * prices.outputPerMillion) / TOKENS_PER_MILLION;
}
