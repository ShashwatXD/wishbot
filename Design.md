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
  API -->|write files + git commit| FS[(workspace/app-name/<br/>e.g. ~/apps/wishbot/go-live-tracker)]
  API -->|stream| UI
  UI -->|iframe src=/p/… sandbox=allow-scripts<br/>+ CSP sandbox, connect-src 'none'| IF[Sandboxed iframe<br/>origin = null]
  UI -->|list / restore = git log / commit| FS
```

**Rules**
- **The user picks a workspace folder** with the native dialog. Each app is a subfolder named by Wishbot; existing apps are listed to continue.
- **One job at a time.** While a generate or refine is running, the UI disables input and the server returns `409 Busy` for any other job, including a new session.
- **Versions are git commits** in that folder. Restore checks out the old `index.html` and commits it as a new version. History is never rewritten.
- **Manual edits count.** If `index.html` differs from the last commit (the user edited it in their editor), Wishbot commits it as "manual edit" before the next LLM call. This covers Ops' "fix a number myself".

**Folder layout**
```
~/apps/wishbot/             # workspace: picked with the native folder dialog
  go-live-tracker/          # one app, folder named by Wishbot from the model's title
    index.html              # default output
    ...                     # any other files the model writes
    .git/                   # every version = one commit: "vN: <summary>\n\nprompt: <request>"
  pricing-calculator/
  pricing-calculator-2/     # name clash gets a suffix
```
- **Version list** = `git log`. **Chat history** = the prompts in the commit messages. No extra metadata files.
- The workspace is the user's own folder. It is **not** the Wishbot repo's `sessions/` folder (agent transcripts for hand-in).

---

## 2. Context management

What each LLM call sees. Keep it small for speed and cost.

```mermaid
flowchart TB
  SP[System prompt<br/>prompts/system.md<br/>fixed, cached] --> P[Prompt]
  CUR[Current project files<br/>text only, ≤300 KB] --> P
  HIST[Last ~5 prompts from git log<br/>older dropped] --> P
  REQ[New user request] --> P
  P --> G[Gemini]
  G --> R[files: full content<br/>edits: find → replace]
  R --> AP{all paths safe +<br/>edits apply?}
  AP -->|yes| V[write + git commit = new version]
  AP -->|no| RETRY[retry once, full files only] --> V
```

- **Never send old versions.** Only the current files are sent; history lives in git.
- **Patches for refinements.** "Add an owner column" should come back as a few find/replace edits, not the whole page. This is the biggest lever on speed and cost (same idea as [Cursor Instant Apply](https://cursor.com/blog/instant-apply) and v0's [Quick Edit](https://vercel.com/blog/v0-composite-model-family)).
- **Keep the system prompt identical across calls** so it can be cached.

**Any language, HTML by default**
- Wishbot can write any files. The default in `prompts/system.md` is one self-contained `index.html` (inline CSS/JS, no CDN), because that is what can be previewed and used straight away.
- If the user asks for Python/Node/etc., the model writes those files plus a `README.md`. They are versioned but **not run** in the MVP.
- Checks before writing: every path is relative, has no `..`, isn't `.git`, and doesn't go through a symlink out of the folder; `index.html` must contain `<html>`. If anything fails, nothing is written and the model retries once.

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
  D3 --> D4["4. Storage + versions<br/>user-chosen folder, git commit per version"]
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
| Ops: fix a number without the AI | **Build (free)** | The user edits `index.html` directly; Wishbot commits it as a "manual edit" version. No LLM call |
| Founder: remember inputs across visits | **Parked** | Across *people* needs a backend (§5 Later). Per-browser memory works with `localStorage` once the page is deployed |
| Sales: public link with no sign-in | **User's call** | The user can push and deploy a calculator to a static host. Warn before pushing: trackers may contain patient names (PII) |
| Ops: patient names | **Constraint** | Local storage only, no public links, data not sent anywhere except Gemini. Note this in the README |
| Founder: live DB numbers | **Defer** | Directly conflicts with Engineering's ask (section 5) |
| Founder: ship tomorrow | **Yes** | That is the 4–6 h scope above |

---

## 5. Shipping a generated app (push / deploy / DB)

Each app is **its own folder and git repo**, so shipping it works like shipping any static site. Wishbot doesn't need to own the process.

```mermaid
flowchart LR
  A[Wishbot writes index.html<br/>+ commits each version] --> R[User's folder = git repo]
  R -->|git remote add + git push| GH[GitHub]
  GH -->|static hosting| D[GitHub Pages / Netlify / Vercel / internal host]
```

- **MVP:** Wishbot only writes and commits. The user pushes and deploys themselves. A "Push" button that runs `git push` can come later.
- **Never write secrets into `index.html`.** The page is public once deployed.

**Later (parked): apps that need data.** A deployed page must not hold DB credentials. It would call a small backend that holds the credentials and exposes only read-only, allow-listed endpoints. Inside Wishbot's preview the page stays sandboxed and talks to the host only via `postMessage`. Decide this only when a real app needs it.

| Stage | Data | Ship |
|---|---|---|
| **MVP** | None (or in-memory / `localStorage` of the deployed page) | User's own `git push` + any static host |
| **Later** | Backend with allow-listed, read-only endpoints; the page calls it with no secrets | Same, plus the backend deployed separately |
