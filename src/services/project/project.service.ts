import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { UserError } from '../../domain/errors.ts';
import { slugify } from '../../domain/naming.ts';
import {
  APP_DIR,
  DEFAULT_SKILL,
  type BuildEvent,
  type BuildTarget,
  type AppState,
  type ChatEntry,
  type ChatTarget,
  type ProjectState,
  type ProjectSummary,
  type WorkspaceState,
} from '../../domain/types.ts';
import { appendChat, lastActivity, readChat, readMeta, writeMeta, type ProjectMeta } from '../../infra/project-store.ts';
import * as workspace from '../../infra/workspace.ts';
import type { AppService } from '../app/app.service.ts';
import type { BuildService } from '../build/build.service.ts';

const MAX_NAME_CHARS = 60;
const MAX_SLUG_CHARS = 40;
const HISTORY_TURNS = 8;
const HISTORY_TEXT_CHARS = 400;
const LABEL: Record<ChatEntry['kind'], string> = { build: 'changed the app', answer: 'answered', error: 'failed' };

const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

function onBranch(chat: ChatEntry[], app: AppState | null): ChatEntry[] {
  if (!app) return chat;
  const branch = new Set(app.versions.map((v) => v.id));
  const headDate = app.versions[0]?.date ?? '';
  return chat.filter((e) => {
    if (e.versionId) return branch.has(e.versionId);
    if (e.base !== undefined) return e.base === '' || branch.has(e.base);
    return e.at <= headDate;
  });
}

function history(chat: ChatEntry[]): string[] {
  return chat.slice(-HISTORY_TURNS).map((e) => `User: ${short(e.prompt, HISTORY_TEXT_CHARS)}\nYou (${LABEL[e.kind]}): ${short(e.text, HISTORY_TEXT_CHARS)}`);
}

export class ProjectService {
  private readonly apps: AppService;
  private readonly builds: BuildService;
  private readonly appRoot: string;

  constructor(apps: AppService, builds: BuildService, appRoot: string) {
    this.apps = apps;
    this.builds = builds;
    this.appRoot = appRoot;
  }

  async resolveProject(input: unknown): Promise<string> {
    const dir = workspace.resolveProjectDir(input, this.appRoot);
    if (!(await readMeta(dir))) throw new UserError(`${dir} is not a Wishbot project.`);
    return dir;
  }

  async workspace(dir: string): Promise<WorkspaceState> {
    const all = await Promise.all((await workspace.listSubdirs(dir)).map((d) => this.summary(d)));
    const projects = all.filter((p): p is ProjectSummary => p !== null);
    return { dir, projects: projects.sort((a, b) => b.updated.localeCompare(a.updated)) };
  }

  async create(workspaceDir: string, prompt: string): Promise<{ dir: string; name: string }> {
    const name = short(oneLine(prompt), MAX_NAME_CHARS);
    if (!name) throw new UserError('Describe what you want first.');
    const dir = await workspace.createUniqueDir(workspaceDir, slugify(name).slice(0, MAX_SLUG_CHARS).replace(/-+$/, ''));
    await writeMeta(dir, { name, created: new Date().toISOString() });
    return { dir, name };
  }

  async project(dir: string): Promise<ProjectState> {
    const meta = await this.meta(dir);
    const appDir = path.join(dir, APP_DIR);
    const app = (await this.apps.isApp(appDir)) ? { ...(await this.apps.state(appDir)), name: meta.name } : null;
    return { dir, name: meta.name, chat: onBranch(await readChat(dir), app), app };
  }

  async start(target: ChatTarget, prompt: string, emit: (e: BuildEvent) => void, skill?: string): Promise<void> {
    if ('project' in target) return this.send(target.project, prompt, emit, skill);
    const created = await this.create(target.workspace, prompt);
    emit({ type: 'project', ...created });
    await this.send(created.dir, prompt, emit, skill);
  }

  async send(dir: string, prompt: string, emit: (e: BuildEvent) => void, skill: string = DEFAULT_SKILL): Promise<void> {
    const meta = await this.meta(dir);
    const appDir = path.join(dir, APP_DIR);
    const app = (await this.apps.isApp(appDir)) ? await this.apps.state(appDir) : null;
    const chat = onBranch(await readChat(dir), app);
    const target: BuildTarget = app ? { kind: 'existing', dir: appDir } : { kind: 'new', dir: appDir };
    const base = { id: randomUUID(), at: new Date().toISOString(), prompt, skill, base: app?.versions[0]?.id ?? '' };
    const out: { entry?: ChatEntry; name?: string } = {};
    const relay = (e: BuildEvent) => {
      if (e.type === 'done') {
        out.entry = { ...base, kind: 'build', text: e.version.summary, versionId: e.version.id };
        if (target.kind === 'new' && e.title) out.name = short(oneLine(e.title), MAX_NAME_CHARS);
      }
      if (e.type === 'answer') out.entry = { ...base, kind: 'answer', text: e.message };
      emit(e);
    };
    try {
      await this.builds.run(target, prompt, relay, { skill, history: history(chat) });
    } catch (err) {
      await appendChat(dir, { ...base, kind: 'error', text: (err as Error).message });
      throw err;
    }
    if (out.entry) await appendChat(dir, out.entry);
    if (out.name) await writeMeta(dir, { ...meta, name: out.name });
  }

  async revert(dir: string, versionId: string): Promise<ProjectState> {
    await this.apps.revert(path.join(dir, APP_DIR), versionId);
    return this.project(dir);
  }

  private async meta(dir: string): Promise<ProjectMeta> {
    const meta = await readMeta(dir);
    if (!meta) throw new UserError(`${dir} is not a Wishbot project.`);
    return meta;
  }

  private async summary(dir: string): Promise<ProjectSummary | null> {
    const meta = await readMeta(dir);
    if (!meta) return null;
    const appDir = path.join(dir, APP_DIR);
    const app = (await this.apps.isApp(appDir)) ? { ...(await this.apps.summary(appDir)), name: meta.name } : null;
    const updated = [await lastActivity(dir, meta.created), app?.updated ?? ''].reduce((a, b) => (b > a ? b : a), meta.created);
    return { dir, name: meta.name, created: meta.created, updated, app };
  }
}
