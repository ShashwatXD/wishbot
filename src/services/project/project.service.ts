import path from 'node:path';
import { ApplyError, UserError } from '../../domain/errors.ts';
import { slugify } from '../../domain/naming.ts';
import {
  WORKING_REV,
  type AppSummary,
  type BuildStats,
  type Changes,
  type FileContent,
  type ProjectState,
  type Version,
  type VersionKind,
  type WorkspaceState,
} from '../../domain/types.ts';
import { OBJECT_ID_RE } from '../../infra/store/object-store.ts';
import { Repository, type StoredVersion } from '../../infra/store/repository.ts';
import * as workspace from '../../infra/workspace.ts';

const MAX_FILE_BYTES = 1_000_000;
const MAX_SUMMARY_CHARS = 200;

const toVersion = ({ id, record }: StoredVersion): Version => ({
  n: record.n,
  id,
  kind: record.kind,
  date: record.createdAt,
  summary: record.summary,
  prompt: record.prompt,
  ...(record.stats && { stats: record.stats }),
  ...(record.notes?.length && { notes: record.notes }),
});

export class ProjectService {
  private readonly appRoot: string;

  constructor(appRoot: string) {
    this.appRoot = appRoot;
  }

  resolveDir(input: unknown): string {
    return workspace.resolveProjectDir(input, this.appRoot);
  }

  resolveWorkspace(input: unknown): Promise<string> {
    return workspace.resolveWorkspaceDir(input, this.appRoot);
  }

  async workspace(dir: string): Promise<WorkspaceState> {
    if (await Repository.isRepo(dir)) return { dir, isProject: true, apps: [] };
    const subdirs = await workspace.listSubdirs(dir);
    const repos = await Promise.all(subdirs.map(async (d) => ((await Repository.isRepo(d)) ? d : null)));
    const apps = await Promise.all(repos.filter((d): d is string => d !== null).map((d) => this.summary(d)));
    return { dir, isProject: false, apps: apps.sort((a, b) => b.updated.localeCompare(a.updated)) };
  }

  async create(parent: string, title: string): Promise<string> {
    const dir = await workspace.createUniqueDir(parent, slugify(title));
    this.resolveDir(dir);
    await Repository.init(dir);
    return dir;
  }

  async discard(dir: string): Promise<void> {
    await workspace.removeDir(this.resolveDir(dir));
  }

  async open(dir: string): Promise<ProjectState> {
    if (!(await Repository.isRepo(dir))) throw new UserError(`${dir} is not a Wishbot app folder.`);
    return this.state(dir);
  }

  async state(dir: string): Promise<ProjectState> {
    return { dir, name: path.basename(dir), versions: await this.versions(dir), files: await this.listFiles(dir) };
  }

  async versions(dir: string): Promise<Version[]> {
    return (await new Repository(dir).log()).map(toVersion);
  }

  listFiles(dir: string): Promise<string[]> {
    return new Repository(dir).listFiles();
  }

  async contextFiles(dir: string): Promise<FileContent[]> {
    return workspace.readTextFiles(dir, await this.listFiles(dir));
  }

  async apply(dir: string, changes: Changes): Promise<string[]> {
    const pending = new Map<string, string>();

    for (const file of changes.files ?? []) {
      const rel = workspace.safeRelPath(file.path);
      if (typeof file.content !== 'string') throw new ApplyError(`No content for ${rel}`);
      pending.set(rel, file.content);
    }

    for (const edit of changes.edits ?? []) {
      const rel = workspace.safeRelPath(edit.path);
      const base = pending.get(rel) ?? (await workspace.readText(dir, rel));
      if (base === null) throw new ApplyError(`Edit targets a file that does not exist: ${rel}`);
      if (!edit.find) throw new ApplyError(`Empty "find" in edit for ${rel}`);
      const at = base.indexOf(edit.find);
      const snippet = JSON.stringify(edit.find.slice(0, 80));
      if (at < 0) throw new ApplyError(`Edit text not found in ${rel}: ${snippet}`);
      if (base.indexOf(edit.find, at + 1) >= 0) throw new ApplyError(`Edit text appears more than once in ${rel}: ${snippet}`);
      pending.set(rel, base.slice(0, at) + edit.replace + base.slice(at + edit.find.length));
    }

    for (const [rel, content] of pending) {
      if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new ApplyError(`${rel} is too large.`);
      if (/(^|\/)index\.html$/.test(rel) && !/<html[\s>]/i.test(content)) {
        throw new ApplyError(`${rel} is not a complete HTML document.`);
      }
    }

    await workspace.writeFiles(dir, pending);
    return [...pending.keys()];
  }

  async commit(dir: string, summary: string, prompt = '', kind: VersionKind = 'build', stats?: BuildStats, notes: string[] = []): Promise<Version | null> {
    const line = summary.replace(/\s+/g, ' ').trim().slice(0, MAX_SUMMARY_CHARS) || 'update';
    const stored = await new Repository(dir).commit({ kind, summary: line, prompt, ...(stats && { stats }), ...(notes.length && { notes }) });
    return stored && toVersion(stored);
  }

  async commitManualEdits(dir: string): Promise<Version | null> {
    return (await new Repository(dir).isDirty()) ? this.commit(dir, 'manual edit', '', 'manual') : null;
  }

  async restore(dir: string, id: string): Promise<Version | null> {
    const target = await this.findVersion(dir, id);
    await this.commitManualEdits(dir);
    await new Repository(dir).checkout(target.id);
    return this.commit(dir, `restore v${target.n}`, '', 'restore');
  }

  async filePath(dir: string, rel: string): Promise<string> {
    if (!(await Repository.isRepo(dir))) throw new UserError(`${dir} is not a Wishbot app folder.`);
    return path.join(dir, workspace.safeRelPath(rel));
  }

  async readFile(dir: string, rev: string, rel: string): Promise<Buffer | null> {
    const safe = workspace.safeRelPath(rel);
    if (rev === WORKING_REV) return workspace.readFile(dir, safe);
    return new Repository(dir).readFile((await this.findVersion(dir, rev)).id, safe);
  }

  private async findVersion(dir: string, id: string): Promise<Version> {
    if (!OBJECT_ID_RE.test(id)) throw new UserError('Bad version id.');
    const version = (await this.versions(dir)).find((v) => v.id === id);
    if (!version) throw new UserError('That version does not exist.');
    return version;
  }

  private async summary(dir: string): Promise<AppSummary> {
    const head = await new Repository(dir).head();
    return { name: path.basename(dir), dir, versions: head?.record.n ?? 0, updated: head?.record.createdAt ?? '' };
  }
}
