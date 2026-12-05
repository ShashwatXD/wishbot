import fs from 'node:fs/promises';
import path from 'node:path';
import type { LlmTrace, TraceStore } from '../domain/types.ts';

export class JsonlTraceStore implements TraceStore {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async append(trace: LlmTrace): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.appendFile(this.file, `${JSON.stringify(trace)}\n`);
  }

  async list(): Promise<LlmTrace[]> {
    const text = await fs.readFile(this.file, 'utf8').catch(() => '');
    return text.split('\n').filter(Boolean).flatMap(parseLine).reverse();
  }
}

function parseLine(line: string): LlmTrace[] {
  try {
    return [JSON.parse(line) as LlmTrace];
  } catch {
    return [];
  }
}
