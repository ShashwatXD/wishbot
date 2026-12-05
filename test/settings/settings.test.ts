import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { UserError } from '../../src/domain/errors.ts';
import type { KeyCheck } from '../../src/domain/types.ts';
import { JsonSettingsStore } from '../../src/infra/settings-store.ts';
import { SettingsService } from '../../src/services/settings/settings.service.ts';

const ENV_KEY = 'env-key-0000000000000000000000ENV1';
const APP_KEY = 'app-key-0000000000000000000000APP2';

async function setup(check: KeyCheck = 'valid', envKey = ENV_KEY) {
  const file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-settings-')), 'settings.json');
  const verifier = { verify: async () => check };
  const settings = new SettingsService(new JsonSettingsStore(file), verifier, { envKey, model: 'm', fake: false });
  await settings.load();
  return { file, settings, verifier };
}

test('an app key overrides .env, and removing it falls back to .env', async () => {
  const { file, settings, verifier } = await setup();
  assert.equal(settings.apiKey(), ENV_KEY);
  assert.deepEqual(settings.snapshot().key, { source: 'env', hint: 'ENV1', inEnv: true });
  await assert.rejects(settings.removeKey(), UserError);

  const saved = await settings.setKey(`  ${APP_KEY}  `);
  assert.equal(saved.verified, true);
  assert.equal(settings.apiKey(), APP_KEY);
  assert.deepEqual(saved.key, { source: 'app', hint: 'APP2', inEnv: true });
  assert.ok(!JSON.stringify(saved).includes(APP_KEY), 'the key itself is never returned');
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);

  const reloaded = new SettingsService(new JsonSettingsStore(file), verifier, { envKey: ENV_KEY, model: 'm', fake: false });
  await reloaded.load();
  assert.equal(reloaded.apiKey(), APP_KEY);

  await settings.removeKey();
  assert.equal(settings.apiKey(), ENV_KEY);
});

test('bad keys are refused; unverifiable keys are saved but flagged', async () => {
  const rejected = (await setup('invalid', '')).settings;
  await assert.rejects(rejected.setKey(APP_KEY), /rejected/);
  await assert.rejects(rejected.setKey('short'), /does not look like/);
  assert.equal(rejected.snapshot().key.source, null);

  const offline = (await setup('unknown', '')).settings;
  assert.equal((await offline.setKey(APP_KEY)).verified, false);
  assert.equal(offline.apiKey(), APP_KEY);
});
