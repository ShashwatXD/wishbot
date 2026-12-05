import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_PORT = 4317;
const DEFAULT_MAX_OUTPUT_TOKENS = 24_000;
const HOST = '127.0.0.1';

export interface LlmConfig {
  fake: boolean;
  apiKey: string;
  model: string;
  maxOutputTokens: number;
  thinkingBudget?: number;
}

export interface Config {
  host: string;
  port: number;
  rootDir: string;
  publicDir: string;
  promptsDir: string;
  llm: LlmConfig;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const thinking = env.GEMINI_THINKING_BUDGET?.trim();
  return {
    host: HOST,
    port: Number(env.PORT) || DEFAULT_PORT,
    rootDir,
    publicDir: path.join(rootDir, 'public'),
    promptsDir: path.join(rootDir, 'prompts'),
    llm: {
      fake: env.WISHBOT_FAKE_LLM === '1',
      apiKey: env.GEMINI_API_KEY?.trim() ?? '',
      model: env.GEMINI_MODEL?.trim() || DEFAULT_MODEL,
      maxOutputTokens: Number(env.GEMINI_MAX_OUTPUT_TOKENS) || DEFAULT_MAX_OUTPUT_TOKENS,
      thinkingBudget: thinking ? Number(thinking) : undefined,
    },
  };
}
