import type { LlmConfig } from '../../config.ts';
import type { LlmClient } from '../../domain/types.ts';
import { FakeClient } from './fake.ts';
import { GeminiClient } from './gemini.ts';

export function createLlmClient(config: LlmConfig): LlmClient {
  return config.fake ? new FakeClient() : new GeminiClient(config);
}
