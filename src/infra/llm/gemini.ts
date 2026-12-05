import type { LlmConfig } from '../../config.ts';
import { LlmError } from '../../domain/errors.ts';
import type { KeyCheck, KeySource, KeyVerifier, LlmClient, LlmRequest, LlmResponse, LlmUsage } from '../../domain/types.ts';
import { parseResult, RESPONSE_SCHEMA } from './schema.ts';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 120_000;
const MAX_ERROR_CHARS = 500;
const FINISH_OK = 'STOP';
const FINISH_TOO_LONG = 'MAX_TOKENS';

interface GeminiChunk {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  error?: { message?: string };
}

const VERIFY_TIMEOUT_MS = 10_000;
const REJECTED = new Set([400, 401, 403]);

export class GeminiKeyVerifier implements KeyVerifier {
  private readonly model: string;

  constructor(model: string) {
    this.model = model;
  }

  async verify(key: string): Promise<KeyCheck> {
    try {
      const res = await fetch(`${API_BASE}/${encodeURIComponent(this.model)}`, {
        headers: { 'x-goog-api-key': key },
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      return res.ok ? 'valid' : REJECTED.has(res.status) ? 'invalid' : 'unknown';
    } catch {
      return 'unknown';
    }
  }
}

export class GeminiClient implements LlmClient {
  private readonly config: LlmConfig;
  private readonly keys: KeySource;

  constructor(config: LlmConfig, keys: KeySource) {
    this.config = config;
    this.keys = keys;
  }

  get model(): string {
    return this.config.model;
  }

  async generate({ system, user, onProgress }: LlmRequest): Promise<LlmResponse> {
    if (!this.keys.apiKey()) throw new LlmError('No Gemini API key yet. Add one in Settings, or set GEMINI_API_KEY in .env.');
    const started = Date.now();
    const res = await this.post(system, user);

    const textParts: string[] = [];
    const finishReasons: string[] = [];
    const usage: LlmUsage = { ms: 0, inputTokens: 0, outputTokens: 0, thoughtTokens: 0 };

    for await (const chunk of readSse(res.body!)) {
      if (chunk.error) throw new LlmError(`Gemini: ${chunk.error.message ?? 'stream error'}`);
      const candidate = chunk.candidates?.[0];
      const texts = (candidate?.content?.parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text!);
      textParts.push(...texts);
      if (candidate?.finishReason) finishReasons.push(candidate.finishReason);
      if (chunk.usageMetadata) Object.assign(usage, toUsage(chunk.usageMetadata));
      onProgress?.(textParts.join('').length);
    }

    usage.ms = Date.now() - started;
    const finishReason = finishReasons.at(-1);
    if (finishReason === FINISH_TOO_LONG) throw new LlmError('The answer was too long and got cut off. Ask for something smaller.');
    if (finishReason && finishReason !== FINISH_OK) throw new LlmError(`Gemini stopped early (${finishReason}).`);
    return { result: parseResult(textParts.join('')), usage };
  }

  private async post(system: string, user: string): Promise<Response> {
    const url = `${API_BASE}/${encodeURIComponent(this.config.model)}:streamGenerateContent?alt=sse`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.keys.apiKey() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: this.generationConfig(),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((err: Error) => {
      throw new LlmError(`Could not reach Gemini: ${err.message}`);
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '');
      throw new LlmError(`Gemini ${res.status}: ${errorMessage(body)}`);
    }
    return res;
  }

  private generationConfig(): Record<string, unknown> {
    const { maxOutputTokens, thinkingBudget } = this.config;
    return {
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
      maxOutputTokens,
      ...(thinkingBudget === undefined ? {} : { thinkingConfig: { thinkingBudget } }),
    };
  }
}

function toUsage(meta: NonNullable<GeminiChunk['usageMetadata']>): Omit<LlmUsage, 'ms'> {
  return {
    inputTokens: meta.promptTokenCount ?? 0,
    outputTokens: meta.candidatesTokenCount ?? 0,
    thoughtTokens: meta.thoughtsTokenCount ?? 0,
  };
}

function errorMessage(body: string): string {
  try {
    return (JSON.parse(body) as GeminiChunk).error?.message ?? body.slice(0, MAX_ERROR_CHARS);
  } catch {
    return body.slice(0, MAX_ERROR_CHARS);
  }
}

function parseLine(line: string): GeminiChunk | null {
  return line.startsWith('data:') ? (JSON.parse(line.slice(5)) as GeminiChunk) : null;
}

async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<GeminiChunk> {
  const decoder = new TextDecoder();
  let pending = '';
  try {
    for await (const piece of body) {
      const lines = (pending + decoder.decode(piece, { stream: true })).split('\n');
      pending = lines.pop() ?? '';
      for (const chunk of lines.map((l) => parseLine(l.trim()))) if (chunk) yield chunk;
    }
    const last = parseLine(pending.trim());
    if (last) yield last;
  } catch (err) {
    if (err instanceof LlmError) throw err;
    throw new LlmError(`Gemini stream failed: ${(err as Error).message}`);
  }
}
