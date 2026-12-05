# Wishbot

Describe an internal tool in plain English. Wishbot (Gemini) writes it into a folder you pick, shows it in a sandboxed preview, and saves every change as a git commit you can restore.

## Run
```bash
npm install
# put your key in .env  →  GEMINI_API_KEY=...   (https://aistudio.google.com/apikey)
npm start                 # http://localhost:4317
npm run start:fake        # no key needed: canned pages, for trying the flow
npm test && npm run typecheck
```
Needs Node ≥ 23.6 and git.

## Use
1. Click **Choose folder…** and pick where your apps live (e.g. `~/apps/wishbot`). Existing apps there are listed.
2. Describe a new app and click **Generate**. Wishbot creates a subfolder for it, e.g. `go-live-tracker/`. Use **+ New app** for another one (⌘/Ctrl+Enter).
3. Ask for changes in plain English. Each one becomes a new version.
4. **View** or **Restore** any version. Restoring adds a new version; nothing is deleted.

Edit files by hand whenever you like. Wishbot saves them as a "manual edit" version before its next change.

See [`Design.md`](Design.md) for the design.
