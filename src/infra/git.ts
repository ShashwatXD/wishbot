import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const MAX_BUFFER = 50_000_000;
const AUTHOR = ['-c', 'user.name=Wishbot', '-c', 'user.email=wishbot@localhost', '-c', 'commit.gpgsign=false'];
const FIELD = '\x1f';
const RECORD = '\x1e';

export interface Commit {
  sha: string;
  date: string;
  message: string;
}

async function run(dir: string, args: string[]): Promise<string> {
  const { stdout } = await execFileP('git', ['-C', dir, '-c', 'core.quotepath=off', ...args], { maxBuffer: MAX_BUFFER });
  return stdout;
}

async function succeeds(dir: string, args: string[]): Promise<boolean> {
  try {
    await run(dir, args);
    return true;
  } catch {
    return false;
  }
}

export async function isRepo(dir: string): Promise<boolean> {
  try {
    await fs.access(path.join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

export async function init(dir: string): Promise<void> {
  await run(dir, ['init', '-q', '-b', 'main']);
}

export async function log(dir: string): Promise<Commit[]> {
  const out = await run(dir, ['log', `--format=%H${FIELD}%cI${FIELD}%B${RECORD}`]).catch(() => null);
  if (out === null) return [];
  return out
    .split(RECORD)
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [sha = '', date = '', message = ''] = r.split(FIELD);
      return { sha, date, message };
    });
}

export async function listFiles(dir: string): Promise<string[]> {
  const out = await run(dir, ['ls-files', '-co', '--exclude-standard', '-z']);
  return [...new Set(out.split('\0').filter(Boolean))].sort();
}

export async function isDirty(dir: string): Promise<boolean> {
  return (await run(dir, ['status', '--porcelain'])).trim().length > 0;
}

export async function stageAll(dir: string): Promise<void> {
  await run(dir, ['add', '-A']);
}

export async function hasStagedChanges(dir: string): Promise<boolean> {
  return !(await succeeds(dir, ['diff', '--cached', '--quiet']));
}

export async function commit(dir: string, subject: string, body?: string): Promise<void> {
  const args = [...AUTHOR, 'commit', '-q', '--no-verify', '-m', subject];
  if (body) args.push('-m', body);
  await run(dir, args);
}

export async function restoreAll(dir: string, sha: string): Promise<void> {
  await run(dir, ['restore', `--source=${sha}`, '--staged', '--worktree', '--', '.']);
}

export async function show(dir: string, sha: string, file: string): Promise<Buffer | null> {
  try {
    const { stdout } = await execFileP('git', ['-C', dir, 'show', `${sha}:${file}`], {
      maxBuffer: MAX_BUFFER,
      encoding: 'buffer',
    });
    return stdout;
  } catch {
    return null;
  }
}
