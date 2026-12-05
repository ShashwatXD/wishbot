import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Check } from './checks.ts';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9444;
const SETTLE_MS = 1200;
const MAX_CLICKS = 15;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const SANDBOX = `(() => {
  const blocked = (name) => ({ get() { throw new DOMException(name + ' is blocked in the sandbox', 'SecurityError'); }, configurable: true });
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, name, blocked(name));
  Object.defineProperty(Document.prototype, 'cookie', blocked('cookie'));
  window.fetch = () => Promise.reject(new TypeError('network blocked'));
  window.alert = window.confirm = window.prompt = () => null;
  window.open = () => null;
})();`;

type Send = (method: string, params?: object) => Promise<any>;

export class Browser {
  private chrome: ChildProcess | null = null;

  static available(): boolean {
    return fs.existsSync(CHROME);
  }

  async start(): Promise<void> {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wishbot-eval-chrome-'));
    this.chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
    for (let i = 0; i < 50; i++) {
      if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('Chrome did not start');
  }

  stop(): void {
    this.chrome?.kill();
  }

  async run(dir: string): Promise<Check[]> {
    const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const sock = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r) => sock.addEventListener('open', r));
    const errors: string[] = [];
    let id = 0;
    const pending = new Map<number, (v: any) => void>();
    sock.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id) pending.get(m.id)?.(m.result);
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(' ')}`);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`.trim());
    });
    const send: Send = (method, params = {}) => new Promise((resolve) => {
      const my = ++id;
      pending.set(my, resolve);
      sock.send(JSON.stringify({ id: my, method, params }));
    });
    const evaluate = async (expression: string) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const load = async (size: { width: number; height: number }, mobile: boolean) => {
      await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile });
      await send('Page.navigate', { url: pathToFileURL(path.join(dir, 'index.html')).href });
      await new Promise((r) => setTimeout(r, SETTLE_MS));
    };
    try {
      await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Log.enable')]);
      await send('Page.addScriptToEvaluateOnNewDocument', { source: SANDBOX });

      await load(DESKTOP, false);
      const loadErrors = errors.splice(0);
      const text: number = await evaluate('document.body?.innerText.trim().length ?? 0');
      const controls: number = await evaluate('document.querySelectorAll("button, input, select, textarea").length');
      const clicked: number = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].filter(x => x.offsetParent).slice(0, ${MAX_CLICKS}); b.forEach(x => x.click()); return b.length; })()`);
      await new Promise((r) => setTimeout(r, 300));
      const clickErrors = errors.splice(0);

      await load(PHONE, true);
      errors.splice(0);
      const overflow: number = await evaluate('document.documentElement.scrollWidth - innerWidth');

      const result = (name: string, ok: boolean, detail?: string, soft = false): Check => ({ name, status: ok ? 'pass' : soft ? 'warn' : 'fail', ...(!ok && detail && { detail }) });
      return [
        result('runs without errors', loadErrors.length === 0, loadErrors.slice(0, 3).join(' | ')),
        result('renders content', text > 0 && controls > 0, `${text} chars, ${controls} controls`),
        result(`clicking ${clicked} buttons throws nothing`, clickErrors.length === 0, clickErrors.slice(0, 3).join(' | ')),
        result('no sideways scroll at 390px', overflow <= 1, `${overflow}px wider than the screen`, true),
      ];
    } finally {
      sock.close();
      await fetch(`http://127.0.0.1:${PORT}/json/close/${tab.id}`).catch(() => undefined);
    }
  }
}
