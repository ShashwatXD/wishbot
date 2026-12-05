import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { BusyError } from '../src/domain/errors.ts';
import type { BuildEvent, BuildTarget, LlmTrace, TraceStore } from '../src/domain/types.ts';
import { FakeClient } from '../src/infra/llm/fake.ts';
import { BuildService } from '../src/services/build/build.service.ts';
import { BuildGuard } from '../src/services/guard/guard.ts';
import { JobLock } from '../src/services/build/job-lock.ts';
import { PromptService } from '../src/services/build/prompt.service.ts';
import { AppService } from '../src/services/app/app.service.ts';
import { TraceService } from '../src/services/trace/trace.service.ts';

const config = loadConfig({});
const projects = new AppService(config.rootDir);
const saved: LlmTrace[] = [];
const store: TraceStore = {
  append: async (t) => void saved.push(t),
  list: async () => [...saved].reverse(),
};
const traces = new TraceService(store, { inputPerMillion: 0.3, outputPerMillion: 2.5 });
const builds = new BuildService(new FakeClient(), projects, new PromptService(config.promptsDir), traces, new BuildGuard(traces, config.limits));

async function build(target: BuildTarget, prompt: string): Promise<BuildEvent[]> {
  const events: BuildEvent[] = [];
  await builds.run(target, prompt, (e) => events.push(e));
  return events;
}

test('generate, refine, and retry with full files when an edit fails', async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-build-'));

  const first = await build({ kind: 'new', dir: path.join(parent, 'app') }, 'a tracker');
  const created = first.at(-1);
  assert.ok(created?.type === 'done');
  const dir = created.dir;
  assert.equal(dir, path.join(parent, 'app'));
  assert.equal(created.title, 'Fake page');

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
  assert.deepEqual(retried.version.stats, { ...retried.version.stats, model: 'fake', contextFiles: 1, changed: ['index.html'], attempts: 2 });

  assert.deepEqual(saved.map((t) => t.outcome), ['success', 'success', 'retried', 'success']);
  assert.ok(saved.every((t) => t.app === path.basename(parent)));
  assert.ok(saved.every((t) => t.model === 'fake' && t.costUsd === 0));
  const { summary } = await traces.overview();
  assert.equal(summary.calls, 4);
  assert.equal(summary.builds, 3);
  assert.equal(summary.finalResultRate, 1);
});

test('cost counts input, output and thinking tokens at per-million prices', () => {
  const cost = traces.cost({ ms: 0, inputTokens: 1_000_000, outputTokens: 400_000, thoughtTokens: 600_000 });
  assert.equal(cost, 0.3 + 2.5);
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
