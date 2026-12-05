# Wishbot design system

The single source of truth for how the Wishbot builder looks: a dark, minimal AI-agent workspace in the style of Linear and v0.

- **Values** live only in [`public/css/tokens.css`](public/css/tokens.css). No colour, font or radius is written anywhere else.
- **Components** live in [`public/css/style.css`](public/css/style.css) and use only tokens.
- **This file** says which token and component to use for what.

Generated apps are not styled by this system; they live in their own sandbox on a white canvas.

## Principles

1. **Near-black and quiet.** Surfaces step up from `--bg` to `--card` to `--card-raised`; edges are 1px `--border`. No shadows.
2. **One accent.** Blue (`--accent`) marks the user's own words (chat bubbles) and live work. Green (`--success`) means done. Amber and red only for retries and failures.
3. **Inter everywhere.** Section labels are 11.5px uppercase with letter-spacing; numbers use tabular figures.
4. **Quiet progress, details on tap.** A generation is one subtle line ("Thinking…", then "Changed 1 file in 1.0s"); tapping it shows the steps and their numbers.
5. **Plain replies.** Wishbot's replies are plain text with a small avatar, never bubbles.

## Layout

| Pane | Width | Holds |
| --- | --- | --- |
| Sidebar | `--sidebar` (264px) | Brand and ⚙ traces; grouped nav: Workspace, Apps (+ new), Versions |
| Chat | 380px to `--chat-max` (560px) | App name; the conversation; the composer |
| Panel | the rest | Stacked cards: Preview (fills), Files |

Below 1100px the panel moves under the chat.

## Tokens

| Token | Use |
| --- | --- |
| `--bg` | Page background, chat pane |
| `--sidebar-bg` | Sidebar |
| `--card` / `--card-raised` / `--hover` | Cards and the composer / active nav row, chips / hover |
| `--border` / `--border-strong` | Every 1px edge / inputs, step connectors |
| `--text` / `--text-2` / `--text-3` | Main text / secondary text / labels, placeholders |
| `--accent`, `--accent-soft`, `--on-accent` | User bubbles, running chip, focus ring |
| `--success`, `--success-soft` | Done steps and chips |
| `--warn`, `--warn-soft` | Retried builds |
| `--danger`, `--danger-soft` | Failed steps, errors |
| `--inverse`, `--on-inverse` | The send button and primary buttons (light on dark) |
| `--canvas` | Behind a loaded preview: white, because generated apps assume it |
| `--backdrop` | Behind the traces dialog |
| `--radius-sm` / `--radius` / `--radius-lg` / `--pill` | 8px rows and buttons / 12px run cards / 16px panel cards, composer / chips |

## Components

| Component | Class | When |
| --- | --- | --- |
| Nav group | `.nav-group` + `.nav-label` | A titled section in the sidebar |
| Nav row | `.nav-item` (+ `.active`), `.nav-meta` | Workspace, an app, a version; meta is right-aligned (`v3`) |
| App peek | `.peek`, `.peek-frame`, `.peek-meta` | Hovering or focusing an app for 300ms: a `--peek-width` card beside the sidebar with a live thumbnail of its latest files (a sandboxed iframe at 1280×800, scaled to 25%), its name, version and "updated 5 minutes ago". Shimmers until the thumbnail loads |
| User message | `.bubble` | What the user asked |
| Reply | `.reply`, `.reply-text`, `.byline` + `.avatar` | Wishbot's summary, with version, time and View |
| System line | `.system` | Hand edits |
| History menu | `.history-button`, `.history-menu`, `.history-row`, `.history-confirm` | Clock in the chat header; every version (current marked), View and Revert; nothing is deleted |
| Run line | `.run` (`<details>`, `.ok` · `.run` · `.bad`), `.run-mark`, `.run-label` (`.shimmer` while working), `.run-meta`, `.steps`, `.step` | One per generation, always collapsed; tap to see the steps |
| Status chip | `.chip` (`ok` · `warn` · `bad` · `run`) | Trace result |
| Composer | `.composer-box`, `.target-chip`, `.send` | The prompt; the chip shows which app it changes |
| Panel card | `.card`, `.card-head` | Preview, Files |
| Empty state | `.empty`, `.example` | No folder yet; new app with example prompts |
| Buttons | `.primary`, `.button`, `.icon-button`, `.text-button` | Main action / secondary / icon only / inline |
| Traces | `.stat`, `.data-table` | The ⚙ dialog |

### The run line

While working the label reads **Thinking…** (nothing streamed yet), then **Building…** or **Writing changes…**, or **Fixing it up…** on a retry, with a small spinner, shimmering text and a timer. When done: a green check and "Built the app in 7.1s" or "Changed 1 file in 1.0s". Failed: a red cross and "Something went wrong", with the error below. Tapping it shows:


| Step | Detail | Count |
| --- | --- | --- |
| Read the app | New app, or "sent the current files as context" | files sent |
| Generated the change | model · seconds (live: streaming) | output tokens (live: characters) |
| Applied it | files changed; notes a retry | files changed |
| Saved as vN | Revert to it from the history menu | cost in $ |

The numbers come from `stats` stored on each build version, so old turns show the same card after a reload.

## Motion

Subtle and quick: things fade and rise a few pixels, never bounce across the screen. All motion lives in [`public/css/motion.css`](public/css/motion.css) and uses three durations and one easing from the tokens.

| Token | Use |
| --- | --- |
| `--duration-fast` (150ms) | Hover, press (scale .96), the open menu |
| `--duration` (260ms) | Toggles, panel fades, card expand, dialog, divider |
| `--duration-slow` (380ms) | Messages entering, check icons popping |
| `--ease` | Ease-out for everything |

| Moment | Motion |
| --- | --- |
| Preview / Code, Desktop / Mobile | The selected highlight slides (`.thumb`); the tab label widens in; the phone frame resizes |
| New message, new live run, empty state | `.enter`: fade and rise 8px; the reply follows 80ms later |
| Build finishes | `.settled`: the check pops; the line is not re-animated |
| Working | Spinner and shimmering label; the line updates in place, so neither restarts |
| Expand / collapse a run line | Height animates (`::details-content`), the chevron fades in and turns |
| Switch app, swap code file, load a preview | Fade in |
| Open menu, traces dialog | Fade, rise and scale from .98; the backdrop fades |
| App peek | Fades in and slides 4px from the sidebar; the thumbnail fades in once loaded |
| Drag or reset the divider | Columns glide on reset and keyboard steps; no animation while dragging |

Rules: animate only what changed (old messages never re-animate), keep movement under 8px, and never animate while the user is dragging.

## Accessibility and motion

- Every interactive element shows a 2px `--accent` focus ring.
- Icon-only buttons have an `aria-label` and a `title`.
- Every animation and transition stops under `prefers-reduced-motion`.

## Rules

- Never write a raw colour, font family or radius outside `public/css/tokens.css`.
- New components are added to the table above in the same change.
- Web fonts are the only outside request the builder makes; previews still make none.
