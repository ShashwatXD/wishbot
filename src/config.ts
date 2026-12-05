import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Prices } from './domain/pricing.ts';
import type { Limits } from './domain/types.ts';

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_PORT = 4317;
const DEFAULT_MAX_OUTPUT_TOKENS = 24_000;
const OUTPUT_TOKENS_RANGE = [1_024, 65_536] as const;
const THINKING_RANGE = [0, 24_576] as const;
const DEFAULT_MAX_INPUT_TOKENS = 60_000;
const INPUT_TOKENS_RANGE = [4_000, 500_000] as const;
const DEFAULT_DAILY_BUDGET_USD = 5;
const DEFAULT_MONTHLY_BUDGET_USD = 50;

function bounded(raw: string | undefined, fallback: number, [min, max]: readonly [number, number]): number {
  const n = Number(raw);
  return raw?.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function budget(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw?.trim() && Number.isFinite(n) && n >= 0 ? n : fallback;
}
const HOST = '127.0.0.1';
const DEFAULT_INPUT_USD_PER_M = 0.3;
const DEFAULT_OUTPUT_USD_PER_M = 2.5;

export interface LlmConfig {
  fake: boolean;
  apiKey: string;
  model: string;
  maxOutputTokens: number;
  thinkingBudget?: number;
  prices: Prices;
}

export interface Config {
  host: string;
  port: number;
  rootDir: string;
  publicDir: string;
  promptsDir: string;
  tracesFile: string;
  settingsFile: string;
  llm: LlmConfig;
  limits: Limits;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const thinking = env.GEMINI_THINKING_BUDGET?.trim();
  const dataDir = env.WISHBOT_DATA_DIR?.trim() || path.join(rootDir, 'data');
  const maxOutputTokens = bounded(env.GEMINI_MAX_OUTPUT_TOKENS, DEFAULT_MAX_OUTPUT_TOKENS, OUTPUT_TOKENS_RANGE);
  return {
    host: HOST,
    port: Number(env.PORT) || DEFAULT_PORT,
    rootDir,
    publicDir: path.join(rootDir, 'public'),
    promptsDir: path.join(rootDir, 'prompts'),
    tracesFile: path.join(dataDir, 'traces.jsonl'),
    settingsFile: path.join(dataDir, 'settings.json'),
    llm: {
      fake: env.WISHBOT_FAKE_LLM === '1',
      apiKey: env.GEMINI_API_KEY?.trim() ?? '',
      model: env.GEMINI_MODEL?.trim() || DEFAULT_MODEL,
      maxOutputTokens,
      thinkingBudget: thinking ? bounded(thinking, 0, THINKING_RANGE) : undefined,
      prices: {
        inputPerMillion: Number(env.GEMINI_INPUT_USD_PER_M) || DEFAULT_INPUT_USD_PER_M,
        outputPerMillion: Number(env.GEMINI_OUTPUT_USD_PER_M) || DEFAULT_OUTPUT_USD_PER_M,
      },
    },
    limits: {
      maxInputTokens: bounded(env.WISHBOT_MAX_INPUT_TOKENS, DEFAULT_MAX_INPUT_TOKENS, INPUT_TOKENS_RANGE),
      maxOutputTokens,
      dailyBudgetUsd: budget(env.WISHBOT_DAILY_BUDGET_USD, DEFAULT_DAILY_BUDGET_USD),
      monthlyBudgetUsd: budget(env.WISHBOT_MONTHLY_BUDGET_USD, DEFAULT_MONTHLY_BUDGET_USD),
    },
  };
}
