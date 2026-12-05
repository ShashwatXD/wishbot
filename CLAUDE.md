# Wishbot — mini app builder (Harmony take-home)

A user describes an internal tool in plain English. An LLM writes the app's files into a folder the user picked (by default one self-contained `index.html`), and the user can use it straight away in a sandboxed preview. Users can refine it by chat, and each change is saved as a version.

> **Status: MVP built.** This file holds the brief, the rules and how to work on the code. The design lives in `Design.md`. Do not invent architecture beyond these files. Ask instead.

## Must-haves (in the brief, not optional)
1. Generate a page from a plain-English request.
2. Render it **safely**. The page must not be able to read the builder's data, cookies or other pages.
3. Refine it by chat. Every change creates a **new version**.
4. List a page's versions and restore an older one.

## Rules from the brief (fixed)
- **Time:** 4–6 h total, handed in within 48 h. Cut scope before polishing.
- **Stack / LLM:** anything. Free tiers are fine. No need to deploy.
- **Safe rendering** (must-have #2): use a sandboxed iframe with an opaque origin and a strict CSP. **Never** put `allow-same-origin` together with `allow-scripts`.

## Stakeholder asks (from the PDF's table; they conflict, so not all will be built)
| Who | Ask |
|---|---|
| Sales | Send a calculator link to a customer with no sign-in |
| Operations | Trackers contain patient names (PII) |
| Engineering | Pages must never call internal APIs or steal sessions |
| Founder | Pages remember inputs between visits and across the team |
| Operations | Fix a number on the page without asking the AI |
| Founder | Pages pull live numbers from our database |
| Finance | LLM spend under $50/month for 20 people |
| Everyone | Feels fast: no one waits more than 30 s for a page |
| Founder | Ship it by tomorrow |

Record each one as build / defer / reject, with one line of reasoning, in `README.md`.

## Working rules
- Keep the git history real: small commits, no squashing, no rewriting.
- **Hand-in:** copy every coding-agent session, unedited, into `sessions/`. For Claude Code these are the `.jsonl` files under `~/.claude/projects/`. Strip API keys and passwords, and change nothing else.
- Secrets go in `.env` only, which is gitignored. Never commit keys.
- Prefer boring and simple: one server, files on disk, no auth unless the Design calls for it.
- Before adding a feature, check it against the must-haves and constraints above.

## Product rules (decided by the user)
- **LLM:** Gemini **Flash-Lite** (`gemini-3.5-flash-lite`, cheap), always called with a **response schema** (structured JSON output). The schema is in `Design.md` §2.
- **The user picks a workspace folder** with the native OS dialog (**Choose folder…** opens macOS `osascript` / Windows `FolderBrowserDialog` / Linux `zenity`). Inside it: **workspace → projects; one project = one chat = at most one app.** A project is `<workspace>/<slug>/` with `project.json` (name, created) and `chat.jsonl` (every message and reply, answers and failures included); if it builds something, the app lives in `<project>/app/`. **+ New project just opens a blank chat:** the first message creates the project (no naming step; slug and name from the message), and the project takes the app's title on its first build. Want another app? Start a new project. Layout: `Design.md` §1.
- **Versions = our own content-addressed store** in `<app>/.wishbot/` (SHA-256 objects: blob → tree → version, `HEAD` ref). No git. Every build, manual edit or restore is one version; committing unchanged files creates nothing (idempotent); restore adds a new version and never rewrites history. Design: `Design.md` → Versioning. Never let the model or a preview read/write `.wishbot/`.
- **Any language.** Wishbot can write any files. *What* it writes is decided by the system prompt in `prompts/system.md` (default: one self-contained `index.html`). Only `index.html` is previewed in the browser; other files are written and versioned but not run.
- **The prompt is a file, not code.** `prompts/system.md` is re-read on every call, so edits apply without a restart.
- **Assistants are skills, not personas:** Builder (default), Sales, Founder, Engineer. Each is a prompt file in `prompts/skills/*.md` appended to the system prompt. One call, no handoff. They may return up to 3 `notes`; the skill and notes are stored on the version.
- **The model decides build vs answer** (`mode` in the schema). Questions, greetings, off-topic messages and already-done requests get a reply in chat and change nothing (no folder, no version). Impossible parts of a build request (live data, APIs) are built with sample data and said so.
- **Separate JS/CSS files** only when a new-app request mentions JavaScript, JS, CSS or separate files. The server decides this (`PromptService`), not the system prompt, because the model over- or under-applied the conditional rule in evals.
- **Every LLM call is traced** (`services/trace`): model, app, request, attempt, time, tokens, $ cost, and whether the AI produced a final result (`success` / `retried` / `failed`). Stored append-only in `data/traces.jsonl` (gitignored; it holds request text, which may include PII). Prices come from `GEMINI_INPUT_USD_PER_M` / `GEMINI_OUTPUT_USD_PER_M` (default Flash-Lite list price $0.30 / $2.50 per 1M; thinking tokens billed as output). **⚙ Settings** opens `/settings`: the Gemini key (saved in `data/settings.json`, owner-only, overrides `.env`, never sent back to the browser) and the traces.
- **One app per project.** If the first build fails, `<project>/app/` is removed; the failure stays in `chat.jsonl`.
- **Guardrails** (`services/guard`): input ≤ `WISHBOT_MAX_INPUT_TOKENS` (60k), output ≤ `GEMINI_MAX_OUTPUT_TOKENS` (24k, clamped 1k–65k), spend ≤ `WISHBOT_DAILY_BUDGET_USD` ($5) and `WISHBOT_MONTHLY_BUDGET_USD` ($50) counting the worst case of the next call, model output ≤ 20 files / 200k chars per file. Refused calls never reach the model.
- **Evals** (`npm run eval`, real API; `npm run eval:fake`): cases in `evals/cases.ts`, static checks plus a headless-Chrome run with sandbox limits. Reports in `data/evals/`. Run them after changing `prompts/`.
- **One generation at a time.** While a job is running, block new generate/refine/new-session requests (UI disabled, server `409`).
- **Only touch the chosen folder.** Resolve paths and refuse anything outside it (no `..`, no symlinks out).

## Code
- **TypeScript, no runtime dependencies.** Node ≥ 23.6 runs `.ts` directly (type stripping), so use only erasable syntax: no `enum`, `namespace` or constructor parameter properties; import local files with the `.ts` extension; use `import type` for types.
- **Layers** (each only imports from layers below it):
  ```
  src/
    domain/     types + errors. No imports from other layers, no I/O
    infra/      I/O adapters: store/ (object store, repository, stat cache), workspace.ts (fs + path safety), project-store.ts (project.json, chat.jsonl), trace-store.ts (JSONL), settings-store.ts, llm/ (gemini, fake, schema), os/ (folder picker, editor)
    services/   use cases, no HTTP: project/ (projects + chat), app/ (app files + versions), build/ (build, prompt, job-lock), guard/ (limits + budget), settings/ (API key), trace/ (cost + summary)
    http/       server, routes/ (api, preview, static), security (CSP, host/origin guards), respond
    config.ts   env → Config
    main.ts     composition root: builds the objects and starts the server
  web/          browser UI: api/client.ts, ui/ (dom, render), main.ts (actions) → compiled to public/js/ (gitignored)
  ```
- Dependencies are passed in through constructors (`new BuildService(llm, projects, prompts)`); `main.ts` is the only place that wires them together.
- **No unnecessary comments.** Clear names over comments; only comment a non-obvious *why*.
- **`const` by default**, and named constants instead of magic numbers/strings. Use `let` only for genuine accumulators or UI state.
- **No file and no folder over 300 lines** (a folder = the sum of its own files). Split it before it grows past that. `npm run check:size` enforces it.
- Run **`npm run check`** (typecheck + tests + size) before every commit. VS Code: `.vscode/` has run configs (Gemini, fake LLM, Tests) and tasks.
- Commands: `npm start` · `npm run start:fake` (no API key needed) · `npm test` · `npm run typecheck` · `npm run check:size` · `npm run check` (all three).
- **Security invariants (do not weaken):** generated files are served only under `/p/…` with the `PREVIEW_CSP` (`sandbox` + `connect-src 'none'`); the iframe never gets `allow-same-origin`; `/api` POSTs require `Origin` = the builder and a known `Host`; every model-supplied path goes through `safeRelPath` and the realpath check.

## Design
- [`DESIGN-SYSTEM.md`](DESIGN-SYSTEM.md): how the builder UI looks (dark agent workspace). Single source of truth for UI; values live only in `public/css/tokens.css`.
- [`Design.md`](Design.md): system design and flows. Read it before writing code. Where it conflicts with this file, `Design.md` wins.
