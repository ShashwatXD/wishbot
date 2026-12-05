import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../../src/config.ts';
import { LlmError, UserError } from '../../src/domain/errors.ts';
import type { Limits, LlmTrace } from '../../src/domain/types.ts';
import { FakeClient } from '../../src/infra/llm/fake.ts';
import { BuildService } from '../../src/services/build/build.service.ts';
import { BuildGuard } from '../../src/services/guard/guard.ts';
import { PromptService } from '../../src/services/build/prompt.service.ts';
import { AppService } from '../../src/services/app/app.service.ts';
import { TraceService } from '../../src/services/trace/trace.service.ts';

const LIMITS: Limits = { maxInputTokens: 10_000, maxOutputTokens: 1_000, dailyBudgetUsd: 1, monthlyBudgetUsd: 10 };
const PRICES = { inputPerMillion: 0.3, outputPerMillion: 2.5 };

function spent(costs: { at: string; costUsd: number }[]) {
  const traces = costs.map((c) => ({ ...c, outcome: 'success' }) as LlmTrace);
  return new TraceService({ append: async () => {}, list: async () => traces }, PRICES);
}

test('refuses a request whose context is over the input cap', async () => {
  const guard = new BuildGuard(spent([]), LIMITS);
  await guard.beforeCall('system', 'x'.repeat(1_000));
  await assert.rejects(guard.beforeCall('system', 'x'.repeat(40_000)), (err: Error) => err instanceof UserError && /too large/.test(err.message));
});

test('stops at the daily and monthly budgets, counting the worst-case next call', async () => {
  const now = new Date().toISOString();
  const earlier = `${now.slice(0, 8)}${now.slice(8, 10) === '01' ? '02' : '01'}T00:00:00.000Z`;
  await new BuildGuard(spent([{ at: now, costUsd: 0.5 }]), LIMITS).beforeCall('s', 'u');
  await assert.rejects(new BuildGuard(spent([{ at: now, costUsd: 0.999 }]), LIMITS).beforeCall('s', 'u'), /Today's AI budget/);
  const month = new BuildGuard(spent([{ at: earlier, costUsd: 9.999 }]), LIMITS);
  await assert.rejects(month.beforeCall('s', 'u'), /month's AI budget/);
});

test('rejects oversized model output without retrying', () => {
  const guard = new BuildGuard(spent([]), LIMITS);
  guard.checkOutput({ summary: 's', files: [{ path: 'index.html', content: 'ok' }] });
  const many = Array.from({ length: 21 }, (_, i) => ({ path: `f${i}.txt`, content: '' }));
  assert.throws(() => guard.checkOutput({ summary: 's', files: many }), LlmError);
  assert.throws(() => guard.checkOutput({ summary: 's', files: [{ path: 'a', content: 'x'.repeat(200_001) }] }), LlmError);
});

test('a refused build never calls the model', async () => {
  const config = loadConfig({});
  const client = new FakeClient();
  let calls = 0;
  const counting = { model: client.model, generate: (r: Parameters<FakeClient['generate']>[0]) => (calls++, client.generate(r)) };
  const traces = spent([{ at: new Date().toISOString(), costUsd: 1 }]);
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-guard-'));
  const builds = new BuildService(counting, new AppService(config.rootDir), new PromptService(config.promptsDir), traces, new BuildGuard(traces, LIMITS));
  await assert.rejects(builds.run({ kind: 'new', dir: path.join(parent, 'app') }, 'tracker', () => {}), UserError);
  assert.equal(calls, 0);
  assert.deepEqual(await fs.readdir(parent), []);
});

test('env limits are bounded', () => {
  const config = loadConfig({ GEMINI_MAX_OUTPUT_TOKENS: '9999999', WISHBOT_MAX_INPUT_TOKENS: '5', WISHBOT_DAILY_BUDGET_USD: 'abc' });
  assert.equal(config.llm.maxOutputTokens, 65_536);
  assert.equal(config.limits.maxInputTokens, 4_000);
  assert.equal(config.limits.dailyBudgetUsd, 5);
});
