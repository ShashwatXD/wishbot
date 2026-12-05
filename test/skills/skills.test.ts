import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../../src/config.ts';
import { UserError } from '../../src/domain/errors.ts';
import type { BuildEvent, TraceStore } from '../../src/domain/types.ts';
import { FakeClient } from '../../src/infra/llm/fake.ts';
import { BuildService } from '../../src/services/build/build.service.ts';
import { PromptService } from '../../src/services/build/prompt.service.ts';
import { ProjectService } from '../../src/services/project/project.service.ts';
import { TraceService } from '../../src/services/trace/trace.service.ts';

const config = loadConfig({});
const prompts = new PromptService(config.promptsDir);

test('skills are listed in order and added to the system prompt', async () => {
  const skills = await prompts.skills();
  assert.deepEqual(skills.map((s) => s.id), ['builder', 'sales', 'founder', 'engineer']);
  assert.ok(skills.every((s) => s.name && s.description));
  const system = await prompts.system('engineer');
  assert.match(system, /## Skill: Engineer \(decisions & risks\)/);
  assert.doesNotMatch(system, /^name:/m);
  await assert.rejects(prompts.system('../system'), UserError);
  await assert.rejects(prompts.system('nobody'), UserError);
});

test('a build records its skill and keeps only clean notes', async () => {
  const store: TraceStore = { append: async () => {}, list: async () => [] };
  const traces = new TraceService(store, { inputPerMillion: 0, outputPerMillion: 0 });
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-skills-'));
  const builds = new BuildService(new FakeClient(), new ProjectService(path.join(root, 'wishbot')), prompts, traces);
  const run = async (skill?: string) => {
    const events: BuildEvent[] = [];
    await builds.run({ kind: 'new', parent: root }, 'Tracker', (e) => events.push(e), skill);
    const done = events.at(-1);
    assert.ok(done?.type === 'done');
    return done.version;
  };

  const engineer = await run('engineer');
  assert.equal(engineer.stats?.skill, 'engineer');
  assert.deepEqual(engineer.notes, ['noted: Tracker']);

  const builder = await run();
  assert.equal(builder.stats?.skill, 'builder');
  assert.equal(builder.notes, undefined);
});
