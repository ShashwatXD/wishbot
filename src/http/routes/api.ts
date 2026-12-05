import type http from 'node:http';
import { UserError } from '../../domain/errors.ts';
import type { BuildEvent, ChatTarget, EditorLauncher, FolderPicker } from '../../domain/types.ts';
import type { JobLock } from '../../services/build/job-lock.ts';
import type { PromptService } from '../../services/build/prompt.service.ts';
import type { AppService } from '../../services/app/app.service.ts';
import type { ProjectService } from '../../services/project/project.service.ts';
import type { SettingsService } from '../../services/settings/settings.service.ts';
import type { TraceService } from '../../services/trace/trace.service.ts';
import { openEventStream, readJson, sendJson } from '../respond.ts';
import { isSameOrigin } from '../security.ts';

const MAX_PROMPT_CHARS = 4000;

export interface ApiDeps {
  apps: AppService;
  projects: ProjectService;
  traces: TraceService;
  lock: JobLock;
  picker: FolderPicker;
  editor: EditorLauncher;
  prompts: PromptService;
  settings: SettingsService;
}

type Body = Record<string, unknown>;
type Handler = (body: Body, res: http.ServerResponse) => Promise<unknown>;

const DEFAULT_FILE = 'index.html';

export function createApiRoutes({ apps, projects, traces, lock, picker, editor, prompts, settings }: ApiDeps) {
  async function chatTarget(body: Body): Promise<ChatTarget> {
    if (body.project) return { project: await projects.resolveProject(body.project) };
    return { workspace: await apps.resolveWorkspace(body.workspace) };
  }

  async function generate(body: Body, res: http.ServerResponse): Promise<void> {
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) throw new UserError('Describe what you want first.');
    if (prompt.length > MAX_PROMPT_CHARS) throw new UserError(`Keep the request under ${MAX_PROMPT_CHARS} characters.`);
    const skill = typeof body.skill === 'string' && body.skill ? body.skill : undefined;
    await prompts.system(skill);
    lock.assertFree();
    const target = await chatTarget(body);

    const emit = openEventStream<BuildEvent>(res);
    try {
      await lock.run(() => projects.start(target, prompt, emit, skill));
    } catch (err) {
      console.error('[build] failed:', err);
      emit({ type: 'error', message: (err as Error).message });
    }
    res.end();
  }

  const routes: Record<string, Handler> = {
    '/api/pick-folder': async () => ({ dir: await picker.pick() }),
    '/api/workspace': async (body) => projects.workspace(await apps.resolveWorkspace(body.dir)),
    '/api/project': async (body) => projects.project(await projects.resolveProject(body.dir)),
    '/api/restore': (body) =>
      lock.run(async () => {
        const dir = apps.resolveDir(body.dir);
        await apps.restore(dir, String(body.id ?? ''));
        return apps.state(dir);
      }),
    '/api/open-editor': async (body) => {
      const dir = apps.resolveDir(body.dir);
      await editor.open(dir, await apps.filePath(dir, typeof body.file === 'string' ? body.file : DEFAULT_FILE));
      return { ok: true };
    },
    '/api/skills': () => prompts.skills(),
    '/api/settings': async () => settings.snapshot(),
    '/api/settings/key': (body) => settings.setKey(body.key),
    '/api/settings/key/remove': () => settings.removeKey(),
    '/api/traces': () => traces.overview(),
    '/api/generate': generate,
  };

  return async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, route: string): Promise<void> {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
    if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Forbidden origin.' });
    const handler = routes[route];
    if (!handler) return sendJson(res, 404, { error: 'Not found.' });

    const result = await handler(await readJson(req), res);
    if (!res.headersSent) sendJson(res, 200, result);
  };
}
