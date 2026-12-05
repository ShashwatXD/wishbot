import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.ts';
import type { BuildEvent, BuildTarget, LlmTrace } from '../src/domain/types.ts';
import { GeminiKeyVerifier } from '../src/infra/llm/gemini.ts';
import { createLlmClient } from '../src/infra/llm/index.ts';
import { JsonSettingsStore } from '../src/infra/settings-store.ts';
import { BuildService } from '../src/services/build/build.service.ts';
import { BuildGuard } from '../src/services/guard/guard.ts';
import { PromptService } from '../src/services/build/prompt.service.ts';
import { AppService } from '../src/services/app/app.service.ts';
import { SettingsService } from '../src/services/settings/settings.service.ts';
import { TraceService } from '../src/services/trace/trace.service.ts';
import { CASES, type EvalCase } from './cases.ts';
import { Browser } from './lib/browser.ts';
import { staticChecks, type Built, type Check, type StepOutcome } from './lib/checks.ts';
import { printReport, type CaseResult } from './lib/report.ts';

const CONCURRENCY = 3;
const REPO_DIR = '.wishbot';

const config = loadConfig(process.env);
const settings = new SettingsService(new JsonSettingsStore(config.settingsFile), new GeminiKeyVerifier(config.llm.model), {
  envKey: config.llm.apiKey,
  model: config.llm.model,
  fake: config.llm.fake,
});
await settings.load();
if (!config.llm.fake && !settings.apiKey()) throw new Error('No Gemini API key: set GEMINI_API_KEY in .env or add one in Settings.');

const traces: LlmTrace[] = [];
const traceService = new TraceService({ append: async (t) => void traces.push(t), list: async () => traces }, config.llm.prices);
const llm = createLlmClient(config.llm, settings);
const builds = new BuildService(llm, new AppService(config.rootDir), new PromptService(config.promptsDir), traceService, new BuildGuard(traceService, config.limits));
const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-evals-'));

async function readApp(dir: string, rel = ''): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await fs.readdir(path.join(dir, rel), { withFileTypes: true })) {
    if (entry.name === REPO_DIR) continue;
    const child = path.join(rel, entry.name);
    if (entry.isDirectory()) Object.assign(out, await readApp(dir, child));
    else out[child] = await fs.readFile(path.join(dir, child), 'utf8');
  }
  return out;
}

async function step(target: BuildTarget, request: string, skill?: string): Promise<{ outcome: StepOutcome; dir?: string }> {
  const started = Date.now();
  const events: BuildEvent[] = [];
  try {
    await builds.run(target, request, (e) => events.push(e), { skill });
    const answer = events.find((e) => e.type === 'answer');
    if (answer?.type === 'answer') {
      const ms = Date.now() - started;
      return { outcome: { request, ok: true, answered: true, ms, attempts: 1, costUsd: answer.costUsd, changed: [], summary: answer.message, notes: [] } };
    }
    const done = events.find((e) => e.type === 'done');
    if (done?.type !== 'done') throw new Error('no result');
    const { version } = done;
    return {
      dir: done.dir,
      outcome: {
        request,
        ok: true,
        ms: Date.now() - started,
        attempts: done.attempts,
        costUsd: done.costUsd,
        version: version.n,
        changed: done.changed,
        summary: version.summary,
        notes: version.notes ?? [],
      },
    };
  } catch (err) {
    const outcome = { request, ok: false, error: (err as Error).message, ms: Date.now() - started, attempts: 0, costUsd: 0, changed: [], notes: [] };
    return { outcome };
  }
}

async function runCase(c: EvalCase, browser: Browser | null): Promise<CaseResult> {
  const parent = path.join(workspace, c.id);
  await fs.mkdir(parent);
  const steps: StepOutcome[] = [];
  let dir: string | undefined;
  for (const request of c.steps) {
    const target: BuildTarget = dir ? { kind: 'existing', dir } : { kind: 'new', dir: path.join(parent, 'app') };
    const result = await step(target, request, c.skill);
    steps.push(result.outcome);
    dir ??= result.dir;
    if (!dir && !result.outcome.answered) break;
  }
  const built: Built = { steps, files: dir ? await readApp(dir) : {} };
  const checks: Check[] = staticChecks(built, c.expect);
  const web = c.expect.web !== false && !c.expect.noChange && 'index.html' in built.files;
  if (web && dir && browser) {
    const runtime = await browser.run(dir).catch((err: Error): Check[] => [{ name: 'browser', status: 'fail', detail: err.message }]);
    checks.push(...runtime);
  }
  return { id: c.id, skill: c.skill ?? 'builder', dir, steps, checks };
}

const only = process.argv.slice(2);
const selected = only.length ? CASES.filter((c) => only.includes(c.id)) : CASES;
const browser = Browser.available() ? new Browser() : null;
if (browser) await browser.start();
else console.warn('Chrome not found (set CHROME_PATH): skipping runtime checks.');

console.log(`Running ${selected.length} evals with ${llm.model} in ${workspace}\n`);
const results: CaseResult[] = [];
const queue = [...selected];
try {
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        results.push(await runCase(c, browser));
        console.log(`  finished ${c.id}`);
      }
    }),
  );
} finally {
  browser?.stop();
}

const order = (r: CaseResult) => selected.findIndex((c) => c.id === r.id);
results.sort((a, b) => order(a) - order(b));
const reportFile = await printReport(results, traces, llm.model, path.join(path.dirname(config.settingsFile), 'evals'));
console.log(`\nApps: ${workspace}\nReport: ${reportFile}`);
process.exitCode = results.some((r) => r.checks.some((c) => c.status === 'fail')) ? 1 : 0;
