import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ApplyError, UserError } from '../domain/errors.ts';
import { numbered } from '../domain/naming.ts';
import { META_DIR, type FileContent } from '../domain/types.ts';

const MAX_CONTEXT_FILE_BYTES = 100_000;
const MAX_CONTEXT_TOTAL_BYTES = 300_000;
const BINARY_SNIFF_BYTES = 8000;
const MAX_NAME_ATTEMPTS = 100;
const RESERVED_DIRS = new Set(['.git', META_DIR]);

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function expandHome(p: string): string {
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

export function resolveProjectDir(input: unknown, appRoot: string): string {
  if (typeof input !== 'string' || !input.trim()) throw new UserError('Pick a folder first.');
  const expanded = expandHome(input.trim());
  if (!path.isAbsolute(expanded)) throw new UserError('Use an absolute path, e.g. ~/apps/pricing-calc');
  const p = path.resolve(expanded);
  if (p === path.parse(p).root || p === os.homedir()) {
    throw new UserError('Pick a dedicated folder for this app, not your home or root folder.');
  }
  if (isInside(p, appRoot) || isInside(appRoot, p)) {
    throw new UserError('Pick a folder outside the Wishbot project itself.');
  }
  return p;
}

export async function resolveWorkspaceDir(input: unknown, appRoot: string): Promise<string> {
  if (typeof input !== 'string' || !input.trim()) throw new UserError('Choose a folder first.');
  const expanded = expandHome(input.trim());
  if (!path.isAbsolute(expanded)) throw new UserError('Use an absolute path.');
  const p = path.resolve(expanded);
  if (p === path.parse(p).root) throw new UserError('Pick a folder, not the root of the disk.');
  if (isInside(p, appRoot)) throw new UserError('Pick a folder outside the Wishbot project itself.');
  const stat = await fs.stat(p).catch(() => null);
  if (!stat?.isDirectory()) throw new UserError(`${p} is not a folder.`);
  return p;
}

export async function listSubdirs(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => path.join(dir, e.name));
}

export async function createUniqueDir(parent: string, slug: string): Promise<string> {
  for (let n = 1; n <= MAX_NAME_ATTEMPTS; n++) {
    const dir = path.join(parent, numbered(slug, n));
    const created = await fs.mkdir(dir).then(() => true, (err: NodeJS.ErrnoException) => {
      if (err.code === 'EEXIST') return false;
      throw err;
    });
    if (created) return dir;
  }
  throw new UserError(`Too many apps named "${slug}" in ${parent}.`);
}

export async function createDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: false }).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'EEXIST') throw new UserError(`${dir} already exists.`);
    throw err;
  });
}

export async function isDir(dir: string): Promise<boolean> {
  return (await fs.stat(dir).catch(() => null))?.isDirectory() ?? false;
}

export async function removeDir(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true });
}

export function safeRelPath(rel: unknown): string {
  if (typeof rel !== 'string' || !rel.trim()) throw new ApplyError('A file path was empty.');
  if (rel.includes('\0') || rel.includes('\\')) throw new ApplyError(`Bad file path: ${rel}`);
  if (path.posix.isAbsolute(rel)) throw new ApplyError(`File path must be relative: ${rel}`);
  const norm = path.posix.normalize(rel.trim());
  if (norm === '.' || norm === '..' || norm.startsWith('../')) {
    throw new ApplyError(`File path escapes the project folder: ${rel}`);
  }
  if (RESERVED_DIRS.has(norm.split('/')[0] ?? '')) throw new ApplyError(`Not allowed to write there: ${rel}`);
  return norm;
}

export async function readText(dir: string, rel: string): Promise<string | null> {
  try {
    const full = path.join(dir, rel);
    if (!(await fs.lstat(full)).isFile()) return null;
    return await fs.readFile(full, 'utf8');
  } catch {
    return null;
  }
}

export async function readFile(dir: string, rel: string): Promise<Buffer | null> {
  try {
    const real = await fs.realpath(path.join(dir, rel));
    if (!isInside(real, await fs.realpath(dir))) return null;
    if (!(await fs.stat(real)).isFile()) return null;
    return await fs.readFile(real);
  } catch {
    return null;
  }
}

async function readContextFile(full: string): Promise<Buffer | null> {
  try {
    const st = await fs.lstat(full);
    return st.isFile() && st.size <= MAX_CONTEXT_FILE_BYTES ? await fs.readFile(full) : null;
  } catch {
    return null;
  }
}

export async function readTextFiles(dir: string, rels: string[]): Promise<FileContent[]> {
  const result: FileContent[] = [];
  let total = 0;
  for (const rel of rels) {
    const buf = await readContextFile(path.join(dir, rel));
    if (!buf) continue;
    if (buf.subarray(0, BINARY_SNIFF_BYTES).includes(0)) continue;
    if (total + buf.length > MAX_CONTEXT_TOTAL_BYTES) break;
    total += buf.length;
    result.push({ path: rel, content: buf.toString('utf8') });
  }
  return result;
}

export async function writeFiles(dir: string, files: Map<string, string | Buffer>): Promise<void> {
  const root = await fs.realpath(dir);
  for (const [rel, content] of files) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    if (!isInside(await fs.realpath(path.dirname(full)), root)) {
      throw new ApplyError(`Refusing to write outside the project: ${rel}`);
    }
    const existing = await fs.lstat(full).catch(() => null);
    if (existing?.isSymbolicLink()) throw new ApplyError(`Refusing to write through a symlink: ${rel}`);
    await fs.writeFile(full, content);
  }
}
