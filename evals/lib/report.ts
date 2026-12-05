import fs from 'node:fs/promises';
import path from 'node:path';
import type { LlmTrace } from '../../src/domain/types.ts';
import type { Check, StepOutcome } from './checks.ts';

export interface CaseResult {
  id: string;
  skill: string;
  dir?: string;
  steps: StepOutcome[];
  checks: Check[];
}

const MARK = { pass: '✓', warn: '!', fail: '✗' } as const;
const DETAIL_CHARS = 160;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const failed = (r: CaseResult) => r.checks.some((c) => c.status === 'fail');

function printCase(r: CaseResult): void {
  const passed = r.checks.filter((c) => c.status === 'pass').length;
  console.log(`\n${failed(r) ? '✗' : '✓'} ${r.id} [${r.skill}]  ${r.steps.map((s) => seconds(s.ms)).join(' + ')}  ${passed}/${r.checks.length} checks`);
  for (const s of r.steps) console.log(`    › ${s.request}\n      ${s.ok ? s.summary : `ERROR ${s.error}`}`);
  for (const n of r.steps.at(-1)?.notes ?? []) console.log(`      note: ${n}`);
  for (const c of r.checks) {
    if (c.status !== 'pass') console.log(`    ${MARK[c.status]} ${c.name}${c.detail ? `: ${c.detail.slice(0, DETAIL_CHARS)}` : ''}`);
  }
}

export async function printReport(results: CaseResult[], traces: LlmTrace[], model: string, outDir: string): Promise<string> {
  results.forEach(printCase);
  const all = results.flatMap((r) => r.checks);
  const count = (s: Check['status']) => all.filter((c) => c.status === s).length;
  const cost = traces.reduce((sum, t) => sum + t.costUsd, 0);
  const times = traces.map((t) => t.ms).sort((a, b) => a - b);
  const problems = new Map<string, number>();
  for (const c of all) if (c.status !== 'pass') problems.set(c.name, (problems.get(c.name) ?? 0) + 1);

  console.log(`\n── ${results.filter((r) => !failed(r)).length}/${results.length} evals passed · checks: ${count('pass')} pass, ${count('warn')} warn, ${count('fail')} fail`);
  console.log(`   ${traces.length} LLM calls · $${cost.toFixed(4)} · median ${seconds(times[Math.floor(times.length / 2)] ?? 0)} · max ${seconds(times.at(-1) ?? 0)}`);
  if (problems.size) {
    const ranked = [...problems].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ×${n}`);
    console.log(`   Most common problems: ${ranked.join(', ')}`);
  }

  await fs.mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await fs.writeFile(file, JSON.stringify({ model, at: new Date().toISOString(), costUsd: cost, results, traces }, null, 2));
  return file;
}
