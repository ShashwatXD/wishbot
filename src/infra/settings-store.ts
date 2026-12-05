import fs from 'node:fs/promises';
import type { SettingsStore, StoredSettings } from '../domain/types.ts';
import { writeAtomic } from './store/atomic.ts';

const OWNER_ONLY = 0o600;

export class JsonSettingsStore implements SettingsStore {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async load(): Promise<StoredSettings> {
    const text = await fs.readFile(this.file, 'utf8').catch(() => '');
    if (!text) return {};
    const data = JSON.parse(text) as StoredSettings;
    return typeof data.geminiApiKey === 'string' ? { geminiApiKey: data.geminiApiKey } : {};
  }

  async save(settings: StoredSettings): Promise<void> {
    await writeAtomic(this.file, JSON.stringify(settings, null, 2), OWNER_ONLY);
  }
}
