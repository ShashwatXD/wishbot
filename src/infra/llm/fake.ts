import type { LlmClient, LlmRequest, LlmResponse, LlmResult } from '../../domain/types.ts';

const MARKER = '<!--wishbot:end-->';

const page = (items: string) =>
  `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>Fake</title></head>\n<body><h1>Fake page</h1>\n<ul>${items}${MARKER}</ul>\n</body></html>\n`;

export class FakeClient implements LlmClient {
  readonly model = 'fake';

  async generate({ system, user, request, onProgress }: LlmRequest): Promise<LlmResponse> {
    onProgress?.(100);
    const item = `<li>${request.replace(/[<>&]/g, '')}</li>`;
    const fresh = user.includes('no files yet') || user.includes('could not be applied');
    const result: LlmResult = fresh
      ? { title: 'Fake page', summary: `create: ${request}`, files: [{ path: 'index.html', content: page(item) }] }
      : { summary: `add: ${request}`, edits: [{ path: 'index.html', find: MARKER, replace: item + MARKER }] };
    if (request.trim().endsWith('?')) return { result: { mode: 'answer', summary: `answer: ${request}` }, usage: { ms: 0, inputTokens: 0, outputTokens: 0, thoughtTokens: 0 } };
    if (system.includes('In `notes`')) result.notes = [`noted: ${request}`, '  ', 42 as unknown as string];
    return { result, usage: { ms: 5, inputTokens: 0, outputTokens: 0, thoughtTokens: 0 } };
  }
}
