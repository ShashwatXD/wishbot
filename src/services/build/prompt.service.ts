import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileContent } from '../../domain/types.ts';

export interface UserMessageInput {
  files: FileContent[];
  history: string[];
  request: string;
  retryReason?: string;
}

export class PromptService {
  private readonly systemPath: string;

  constructor(promptsDir: string) {
    this.systemPath = path.join(promptsDir, 'system.md');
  }

  system(): Promise<string> {
    return fs.readFile(this.systemPath, 'utf8');
  }

  userMessage({ files, history, request, retryReason }: UserMessageInput): string {
    const parts: string[] = [];
    if (history.length) {
      parts.push('Earlier requests in this project (oldest first):\n' + history.map((h, i) => `${i + 1}. ${h}`).join('\n'));
    }
    parts.push(
      files.length
        ? 'Current project files:\n' + files.map((f) => `<file path="${f.path}">\n${f.content}\n</file>`).join('\n')
        : 'The project folder is empty: there are no files yet. Create them with `files`.',
    );
    parts.push(`New request:\n${request}`);
    if (retryReason) {
      parts.push(
        `Your previous answer could not be applied: ${retryReason}\n` +
          'This time do not use `edits`. Return the complete new content of every file you change in `files`.',
      );
    }
    return parts.join('\n\n');
  }
}
