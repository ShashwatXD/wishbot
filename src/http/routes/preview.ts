import type http from 'node:http';
import path from 'node:path';
import { WORKING_REV } from '../../domain/types.ts';
import type { ProjectService } from '../../services/project/project.service.ts';
import { mimeType } from '../mime.ts';
import { send } from '../respond.ts';
import { PREVIEW_CSP } from '../security.ts';

const PREVIEW_ROUTE = new RegExp(`^/p/([A-Za-z0-9_-]+)/(${WORKING_REV}|[0-9a-f]{7,40})/(.*)$`);
const HEADERS = { 'content-security-policy': PREVIEW_CSP };

const escapeHtml = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function createPreviewRoute(projects: ProjectService) {
  return async function handlePreview(res: http.ServerResponse, route: string): Promise<void> {
    const match = PREVIEW_ROUTE.exec(route);
    if (!match) return send(res, 404, 'Not found', 'text/plain');
    const [, encodedDir = '', rev = WORKING_REV, rawPath = ''] = match;

    const dir = projects.resolveDir(Buffer.from(encodedDir, 'base64url').toString('utf8'));
    const rel = decodeURIComponent(rawPath) || 'index.html';
    const data = await projects.readFile(dir, rev, rel);
    if (data) return send(res, 200, data, mimeType(path.extname(rel)), HEADERS);
    if (rel !== 'index.html') return send(res, 404, 'Not found', 'text/plain', HEADERS);

    const files = await projects.listFiles(dir).catch(() => [] as string[]);
    const list = files.map((f) => `<li>${escapeHtml(f)}</li>`).join('') || '<li>(empty)</li>';
    const html =
      '<!DOCTYPE html><html><body style="font:14px system-ui;color:#555;padding:24px">' +
      `<p>No <code>index.html</code> to preview in this version.</p><p>Files:</p><ul>${list}</ul></body></html>`;
    return send(res, 200, html, mimeType('.html'), HEADERS);
  };
}
