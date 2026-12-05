import { LlmError } from '../../domain/errors.ts';
import type { LlmResult } from '../../domain/types.ts';

export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    mode: { type: 'STRING', enum: ['build', 'answer'] },
    title: { type: 'STRING' },
    summary: { type: 'STRING' },
    notes: { type: 'ARRAY', items: { type: 'STRING' } },
    edits: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { path: { type: 'STRING' }, find: { type: 'STRING' }, replace: { type: 'STRING' } },
        required: ['path', 'find', 'replace'],
      },
    },
    files: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { path: { type: 'STRING' }, content: { type: 'STRING' } },
        required: ['path', 'content'],
      },
    },
  },
  required: ['mode', 'summary'],
  propertyOrdering: ['mode', 'title', 'summary', 'notes', 'edits', 'files'],
} as const;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmError('The model returned invalid JSON.');
  }
}

export function parseResult(text: string): LlmResult {
  const data = parseJson(text);
  if (!data || typeof data !== 'object' || typeof (data as LlmResult).summary !== 'string') {
    throw new LlmError('The model returned JSON without a summary.');
  }
  return data as LlmResult;
}
