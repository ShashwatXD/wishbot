import path from 'node:path';
import { ApplyError, UserError } from '../../domain/errors.ts';
import {
  WORKING_REV,
  type AppSummary,
  type BuildStats,
  type Changes,
  type FileContent,
  type AppState,
  type Version,
  type VersionKind,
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

export class AppService {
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

  isApp(dir: string): Promise<boolean> {
    return Repository.isRepo(dir);
  }

  async createAt(dir: string): Promise<string> {
    this.resolveDir(dir);
    await workspace.createDir(dir);
    await Repository.init(dir);
    return dir;
  }

  async discard(dir: string): Promise<void> {
    await workspace.removeDir(this.resolveDir(dir));
  }

  async open(dir: string): Promise<AppState> {
    if (!(await Repository.isRepo(dir))) throw new UserError(`${dir} is not a Wishbot app folder.`);
    return this.state(dir);
  }

  async state(dir: string): Promise<AppState> {
    const repo = new Repository(dir);
    return { dir, name: path.basename(dir), versions: (await repo.log()).map(toVersion), history: (await repo.all()).map(toVersion), files: await this.listFiles(dir) };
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

  async revert(dir: string, id: string): Promise<Version> {
    const target = await this.findVersion(dir, id);
    await this.commitManualEdits(dir);
    await new Repository(dir).reset(target.id);
    return target;
  }

  async filePath(dir: string, rel: string): Promise<string> {
    if (!(await Repository.isRepo(dir))) throw new UserError(`${dir} is not a Wishbot app folder.`);
    return path.join(dir, workspace.safeRelPath(rel));
  }

  async readFile(dir: string, rev: string, rel: string): Promise<Buffer | null> {
    if (!(await Repository.isRepo(dir))) throw new UserError('Not a Wishbot app folder.');
    const safe = workspace.safeRelPath(rel);
    if (rev === WORKING_REV) return workspace.readFile(dir, safe);
    return new Repository(dir).readFile((await this.findVersion(dir, rev)).id, safe);
  }

  private async findVersion(dir: string, id: string): Promise<Version> {
    if (!OBJECT_ID_RE.test(id)) throw new UserError('Bad version id.');
    const version = (await new Repository(dir).all()).map(toVersion).find((v) => v.id === id);
    if (!version) throw new UserError('That version does not exist.');
    return version;
  }

  async summary(dir: string): Promise<AppSummary> {
    const head = await new Repository(dir).head();
    return { name: path.basename(dir), dir, versions: head?.record.n ?? 0, updated: head?.record.createdAt ?? '' };
  }
}
