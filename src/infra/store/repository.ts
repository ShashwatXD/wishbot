import fs from 'node:fs/promises';
import path from 'node:path';
import { META_DIR, type BuildStats, type VersionKind } from '../../domain/types.ts';
import { writeFiles } from '../workspace.ts';
import { exists, writeAtomic } from './atomic.ts';
import { ObjectStore } from './object-store.ts';
import { cachedBlob, loadStatCache, saveStatCache, type StatCache } from './stat-cache.ts';

const IGNORED_DIRS = new Set([META_DIR, '.git', 'node_modules']);

export type Tree = Record<string, string>;

export interface VersionRecord {
  tree: string;
  parent: string | null;
  n: number;
  kind: VersionKind;
  summary: string;
  prompt: string;
  stats?: BuildStats;
  notes?: string[];
  createdAt: string;
}

export interface StoredVersion {
  id: string;
  record: VersionRecord;
}

export type VersionMeta = Pick<VersionRecord, 'kind' | 'summary' | 'prompt' | 'stats' | 'notes'>;

export class Repository {
  private readonly dir: string;
  private readonly meta: string;
  private readonly objects: ObjectStore;

  constructor(dir: string) {
    this.dir = dir;
    this.meta = path.join(dir, META_DIR);
    this.objects = new ObjectStore(path.join(this.meta, 'objects'));
  }

  static isRepo(dir: string): Promise<boolean> {
    return exists(path.join(dir, META_DIR, 'objects'));
  }

  static async init(dir: string): Promise<Repository> {
    await fs.mkdir(path.join(dir, META_DIR, 'objects'), { recursive: true });
    return new Repository(dir);
  }

  async head(): Promise<StoredVersion | null> {
    const id = (await fs.readFile(this.headFile, 'utf8').catch(() => '')).trim();
    return id ? this.version(id) : null;
  }

  async version(id: string): Promise<StoredVersion> {
    const record = JSON.parse((await this.objects.get(id, 'version')).toString()) as VersionRecord;
    return { id, record };
  }

  async log(): Promise<StoredVersion[]> {
    const versions: StoredVersion[] = [];
    for (let v = await this.head(); v; v = v.record.parent ? await this.version(v.record.parent) : null) versions.push(v);
    return versions;
  }

  async all(): Promise<StoredVersion[]> {
    const ids = new Set([...(await this.indexed()), ...(await this.log()).map((v) => v.id)]);
    const versions = await Promise.all([...ids].map((id) => this.version(id)));
    return versions.sort((a, b) => b.record.n - a.record.n);
  }

  async tree(treeId: string): Promise<Tree> {
    const entries = JSON.parse((await this.objects.get(treeId, 'tree')).toString()) as [string, string][];
    return Object.fromEntries(entries);
  }

  async listFiles(): Promise<string[]> {
    return (await walk(this.dir, '')).sort();
  }

  async snapshot(): Promise<string> {
    const cache = await loadStatCache(this.statCacheFile);
    const next: StatCache = new Map();
    const entries: [string, string][] = [];
    for (const rel of await this.listFiles()) {
      const full = path.join(this.dir, rel);
      const stat = await fs.stat(full);
      const blob = cachedBlob(cache, rel, stat.size, stat.mtimeMs) ?? (await this.objects.put('blob', await fs.readFile(full)));
      next.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, blob });
      entries.push([rel, blob]);
    }
    await saveStatCache(this.statCacheFile, next);
    return this.objects.put('tree', Buffer.from(JSON.stringify(entries)));
  }

  async isDirty(): Promise<boolean> {
    const tree = await this.snapshot();
    const head = await this.head();
    return head ? tree !== head.record.tree : (await this.listFiles()).length > 0;
  }

  async commit(meta: VersionMeta): Promise<StoredVersion | null> {
    const tree = await this.snapshot();
    const head = await this.head();
    if (head?.record.tree === tree) return null;
    const all = await this.all();
    const record: VersionRecord = {
      tree,
      parent: head?.id ?? null,
      n: (all[0]?.record.n ?? 0) + 1,
      ...meta,
      createdAt: new Date().toISOString(),
    };
    const id = await this.objects.put('version', Buffer.from(JSON.stringify(record)));
    await this.writeIndex([id, ...all.map((v) => v.id)]);
    await writeAtomic(this.headFile, id);
    return { id, record };
  }

  async readFile(versionId: string, rel: string): Promise<Buffer | null> {
    const { record } = await this.version(versionId);
    const blob = (await this.tree(record.tree))[rel];
    return blob ? this.objects.get(blob, 'blob') : null;
  }

  async checkout(versionId: string): Promise<void> {
    const target = await this.tree((await this.version(versionId)).record.tree);
    const current = await this.listFiles();
    for (const rel of current.filter((f) => !(f in target))) await fs.rm(path.join(this.dir, rel));
    const files = new Map<string, Buffer>();
    for (const [rel, blob] of Object.entries(target)) files.set(rel, await this.objects.get(blob, 'blob'));
    await writeFiles(this.dir, files);
  }

  async reset(versionId: string): Promise<void> {
    await this.writeIndex((await this.all()).map((v) => v.id));
    await this.checkout(versionId);
    await writeAtomic(this.headFile, versionId);
  }

  private async indexed(): Promise<string[]> {
    const text = await fs.readFile(this.indexFile, 'utf8').catch(() => '');
    return text.split('\n').filter((id) => id.trim());
  }

  private async writeIndex(newestFirst: string[]): Promise<void> {
    await writeAtomic(this.indexFile, [...newestFirst].reverse().join('\n') + '\n');
  }

  private get indexFile(): string {
    return path.join(this.meta, 'versions');
  }

  private get headFile(): string {
    return path.join(this.meta, 'HEAD');
  }

  private get statCacheFile(): string {
    return path.join(this.meta, 'stat-cache.json');
  }
}

async function walk(root: string, rel: string): Promise<string[]> {
  const entries = await fs.readdir(path.join(root, rel), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (e) => {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) return IGNORED_DIRS.has(e.name) ? [] : walk(root, child);
      return e.isFile() ? [child] : [];
    }),
  );
  return nested.flat();
}
