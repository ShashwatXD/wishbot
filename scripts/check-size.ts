import fs from 'node:fs/promises';
import path from 'node:path';

const MAX_LINES = 300;
const ROOTS = ['src', 'web', 'test', 'scripts', 'public', 'prompts', 'evals'];
const CHECKED = new Set(['.ts', '.css', '.html', '.md']);

interface Count {
  path: string;
  lines: number;
}

async function countLines(file: string): Promise<number> {
  return (await fs.readFile(file, 'utf8')).split('\n').length;
}

async function walk(dir: string, files: Count[], folders: Count[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const own = await Promise.all(
    entries
      .filter((e) => e.isFile() && CHECKED.has(path.extname(e.name)))
      .map(async (e) => ({ path: path.join(dir, e.name), lines: await countLines(path.join(dir, e.name)) })),
  );
  files.push(...own);
  folders.push({ path: dir, lines: own.reduce((sum, f) => sum + f.lines, 0) });
  for (const sub of entries.filter((e) => e.isDirectory())) await walk(path.join(dir, sub.name), files, folders);
}

const files: Count[] = [];
const folders: Count[] = [];
for (const root of ROOTS) await walk(root, files, folders).catch(() => undefined);

const over = [
  ...files.filter((f) => f.lines > MAX_LINES).map((f) => `file   ${f.path}: ${f.lines} lines`),
  ...folders.filter((f) => f.lines > MAX_LINES).map((f) => `folder ${f.path}: ${f.lines} lines`),
];

if (over.length) {
  console.error(`Over ${MAX_LINES} lines (split it):\n  ${over.join('\n  ')}`);
  process.exit(1);
}
const biggest = [...folders].sort((a, b) => b.lines - a.lines)[0];
console.log(`OK: every file and folder ≤ ${MAX_LINES} lines (largest folder: ${biggest?.path} ${biggest?.lines})`);
