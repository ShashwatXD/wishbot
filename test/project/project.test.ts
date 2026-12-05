import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../../src/config.ts';
import { UserError } from '../../src/domain/errors.ts';
import type { BuildEvent, LlmRequest, TraceStore } from '../../src/domain/types.ts';
import { FakeClient } from '../../src/infra/llm/fake.ts';
import { AppService } from '../../src/services/app/app.service.ts';
import { BuildService } from '../../src/services/build/build.service.ts';
import { PromptService } from '../../src/services/build/prompt.service.ts';
import { BuildGuard } from '../../src/services/guard/guard.ts';
import { ProjectService } from '../../src/services/project/project.service.ts';
import { TraceService } from '../../src/services/trace/trace.service.ts';

const config = loadConfig({});
const store: TraceStore = { append: async () => {}, list: async () => [] };
const traces = new TraceService(store, { inputPerMillion: 0, outputPerMillion: 0 });
const seen: string[] = [];
const fake = new FakeClient();
const llm = { model: fake.model, generate: (r: LlmRequest) => (seen.push(r.user), fake.generate(r)) };
const apps = new AppService(config.rootDir);
const builds = new BuildService(llm, apps, new PromptService(config.promptsDir), traces, new BuildGuard(traces, config.limits));
const projects = new ProjectService(apps, builds, config.rootDir);

async function start(ws: string, prompt: string): Promise<string> {
  const events: BuildEvent[] = [];
  await projects.start({ workspace: ws }, prompt, (e) => events.push(e), 'builder');
  const created = events.find((e) => e.type === 'project');
  assert.ok(created?.type === 'project');
  return created.dir;
}

const send = (dir: string, prompt: string) => projects.start({ project: dir }, prompt, () => {}, 'builder');

test('a project is one chat: a question stays chat-only, a build adds project/app', async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-ws-'));
  await fs.mkdir(path.join(ws, 'random-folder'));

  const asked = await start(ws, 'What colour is an apple?');
  assert.equal(path.basename(asked), 'what-colour-is-an-apple');
  const chatOnly = await projects.project(asked);
  assert.equal(chatOnly.name, 'What colour is an apple?');
  assert.equal(chatOnly.app, null);
  assert.deepEqual(chatOnly.chat.map((e) => e.kind), ['answer']);
  assert.ok(!(await fs.readdir(asked)).includes('app'));

  const tracker = await start(ws, 'Where would owners go?');
  await send(tracker, 'Go-live tracker');
  await send(tracker, 'add owner');
  const built = await projects.project(tracker);
  assert.equal(built.name, 'Fake page');
  assert.equal(built.app?.dir, path.join(tracker, 'app'));
  assert.equal(built.app?.versions.length, 2);
  assert.deepEqual(built.chat.map((e) => e.kind), ['answer', 'build', 'build']);
  assert.equal(built.chat[2]?.versionId, built.app?.versions[0]?.id);
  assert.match(seen.at(-1) ?? '', /Earlier in this conversation[\s\S]*Where would owners go\?[\s\S]*answered/);

  const reverted = await projects.revert(tracker, built.app!.versions[1]!.id);
  assert.equal(reverted.app?.versions.length, 1);
  assert.equal(reverted.app?.history.length, 2);
  assert.deepEqual(reverted.chat.map((e) => e.kind), ['answer', 'build']);
  const forward = await projects.revert(tracker, built.app!.versions[0]!.id);
  assert.equal(forward.chat.length, built.chat.length);
  await projects.revert(tracker, built.app!.versions[1]!.id);
  await send(tracker, 'Why is it blue?');
  assert.deepEqual((await projects.project(tracker)).chat.map((e) => e.kind), ['answer', 'build', 'answer']);

  const listed = (await projects.workspace(ws)).projects;
  assert.deepEqual(listed.map((p) => p.name).sort(), ['Fake page', 'What colour is an apple?']);
  assert.equal(listed.find((p) => p.name === 'Fake page')?.app?.versions, 1);
});

test('failures are kept in the chat, and paths must be real projects', async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-ws-'));
  const events: BuildEvent[] = [];
  await assert.rejects(projects.start({ workspace: ws }, 'tracker', (e) => events.push(e), 'nobody'), UserError);
  const created = events.find((e) => e.type === 'project');
  assert.ok(created?.type === 'project');
  assert.deepEqual((await projects.project(created.dir)).chat.map((e) => e.kind), ['error']);

  await assert.rejects(projects.resolveProject(ws), /not a Wishbot project/);
  await assert.rejects(projects.create(ws, '   '), UserError);
});
