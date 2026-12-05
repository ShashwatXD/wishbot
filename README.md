# Wishbot

Describe an internal tool in plain English. Wishbot builds it as a web app in your folder, runs it in a sandboxed preview, and saves every change as a version.

## What it does

- **Chat to build:** one project = one chat = one app. The model builds, or just answers a question.
- **Safe preview:** sandboxed iframe, no network, no storage, no access to Wishbot.
- **Versions:** our own SHA-256 store; the 🕘 menu reverts to any version, nothing is deleted.
- **Assistants:** Builder, Sales, Founder, Engineer, each a prompt file.
- **Guardrails:** size caps and a $5/day, $50/month budget; every call traced with its cost.

## 📊 How it works

```mermaid
flowchart TD
    U(["You type a request<br/>+ pick an assistant"]) --> API

    subgraph S1["1 · Server checks"]
        API["POST /api/generate<br/>Origin + Host check"] --> LOCK["One job at a time<br/>(busy → 409)"]
        LOCK --> PROJ["Find or create the project<br/>save hand edits as a version"]
    end

    subgraph S2["2 · Context builder"]
        CTX["system.md<br/>+ assistant skill<br/>+ current app files<br/>+ last 8 chat turns<br/>+ your request"]
        GIN{"Guard: input size<br/>+ daily / monthly budget"}
    end

    subgraph S3["3 · Gemini Flash-Lite"]
        LLM["Streams JSON (schema):<br/>mode · summary · notes · edits / files"]
    end

    subgraph S4["4 · Build or answer"]
        MODE{"mode?"}
        ANS["Reply in chat<br/>no files change"]
        GOUT{"Guard: ≤ 20 files<br/>safe paths only"}
        APPLY["Apply edits to app/"]
        RETRY["Edits didn't match:<br/>retry once, full files"]
        VER["Save version vN<br/>in app/.wishbot"]
    end

    subgraph S5["5 · Render"]
        LOG["chat.jsonl + traces<br/>(tokens, $)"]
        PV["/p/… with strict CSP<br/>no network, no storage"]
        IF["Sandboxed iframe<br/>opaque origin"]
    end

    PROJ --> CTX --> GIN
    GIN -->|"over limit"| STOP(["Refused,<br/>no AI call"])
    GIN -->|"ok"| LLM --> MODE
    MODE -->|"answer"| ANS --> LOG
    MODE -->|"build"| GOUT --> APPLY
    APPLY -->|"find text missing"| RETRY --> CTX
    APPLY -->|"ok"| VER --> LOG
    LOG -->|"after a build"| PV --> IF
```

## 🗂️ On disk

```
<workspace>/<project>/
  project.json   chat.jsonl
  app/           index.html …  + .wishbot/ (versions)
```

## 💻 Run it

Needs Node ≥ 23.6. Add your Gemini key in **⚙ Settings** or `.env` (`GEMINI_API_KEY=…`).

```bash
npm install && npm start   # http://localhost:4317
npm run check              # typecheck + tests + size limit
npm run eval               # real-API evals in headless Chrome
```

More: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) · [prompts/](prompts/)
