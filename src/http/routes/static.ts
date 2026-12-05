import fs from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { mimeType } from '../mime.ts';
import { send } from '../respond.ts';
import { BUILDER_CSP } from '../security.ts';

const ASSET = /^\/(?:js\/(?:[\w-]+\/)*[\w-]+\.js|css\/(?:[\w-]+\/)?[\w-]+\.css)$/;
const PAGES: Record<string, string> = { '/': 'index.html', '/settings': 'settings.html' };
const HEADERS = { 'content-security-policy': BUILDER_CSP, 'x-frame-options': 'DENY' };

export function createStaticRoute(publicDir: string) {
  return async function handleStatic(res: http.ServerResponse, route: string): Promise<boolean> {
    const file = PAGES[route] ?? (ASSET.test(route) ? route.slice(1) : null);
    if (!file) return false;
    const data = await fs.readFile(path.join(publicDir, file)).catch(() => null);
    if (!data) return false;
    send(res, 200, data, mimeType(path.extname(file)), HEADERS);
    return true;
  };
}
