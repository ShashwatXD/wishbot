import path from 'node:path';
import { ApplyError, UserError } from '../../domain/errors.ts';
import { slugify } from '../../domain/naming.ts';
import {
  WORKING_REV,
  type AppSummary,
  type Changes,
  type FileContent,
  type ProjectState,
  type Version,
  type WorkspaceState,
} from '../../domain/types.ts';
import * as git from '../../infra/git.ts';
import * as workspace from '../../infra/workspace.ts';

const MAX_FILE_BYTES = 1_000_000;
const SHA_RE = /^[0-9a-f]{7,40}$/;
const PROMPT_PREFIX = '\n\nprompt: ';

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
    if (await git.isRepo(dir)) return { dir, isProject: true, apps: [] };
    const repos = await Promise.all((await workspace.listSubdirs(dir)).map(async (d) => ((await git.isRepo(d)) ? d : null)));
    const apps = await Promise.all(repos.filter((d): d is string => d !== null).map((d) => this.summary(d)));
    return { dir, isProject: false, apps: apps.sort((a, b) => b.updated.localeCompare(a.updated)) };
  }

  async create(parent: string, title: string): Promise<string> {
    const dir = await workspace.createUniqueDir(parent, slugify(title));
    this.resolveDir(dir);
    await git.init(dir);
    return dir;
  }

  async discard(dir: string): Promise<void> {
    await workspace.removeDir(this.resolveDir(dir));
  }

  async open(dir: string): Promise<ProjectState> {
    if (!(await git.isRepo(dir))) throw new UserError(`${dir} is not a Wishbot app folder.`);
    return this.state(dir);
  }

  async state(dir: string): Promise<ProjectState> {
    return { dir, name: path.basename(dir), versions: await this.versions(dir), files: await git.listFiles(dir) };
  }

  private async summary(dir: string): Promise<AppSummary> {
    const commits = await git.log(dir);
    return { name: path.basename(dir), dir, versions: commits.length, updated: commits[0]?.date ?? '' };
  }

  async versions(dir: string): Promise<Version[]> {
    const commits = await git.log(dir);
    return commits.map((c, i) => {
      const subject = c.message.split('\n')[0] ?? '';
      const promptAt = c.message.indexOf(PROMPT_PREFIX);
      return {
        n: commits.length - i,
        sha: c.sha,
        date: c.date,
        summary: /^v\d+:\s*(.*)$/.exec(subject)?.[1] ?? subject,
        prompt: promptAt >= 0 ? c.message.slice(promptAt + PROMPT_PREFIX.length).trim() : '',
      };
    });
  }

  async contextFiles(dir: string): Promise<FileContent[]> {
    return workspace.readTextFiles(dir, await git.listFiles(dir));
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

  async commit(dir: string, summary: string, prompt = ''): Promise<Version | null> {
    await git.stageAll(dir);
    if (!(await git.hasStagedChanges(dir))) return null;
    const n = (await this.versions(dir)).length + 1;
    const line = summary.replace(/\s+/g, ' ').trim().slice(0, 200) || 'update';
    await git.commit(dir, `v${n}: ${line}`, prompt ? `prompt: ${prompt}` : undefined);
    return (await this.versions(dir))[0] ?? null;
  }

  async commitManualEdits(dir: string): Promise<Version | null> {
    return (await git.isDirty(dir)) ? this.commit(dir, 'manual edit') : null;
  }

  async restore(dir: string, sha: string): Promise<Version | null> {
    if (!SHA_RE.test(sha)) throw new UserError('Bad version id.');
    const target = (await this.versions(dir)).find((v) => v.sha.startsWith(sha));
    if (!target) throw new UserError('That version does not exist.');
    await this.commitManualEdits(dir);
    await git.restoreAll(dir, target.sha);
    return this.commit(dir, `restore v${target.n}`);
  }

  async readFile(dir: string, rev: string, rel: string): Promise<Buffer | null> {
    const safe = workspace.safeRelPath(rel);
    if (rev === WORKING_REV) return workspace.readFile(dir, safe);
    if (!SHA_RE.test(rev)) throw new UserError('Bad version id.');
    return git.show(dir, rev, safe);
  }

  listFiles(dir: string): Promise<string[]> {
    return git.listFiles(dir);
  }
}
