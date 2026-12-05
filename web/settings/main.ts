import { getSettings, getTraces, removeKey, saveKey, type SettingsSnapshot } from '../api/client.js';
import { renderTraces } from './traces.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('key-form');
const input = $<HTMLInputElement>('key');
const save = $<HTMLButtonElement>('save');
const remove = $<HTMLButtonElement>('remove');
const source = $<HTMLSpanElement>('key-source');
const message = $<HTMLParagraphElement>('key-message');
const getKey = $<HTMLAnchorElement>('get-key');

const SOURCE_LABEL = { app: 'Added here', env: 'From .env', none: 'Not added' } as const;

let saving = false;

function setMessage(text: string, failed = false): void {
  message.textContent = text;
  message.classList.toggle('error', failed);
}

function updateSave(): void {
  save.disabled = saving || input.value.trim() === '';
}

function show(data: SettingsSnapshot): void {
  const { key } = data;
  const label = key.source === 'app' && key.inEnv ? 'Added here · overrides .env' : SOURCE_LABEL[key.source ?? 'none'];
  source.textContent = label;
  source.className = `chip ${key.source ? 'ok' : 'warn'}`;
  input.value = '';
  input.placeholder = key.source ? `Saved key ending in ${key.hint}` : 'Paste your Gemini API key';
  remove.hidden = key.source !== 'app';
  remove.textContent = key.inEnv ? 'Remove (use .env key)' : 'Remove key';
  getKey.href = data.keyUrl;
  $('model').textContent = data.fake ? `${data.model} (fake LLM: keys are not used)` : data.model;
  updateSave();
}

async function busy(label: string, work: () => Promise<void>): Promise<void> {
  saving = true;
  const text = save.textContent;
  save.textContent = label;
  updateSave();
  remove.disabled = true;
  try {
    await work();
  } catch (err) {
    setMessage((err as Error).message, true);
  } finally {
    saving = false;
    save.textContent = text;
    remove.disabled = false;
    updateSave();
  }
}

input.addEventListener('input', () => {
  setMessage('');
  updateSave();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const key = input.value.trim();
  if (!key) return;
  void busy('Checking key…', async () => {
    const result = await saveKey(key);
    show(result);
    setMessage(result.verified ? 'Saved. Builds use this key now.' : 'Saved, but Gemini could not be reached to check it.');
  });
});

remove.addEventListener('click', () =>
  void busy('Removing…', async () => {
    const data = await removeKey();
    show(data);
    setMessage(data.key.source === 'env' ? 'Removed. Using the key from .env.' : 'Removed.');
  }),
);

void getSettings()
  .then(show)
  .catch((err: Error) => setMessage(err.message, true));
void getTraces()
  .then(renderTraces)
  .catch((err: Error) => setMessage(err.message, true));
