import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { BusyError } from '../src/domain/errors.ts';
import type { BuildEvent, BuildTarget } from '../src/domain/types.ts';
import { FakeClient } from '../src/infra/llm/fake.ts';
import { BuildService } from '../src/services/build/build.service.ts';
import { JobLock } from '../src/services/build/job-lock.ts';
import { PromptService } from '../src/services/build/prompt.service.ts';
import { ProjectService } from '../src/services/project/project.service.ts';

const config = loadConfig({});
const projects = new ProjectService(config.rootDir);
const builds = new BuildService(new FakeClient(), projects, new PromptService(config.promptsDir));

async function build(target: BuildTarget, prompt: string): Promise<BuildEvent[]> {
  const events: BuildEvent[] = [];
  await builds.run(target, prompt, (e) => events.push(e));
  return events;
}

test('generate, refine, and retry with full files when an edit fails', async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-build-'));

  const first = await build({ kind: 'new', parent }, 'a tracker');
  const created = first.at(-1);
  assert.ok(created?.type === 'done');
  const dir = created.dir;
  assert.equal(path.dirname(dir), parent);
  assert.equal(path.basename(dir), 'fake-page');

  const existing: BuildTarget = { kind: 'existing', dir };
  const second = await build(existing, 'add owner');
  const done = second.at(-1);
  assert.ok(done?.type === 'done' && done.attempts === 1 && done.version.n === 2);

  const file = path.join(dir, 'index.html');
  await fs.writeFile(file, (await fs.readFile(file, 'utf8')).replace('<!--wishbot:end-->', ''));
  const third = await build(existing, 'add status');
  const retried = third.at(-1);
  assert.ok(third.some((e) => e.type === 'status' && e.message.includes('manual edits')));
  assert.ok(retried?.type === 'done' && retried.attempts === 2 && retried.version.n === 4);
});

test('job lock allows one job at a time', async () => {
  const lock = new JobLock();
  let release!: () => void;
  const running = lock.run(() => new Promise<void>((r) => (release = r)));
  await assert.rejects(lock.run(async () => {}), BusyError);
  release();
  await running;
  await lock.run(async () => {});
});
