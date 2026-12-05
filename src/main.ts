import { loadConfig } from './config.ts';
import { createHttpServer } from './http/server.ts';
import { createLlmClient } from './infra/llm/index.ts';
import { NativeFolderPicker } from './infra/os/folder-picker.ts';
import { BuildService } from './services/build/build.service.ts';
import { JobLock } from './services/build/job-lock.ts';
import { PromptService } from './services/build/prompt.service.ts';
import { JsonlTraceStore } from './infra/trace-store.ts';
import { ProjectService } from './services/project/project.service.ts';
import { TraceService } from './services/trace/trace.service.ts';

const config = loadConfig();
const projects = new ProjectService(config.rootDir);
const traces = new TraceService(new JsonlTraceStore(config.tracesFile), config.llm.prices);
const builds = new BuildService(createLlmClient(config.llm), projects, new PromptService(config.promptsDir), traces);
const server = createHttpServer(config, {
  projects,
  builds,
  traces,
  lock: new JobLock(),
  picker: new NativeFolderPicker(),
});

server.listen(config.port, config.host, () => {
  const mode = config.llm.fake ? 'fake LLM' : `Gemini ${config.llm.model}`;
  console.log(`Wishbot on http://localhost:${config.port} (${mode})`);
  if (!config.llm.fake && !config.llm.apiKey) console.warn('GEMINI_API_KEY is empty: put it in .env');
});
