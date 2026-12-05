# Design — Wishbot (MVP)

> **Status: MVP built.** Decisions still marked **(proposed)** are open until the user confirms them.

---

## 1. Entire flow (small)

```mermaid
flowchart LR
  U[User prompt] --> UI[Builder UI]
  UI -->|POST /api/generate| API[Server]
  API -->|lock: 1 job at a time| G[Gemini + response schema]
  G -->|streamed JSON| API
  API -->|write files + new version| FS[(workspace/app-name/<br/>e.g. ~/apps/wishbot/go-live-tracker)]
  API -->|stream| UI
  UI -->|iframe src=/p/… sandbox=allow-scripts<br/>+ CSP sandbox, connect-src 'none'| IF[Sandboxed iframe<br/>origin = null]
  UI -->|list / restore versions| FS
```

**Rules**
- **The user picks a workspace folder** with the native dialog. Each app is a subfolder named by Wishbot; existing apps are listed to continue.
- **One job at a time.** While a generate or refine is running, the UI disables input and the server returns `409 Busy` for any other job, including a new session.
- **Versions** are kept by Wishbot's own content-addressed store in `<app>/.wishbot/` (see **Versioning** below). No git.
- **Manual edits count.** If the files differ from the latest version (the user edited them in their editor), Wishbot saves them as a `manual` version before the next LLM call or restore. This covers Ops' "fix a number myself".

**Folder layout**
```
~/apps/wishbot/             # workspace: picked with the native folder dialog
  go-live-tracker/          # one app, folder named by Wishbot from the model's title
    index.html              # default output
    ...                     # any other files the model writes
    .wishbot/               # version store (see Versioning)
  pricing-calculator/
  pricing-calculator-2/     # name clash gets a suffix
```
- **Chat history** = the `prompt` stored in each version. No other metadata files.
- The workspace is the user's own folder. It is **not** the Wishbot repo's `sessions/` folder (agent transcripts for hand-in).

---

## Versioning (built)

Our own content-addressed store, the same idea as git's object model, with no git dependency. Every object is named by the **SHA-256 of its type and content**, so the name *is* the content: the same content always has the same id, and any corruption is detected on read.

### Objects
| Object | Content | Id |
|---|---|---|
| `blob` | raw file bytes | `sha256("blob\0" + bytes)` |
| `tree` | sorted `[[path, blobId], …]` as JSON | `sha256("tree\0" + json)` |
| `version` | `{ tree, parent, n, kind, summary, prompt, stats?, createdAt }` (`stats` on builds: model, files read, files changed, time, tokens, cost, attempts) | `sha256("version\0" + json)` |

`kind` is `build` (AI), `manual` (hand edit) or `restore`.

### On disk (per app)
```
<app>/.wishbot/
  objects/3a/7f9c…            # one file per object; first 2 hex chars = fan-out folder
  HEAD                        # id of the current version (written atomically)
  stat-cache.json             # path → {size, mtime, blobId}: skip re-hashing unchanged files
```

```mermaid
flowchart LR
  HEAD --> V3[version v3<br/>kind: restore] -->|parent| V2[version v2<br/>kind: build] -->|parent| V1[version v1<br/>kind: build]
  V3 --> T1[tree A]
  V2 --> T2[tree B]
  V1 --> T1
  T1 --> B1[blob index.html v1]
  T2 --> B2[blob index.html v2]
  T2 --> B3[blob app.js]
  T1 --> B3
```
Restoring v1 makes v3, which points at the **same tree** as v1. Nothing is copied, and unchanged blobs (`app.js`) are shared.

### Operations
| Operation | Steps | Cost |
|---|---|---|
| **Snapshot** | walk files (skip `.wishbot`, `.git`, `node_modules`) → blob per file (stat cache hit = no read/hash) → tree | O(changed bytes) |
| **Commit** | snapshot → if tree = HEAD's tree **stop (no version)** → write version → move HEAD | a few small writes |
| **List versions** | follow `parent` from HEAD | O(versions) |
| **Read old file** | version → tree → blob | 3 reads |
| **Restore vK** | save manual edits → write vK's files and delete files vK doesn't have → commit `kind: restore` | O(files) |

### Why it is idempotent and crash-safe
- **Same content, same id.** Writing an object that exists is a no-op. Committing unchanged files returns "no change" and writes nothing.
- **Restore twice = one new version.** The second restore finds the tree already equal to HEAD.
- **Write order:** blobs → tree → version → HEAD. Each object is written to a temp file and renamed (atomic). A crash leaves HEAD on the old version; any orphan objects are harmless.
- **Integrity:** every read re-hashes the object and fails loudly if it doesn't match its id.
- **Safety:** the model can't write into `.wishbot/` (reserved path), and previews can't read it.

### Known limits
- No compression or packing yet: fine for small apps; zlib can be added later without changing ids.
- The stat cache trusts size + mtime (like git); a same-size edit within the same millisecond could be missed until the next real change.

---

## 2. Context management

What each LLM call sees. Keep it small for speed and cost.

```mermaid
flowchart TB
  SP[System prompt<br/>prompts/system.md<br/>fixed, cached] --> P[Prompt]
  CUR[Current project files<br/>text only, ≤300 KB] --> P
  HIST[Last ~5 prompts from version history<br/>older dropped] --> P
  REQ[New user request] --> P
  P --> G[Gemini]
  G --> R[files: full content<br/>edits: find → replace]
  R --> AP{all paths safe +<br/>edits apply?}
  AP -->|yes| V[write files + new version]
  AP -->|no| RETRY[retry once, full files only] --> V
```

- **Never send old versions.** Only the current files are sent; history lives in the version store.
- **Patches for refinements.** "Add an owner column" should come back as a few find/replace edits, not the whole page. This is the biggest lever on speed and cost (same idea as [Cursor Instant Apply](https://cursor.com/blog/instant-apply) and v0's [Quick Edit](https://vercel.com/blog/v0-composite-model-family)).
- **Keep the system prompt identical across calls** so it can be cached.

**Any language, HTML by default**
- Wishbot can write any files. The default in `prompts/system.md` is one self-contained `index.html` (inline CSS/JS, no CDN), because that is what can be previewed and used straight away.
- If the user asks for Python/Node/etc., the model writes those files plus a `README.md`. They are versioned but **not run** in the MVP.
- Checks before writing: every path is relative, has no `..`, isn't `.git` or `.wishbot`, and doesn't go through a symlink out of the folder; `index.html` must contain `<html>`. If anything fails, nothing is written and the model retries once.

**Personas:** parked. Earlier idea: preset prompt blocks per kind of tool, like bolt.diy's [prompt library](https://huggingface.co/spaces/T1ckbase/bolt.diy/commit/70f88f981a4195b70d3a62f0767c83bcf7894e0d).

**Gemini response schema** (as built in `src/infra/llm/schema.ts`, [docs](https://ai.google.dev/gemini-api/docs/structured-output))
```json
{
  "type": "OBJECT",
  "properties": {
    "title":   { "type": "STRING" },
    "summary": { "type": "STRING" },
    "edits":   { "type": "ARRAY", "items": { "type": "OBJECT",
                 "properties": { "path": {"type":"STRING"}, "find": {"type":"STRING"}, "replace": {"type":"STRING"} },
                 "required": ["path", "find", "replace"] } },
    "files":   { "type": "ARRAY", "items": { "type": "OBJECT",
                 "properties": { "path": {"type":"STRING"}, "content": {"type":"STRING"} },
                 "required": ["path", "content"] } }
  },
  "required": ["summary"],
  "propertyOrdering": ["title", "summary", "edits", "files"]
}
```
`files` = create or fully replace; `edits` = small find/replace changes. There is no `mode` field: the model can mix both in one answer.

---

## Tracing (built)

Every LLM call writes one trace to `data/traces.jsonl`. **⚙ Settings** (top right) opens the traces view: totals (calls, $ total, $ this month, % of builds that produced a final result, average time) and one row per call.

```mermaid
flowchart LR
  B[BuildService.attempt] -->|usage + outcome| T[TraceService<br/>cost = in×$0.30 + (out+thinking)×$2.50 per 1M]
  T --> S[(data/traces.jsonl)]
  S --> A[POST /api/traces] --> UI[⚙ Settings › Traces]
```

First real numbers (Flash-Lite): a new dashboard cost **$0.0089** (11.1 s, 478 in / 3,490 out tokens); a refine cost **$0.0015** (1.0 s). At 4,400 calls/month with 20% new apps, that's roughly **$13/month**, under Finance's $50.

---

## 3. Output size: how much are we generating? (discuss first)

The PDF's examples are a **go-live tracker, a pricing calculator, and a one-metric dashboard**. These are small.

| Kind of page | What it contains | Rough size |
|---|---|---|
| Calculator | a form, formulas, a result box | ~100–200 lines, ~2–4k tokens |
| Tracker | a table, add/edit rows, status column | ~200–350 lines, ~4–7k tokens |
| One-metric dashboard | one number or one chart, a few filters | ~150–300 lines, ~3–6k tokens |
| Refinement (patch) | a few find/replace edits | ~0.2–1.5k tokens |

These sizes are estimates. **Measure them in the first hour.**

**So the output is:** one self-contained `index.html` (inline CSS + JS, no build step, no framework, no backend). It is not a multi-file React project. That is why we don't need WebContainers or E2B-style sandboxes: one sandboxed iframe is enough.

**Why size matters (rough maths, check before trusting):**
- **Cost:** assume 20 people × 10 calls/day × 22 days ≈ 4,400 calls/month. If every call returned a full 8k-token page, that is ~35M output tokens. At a Flash-tier price of ~$1.9–3.75 per 1M output tokens ([pricing](https://ai.google.dev/gemini-api/docs/pricing), and the price changes 1 Jan 2027), that comes to **~$66–132**, which **breaks $50**. With ~80% of calls as patches (~1.5k tokens), the total drops to ~12M tokens, **~$23–46**. Input tokens come on top. **Conclusion: patches are required, not optional.**
- **Speed:** a full page takes as long as its output tokens take to stream. Keep new pages small (cap the prompt at about 300 lines) and stream them so the first paint comes early. Patches return in a few seconds.

---

## 4. Decision order: what to decide first

Each decision depends on the one above it.

```mermaid
flowchart TB
  D1["1. Output shape<br/>files in a folder, index.html by default"] --> D2["2. LLM + schema<br/>Gemini Flash-Lite, files + edits JSON"]
  D2 --> D3["3. Safe rendering<br/>iframe at /p/…, sandbox=allow-scripts, CSP connect-src 'none'"]
  D3 --> D4["4. Storage + versions<br/>app subfolder + .wishbot content-addressed store"]
  D4 --> D5["5. Session rules<br/>1 folder = 1 app, 1 job at a time"]
  D5 --> D6["6. Context management<br/>current HTML + last turns, patches"]
  D6 --> D7["7. Stakeholder asks<br/>build / defer / reject each"]
  D7 --> D8["8. Later: data, export, release (section 5)"]
```

**Stakeholder asks (proposed calls)**
| Ask | Call | Why |
|---|---|---|
| Engineering: no internal APIs or session theft | **Build** | Same as must-have #2. The sandbox plus `connect-src 'none'` covers it |
| Everyone: under 30 s | **Build** | Small pages, streaming, patches |
| Finance: under $50/month | **Build** | Patches, Flash model, one job at a time |
| Ops: fix a number without the AI | **Build (free)** | The user edits `index.html` directly; Wishbot saves it as a `manual` version. No LLM call |
| Founder: remember inputs across visits | **Parked** | Across *people* needs a backend (§5 Later). Per-browser memory works with `localStorage` once the page is deployed |
| Sales: public link with no sign-in | **User's call** | The user can push and deploy a calculator to a static host. Warn before pushing: trackers may contain patient names (PII) |
| Ops: patient names | **Constraint** | Local storage only, no public links, data not sent anywhere except Gemini. Note this in the README |
| Founder: live DB numbers | **Defer** | Directly conflicts with Engineering's ask (section 5) |
| Founder: ship tomorrow | **Yes** | That is the 4–6 h scope above |

---

## 5. Shipping a generated app (push / deploy / DB)

Parked. Git was removed for now, so pushing is not part of the MVP. An app is a plain folder of files: copy or upload it to any static host. A later "Export" can write the current version out (or to a git repo) without changing the version store.

- **Never write secrets into generated files.** The page is public once deployed.
- **Apps that need data** (parked): a deployed page must not hold DB credentials. It would call a small backend with read-only, allow-listed endpoints. Inside Wishbot's preview the page stays sandboxed and talks to the host only via `postMessage`.
