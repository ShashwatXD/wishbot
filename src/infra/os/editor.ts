import { spawn } from 'node:child_process';
import path from 'node:path';
import { UserError } from '../../domain/errors.ts';
import type { EditorLauncher } from '../../domain/types.ts';

interface Launch {
  file: string;
  args: (dir: string, file: string) => string[];
}

const CODE_CLI: Launch = { file: 'code', args: (dir, file) => [dir, '--goto', file] };
const WINDOWS_CODE_EXE = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe');

const LAUNCHES: Partial<Record<NodeJS.Platform, Launch[]>> = {
  darwin: [CODE_CLI, { file: 'open', args: (dir, file) => ['-a', 'Visual Studio Code', dir, file] }],
  win32: [{ file: WINDOWS_CODE_EXE, args: CODE_CLI.args }],
  linux: [CODE_CLI],
};

function launch({ file, args }: Launch, dir: string, target: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args(dir, target), { detached: true, stdio: 'ignore' });
    child.once('spawn', () => {
      child.unref();
      resolve(true);
    });
    child.once('error', (err: NodeJS.ErrnoException) => (err.code === 'ENOENT' ? resolve(false) : reject(err)));
  });
}

export class NativeEditorLauncher implements EditorLauncher {
  async open(dir: string, file: string): Promise<void> {
    for (const candidate of LAUNCHES[process.platform] ?? []) {
      if (await launch(candidate, dir, file)) return;
    }
    throw new UserError('VS Code was not found. Install it, or add the `code` command to your PATH.');
  }
}
