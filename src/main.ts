import { loadConfig } from './config.ts';
import { createHttpServer } from './http/server.ts';
import { GeminiKeyVerifier } from './infra/llm/gemini.ts';
import { createLlmClient } from './infra/llm/index.ts';
import { JsonSettingsStore } from './infra/settings-store.ts';
import { SettingsService } from './services/settings/settings.service.ts';
import { NativeEditorLauncher } from './infra/os/editor.ts';
import { NativeFolderPicker } from './infra/os/folder-picker.ts';
import { BuildGuard } from './services/guard/guard.ts';
import { BuildService } from './services/build/build.service.ts';
import { JobLock } from './services/build/job-lock.ts';
import { PromptService } from './services/build/prompt.service.ts';
import { JsonlTraceStore } from './infra/trace-store.ts';
import { ProjectService } from './services/project/project.service.ts';
import { AppService } from './services/app/app.service.ts';
import { TraceService } from './services/trace/trace.service.ts';

const config = loadConfig();
const apps = new AppService(config.rootDir);
const traces = new TraceService(new JsonlTraceStore(config.tracesFile), config.llm.prices);
const prompts = new PromptService(config.promptsDir);
const settings = new SettingsService(new JsonSettingsStore(config.settingsFile), new GeminiKeyVerifier(config.llm.model), {
  envKey: config.llm.apiKey,
  model: config.llm.model,
  fake: config.llm.fake,
});
await settings.load();
const builds = new BuildService(createLlmClient(config.llm, settings), apps, prompts, traces, new BuildGuard(traces, config.limits));
const projects = new ProjectService(apps, builds, config.rootDir);
const server = createHttpServer(config, {
  apps,
  projects,
  traces,
  lock: new JobLock(),
  picker: new NativeFolderPicker(),
  editor: new NativeEditorLauncher(),
  prompts,
  settings,
});

server.listen(config.port, config.host, () => {
  const mode = config.llm.fake ? 'fake LLM' : `Gemini ${config.llm.model}`;
  console.log(`Wishbot on http://localhost:${config.port} (${mode})`);
  if (!config.llm.fake && !settings.apiKey()) console.warn('No Gemini API key: add one in Settings or in .env');
});
