import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChatEntry } from '../domain/types.ts';
import { writeAtomic } from './store/atomic.ts';

const PROJECT_FILE = 'project.json';
const CHAT_FILE = 'chat.jsonl';

export interface ProjectMeta {
  name: string;
  created: string;
}

export async function readMeta(dir: string): Promise<ProjectMeta | null> {
  const text = await fs.readFile(path.join(dir, PROJECT_FILE), 'utf8').catch(() => null);
  if (!text) return null;
  try {
    const data = JSON.parse(text) as Partial<ProjectMeta>;
    return typeof data.name === 'string' && typeof data.created === 'string' ? { name: data.name, created: data.created } : null;
  } catch {
    return null;
  }
}

export async function writeMeta(dir: string, meta: ProjectMeta): Promise<void> {
  await writeAtomic(path.join(dir, PROJECT_FILE), JSON.stringify(meta, null, 2));
}

export async function readChat(dir: string): Promise<ChatEntry[]> {
  const text = await fs.readFile(path.join(dir, CHAT_FILE), 'utf8').catch(() => '');
  return text
    .split('\n')
    .filter((line) => line.trim())
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as ChatEntry];
      } catch {
        return [];
      }
    });
}

export async function appendChat(dir: string, entry: ChatEntry): Promise<void> {
  await fs.appendFile(path.join(dir, CHAT_FILE), JSON.stringify(entry) + '\n');
}

export async function lastActivity(dir: string, fallback: string): Promise<string> {
  const stat = await fs.stat(path.join(dir, CHAT_FILE)).catch(() => null);
  return stat ? stat.mtime.toISOString() : fallback;
}
