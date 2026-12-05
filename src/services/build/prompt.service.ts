import fs from 'node:fs/promises';
import path from 'node:path';
import { UserError } from '../../domain/errors.ts';
import { DEFAULT_SKILL, type FileContent, type Skill } from '../../domain/types.ts';

const SKILL_ID = /^[a-z][a-z-]*$/;
const HEADER_END = '\n---\n';
const SKILL_ORDER = [DEFAULT_SKILL, 'sales', 'founder', 'engineer'];
const WANTS_FILES = /\b(?:java\s?script|js|css|separate files?|multiple files?)\b/i;
const SPLIT_FILES =
  'Use separate files for this app: `index.html` + `style.css` + `app.js`, linked with relative paths ' +
  '(`<link rel="stylesheet" href="style.css">`, `<script src="app.js" defer></script>`).';

export interface UserMessageInput {
  files: FileContent[];
  history: string[];
  request: string;
  retryReason?: string;
}

interface SkillFile {
  skill: Skill;
  prompt: string;
}

function parseSkill(id: string, text: string): SkillFile {
  const at = text.indexOf(HEADER_END);
  const header = at < 0 ? '' : text.slice(0, at);
  const fields = Object.fromEntries(
    header.split('\n').map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  );
  return {
    skill: { id, name: fields.name || id, tagline: fields.tagline ?? '', description: fields.description ?? '' },
    prompt: (at < 0 ? text : text.slice(at + HEADER_END.length)).trim(),
  };
}

const rank = (id: string) => (SKILL_ORDER.includes(id) ? SKILL_ORDER.indexOf(id) : SKILL_ORDER.length);

export class PromptService {
  private readonly systemPath: string;
  private readonly skillsDir: string;

  constructor(promptsDir: string) {
    this.systemPath = path.join(promptsDir, 'system.md');
    this.skillsDir = path.join(promptsDir, 'skills');
  }

  async skills(): Promise<Skill[]> {
    const names = await fs.readdir(this.skillsDir).catch(() => [] as string[]);
    const ids = names.filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3)).filter((id) => SKILL_ID.test(id));
    const files = await Promise.all(ids.map((id) => this.skillFile(id)));
    return files.map((f) => f.skill).sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  }

  async system(skillId: string = DEFAULT_SKILL): Promise<string> {
    if (!SKILL_ID.test(skillId)) throw new UserError('Unknown assistant.');
    const [base, { skill, prompt }] = await Promise.all([
      fs.readFile(this.systemPath, 'utf8'),
      this.skillFile(skillId).catch(() => {
        throw new UserError(`Unknown assistant: ${skillId}`);
      }),
    ]);
    return `${base.trim()}\n\n## Skill: ${skill.name} (${skill.tagline})\n${prompt}\n`;
  }

  private async skillFile(id: string): Promise<SkillFile> {
    return parseSkill(id, await fs.readFile(path.join(this.skillsDir, `${id}.md`), 'utf8'));
  }

  userMessage({ files, history, request, retryReason }: UserMessageInput): string {
    const parts: string[] = [];
    if (history.length) {
      parts.push('Earlier in this conversation (oldest first):\n' + history.map((h, i) => `${i + 1}. ${h}`).join('\n'));
    }
    parts.push(
      files.length
        ? 'Current project files:\n' + files.map((f) => `<file path="${f.path}">\n${f.content}\n</file>`).join('\n')
        : 'The project folder is empty: there are no files yet. Create them with `files`.',
    );
    parts.push(`New request:\n${request}`);
    if (!files.length && WANTS_FILES.test(request)) parts.push(SPLIT_FILES);
    if (retryReason) {
      parts.push(
        `Your previous answer could not be applied: ${retryReason}\n` +
          'This time do not use `edits`. Return the complete new content of every file you change in `files`.',
      );
    }
    return parts.join('\n\n');
  }
}
