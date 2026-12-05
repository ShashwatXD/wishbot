import path from 'node:path';
import { ApplyError, LlmError } from '../../domain/errors.ts';
import { DEFAULT_SKILL, type BuildEvent, type BuildTarget, type FileContent, type LlmClient, type LlmResult, type LlmUsage, type TraceOutcome } from '../../domain/types.ts';
import type { ProjectService } from '../project/project.service.ts';
import type { TraceService } from '../trace/trace.service.ts';
import type { PromptService } from './prompt.service.ts';

const HISTORY_TURNS = 5;
const MAX_ATTEMPTS = 2;
const EMPTY_USAGE: LlmUsage = { ms: 0, inputTokens: 0, outputTokens: 0, thoughtTokens: 0 };
const NEW_APP_LABEL = '(new app)';
const MAX_NOTES = 3;
const MAX_NOTE_CHARS = 300;

const cleanNotes = (notes: unknown): string[] =>
  (Array.isArray(notes) ? notes : [])
    .filter((n): n is string => typeof n === 'string' && n.trim() !== '')
    .slice(0, MAX_NOTES)
    .map((n) => n.trim().slice(0, MAX_NOTE_CHARS));

interface BuildContext {
  target: BuildTarget;
  request: string;
  skill: string;
  system: string;
  history: string[];
  files: FileContent[];
  emit: (e: BuildEvent) => void;
  created?: string;
}

export class BuildService {
  private readonly llm: LlmClient;
  private readonly projects: ProjectService;
  private readonly prompts: PromptService;
  private readonly traces: TraceService;

  constructor(llm: LlmClient, projects: ProjectService, prompts: PromptService, traces: TraceService) {
    this.llm = llm;
    this.projects = projects;
    this.prompts = prompts;
    this.traces = traces;
  }

  async run(target: BuildTarget, request: string, emit: (e: BuildEvent) => void, skill: string = DEFAULT_SKILL): Promise<void> {
    const context: BuildContext = {
      target,
      request,
      emit,
      skill,
      system: await this.prompts.system(skill),
      ...(target.kind === 'existing' ? await this.existingContext(target.dir, emit) : { history: [], files: [] }),
    };
    try {
      await this.attempt(context, 1, EMPTY_USAGE);
    } catch (err) {
      if (context.created) await this.projects.discard(context.created);
      throw err;
    }
  }

  private async existingContext(dir: string, emit: (e: BuildEvent) => void) {
    await this.projects.open(dir);
    const manual = await this.projects.commitManualEdits(dir);
    if (manual) emit({ type: 'status', message: `Saved your manual edits as v${manual.n}.` });
    const versions = await this.projects.versions(dir);
    return {
      history: versions.map((v) => v.prompt).filter(Boolean).slice(0, HISTORY_TURNS).reverse(),
      files: await this.projects.contextFiles(dir),
    };
  }

  private async attempt(ctx: BuildContext, attempt: number, usageSoFar: LlmUsage, retryReason?: string): Promise<void> {
    ctx.emit({ type: 'status', message: retryReason ? 'Edits did not apply, retrying with full files…' : 'Generating…' });
    const started = Date.now();
    const { result, usage } = await this.llm
      .generate({
        system: ctx.system,
        user: this.prompts.userMessage({ files: ctx.files, history: ctx.history, request: ctx.request, retryReason }),
        request: ctx.request,
        onProgress: (chars) => ctx.emit({ type: 'progress', chars }),
      })
      .catch(async (err: Error) => {
        await this.trace(ctx, attempt, { ...EMPTY_USAGE, ms: Date.now() - started }, 'failed', err.message);
        throw err;
      });
    const total = addUsage(usageSoFar, usage);

    try {
      const dir = await this.projectDir(ctx, result);
      const changed = await this.projects.apply(dir, result);
      if (!changed.length) throw new ApplyError('the answer contained no file changes.');
      const costUsd = this.traces.cost(total);
      const stats = {
        skill: ctx.skill,
        model: this.llm.model,
        contextFiles: ctx.files.length,
        changed,
        ms: total.ms,
        outputTokens: total.outputTokens + total.thoughtTokens,
        costUsd,
        attempts: attempt,
      };
      const version = await this.projects.commit(dir, result.summary, ctx.request, 'build', stats, cleanNotes(result.notes));
      if (!version) throw new LlmError('The model returned files identical to the current ones. Nothing changed.');
      await this.trace(ctx, attempt, usage, 'success');
      ctx.emit({ type: 'done', dir, version, changed, usage: total, costUsd, attempts: attempt });
    } catch (err) {
      const retry = err instanceof ApplyError && attempt < MAX_ATTEMPTS;
      await this.trace(ctx, attempt, usage, retry ? 'retried' : 'failed', (err as Error).message);
      if (!retry) throw err;
      await this.attempt(ctx, attempt + 1, total, err.message);
    }
  }

  private trace(ctx: BuildContext, attempt: number, usage: LlmUsage, outcome: TraceOutcome, error?: string): Promise<void> {
    const dir = ctx.target.kind === 'existing' ? ctx.target.dir : ctx.created;
    return this.traces.record({
      ...usage,
      model: this.llm.model,
      app: dir ? path.basename(dir) : NEW_APP_LABEL,
      request: ctx.request,
      attempt,
      outcome,
      error,
    });
  }

  private async projectDir(ctx: BuildContext, result: LlmResult): Promise<string> {
    if (ctx.target.kind === 'existing') return ctx.target.dir;
    ctx.created ??= await this.projects.create(ctx.target.parent, result.title || ctx.request);
    return ctx.created;
  }
}

function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    ms: a.ms + b.ms,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thoughtTokens: a.thoughtTokens + b.thoughtTokens,
  };
}
