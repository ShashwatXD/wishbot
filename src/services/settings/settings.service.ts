import { UserError } from '../../domain/errors.ts';
import type { KeySource, KeyVerifier, SettingsSnapshot, SettingsStore, StoredSettings } from '../../domain/types.ts';

const KEY_SHAPE = /^[\w-]{20,200}$/;
const HINT_CHARS = 4;
const KEY_URL = 'https://aistudio.google.com/apikey';

export interface SettingsOptions {
  envKey: string;
  model: string;
  fake: boolean;
}

export class SettingsService implements KeySource {
  private readonly store: SettingsStore;
  private readonly verifier: KeyVerifier;
  private readonly options: SettingsOptions;
  private saved: StoredSettings = {};

  constructor(store: SettingsStore, verifier: KeyVerifier, options: SettingsOptions) {
    this.store = store;
    this.verifier = verifier;
    this.options = options;
  }

  async load(): Promise<void> {
    this.saved = await this.store.load();
  }

  apiKey(): string {
    return this.saved.geminiApiKey || this.options.envKey;
  }

  snapshot(): SettingsSnapshot {
    const source = this.saved.geminiApiKey ? 'app' : this.options.envKey ? 'env' : null;
    return {
      model: this.options.model,
      fake: this.options.fake,
      keyUrl: KEY_URL,
      key: { source, hint: source ? this.apiKey().slice(-HINT_CHARS) : '', inEnv: !!this.options.envKey },
    };
  }

  async setKey(input: unknown): Promise<SettingsSnapshot & { verified: boolean }> {
    const key = typeof input === 'string' ? input.trim() : '';
    if (!KEY_SHAPE.test(key)) throw new UserError('That does not look like a Gemini API key.');
    const check = await this.verifier.verify(key);
    if (check === 'invalid') throw new UserError('Gemini rejected this key. Check it and try again.');
    await this.persist({ ...this.saved, geminiApiKey: key });
    return { ...this.snapshot(), verified: check === 'valid' };
  }

  async removeKey(): Promise<SettingsSnapshot> {
    if (!this.saved.geminiApiKey) throw new UserError('This key comes from .env. Remove it from that file.');
    await this.persist({});
    return this.snapshot();
  }

  private async persist(next: StoredSettings): Promise<void> {
    await this.store.save(next);
    this.saved = next;
  }
}
