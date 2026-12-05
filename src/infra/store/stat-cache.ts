import fs from 'node:fs/promises';
import { writeAtomic } from './atomic.ts';

export interface StatEntry {
  size: number;
  mtimeMs: number;
  blob: string;
}

export type StatCache = Map<string, StatEntry>;

export async function loadStatCache(file: string): Promise<StatCache> {
  const text = await fs.readFile(file, 'utf8').catch(() => '{}');
  try {
    return new Map(Object.entries(JSON.parse(text) as Record<string, StatEntry>));
  } catch {
    return new Map();
  }
}

export async function saveStatCache(file: string, cache: StatCache): Promise<void> {
  await writeAtomic(file, JSON.stringify(Object.fromEntries(cache)));
}

export function cachedBlob(cache: StatCache, rel: string, size: number, mtimeMs: number): string | null {
  const entry = cache.get(rel);
  return entry && entry.size === size && entry.mtimeMs === mtimeMs ? entry.blob : null;
}
