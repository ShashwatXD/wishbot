import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { AppError, UserError } from '../../domain/errors.ts';
import type { FolderPicker } from '../../domain/types.ts';

const execFileP = promisify(execFile);
const TITLE = 'Choose a folder for your Wishbot apps';
const PICK_TIMEOUT_MS = 10 * 60_000;
const MAC_CANCELLED = '-128';

interface PickerCommand {
  file: string;
  args: string[];
}

const WINDOWS_SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }',
  '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
  `$dialog.Description = '${TITLE}'`,
  '$dialog.ShowNewFolderButton = $true',
  "if ($dialog.ShowDialog($owner) -eq 'OK') { $dialog.SelectedPath }",
].join('; ');

const COMMANDS: Partial<Record<NodeJS.Platform, PickerCommand>> = {
  darwin: {
    file: 'osascript',
    args: ['-e', 'activate', '-e', `POSIX path of (choose folder with prompt "${TITLE}")`],
  },
  win32: {
    file: 'powershell.exe',
    args: ['-NoProfile', '-STA', '-Command', WINDOWS_SCRIPT],
  },
  linux: {
    file: 'zenity',
    args: ['--file-selection', '--directory', `--title=${TITLE}`],
  },
};

export class NativeFolderPicker implements FolderPicker {
  async pick(): Promise<string | null> {
    const command = COMMANDS[process.platform];
    if (!command) throw new UserError('No native folder picker on this system. Type the path instead.');
    try {
      const { stdout } = await execFileP(command.file, command.args, { timeout: PICK_TIMEOUT_MS });
      const picked = stdout.trim();
      return picked ? stripTrailingSeparator(picked) : null;
    } catch (err) {
      const { code, stderr } = err as { code?: number | string; stderr?: string };
      if (code === 'ENOENT') throw new UserError(`${command.file} is not available. Type the path instead.`);
      if (process.platform !== 'darwin' || stderr?.includes(MAC_CANCELLED)) return null;
      throw new AppError(`Folder picker failed: ${stderr?.trim() || (err as Error).message}`);
    }
  }
}

function stripTrailingSeparator(p: string): string {
  return p.length > 1 && p.endsWith(path.sep) ? p.slice(0, -1) : p;
}
