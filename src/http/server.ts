import http from 'node:http';
import type { Config } from '../config.ts';
import { AppError } from '../domain/errors.ts';
import { send, sendJson } from './respond.ts';
import { createApiRoutes, type ApiDeps } from './routes/api.ts';
import { createPreviewRoute } from './routes/preview.ts';
import { createStaticRoute } from './routes/static.ts';
import { isAllowedHost } from './security.ts';

export function createHttpServer(config: Config, deps: ApiDeps): http.Server {
  const handleApi = createApiRoutes(deps);
  const handlePreview = createPreviewRoute(deps.projects);
  const handleStatic = createStaticRoute(config.publicDir);

  return http.createServer(async (req, res) => {
    try {
      if (!isAllowedHost(req, config.port)) return send(res, 403, 'Forbidden host', 'text/plain');
      const route = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (route.startsWith('/api/')) return await handleApi(req, res, route);
      if (req.method !== 'GET') return send(res, 405, 'Method not allowed', 'text/plain');
      if (route.startsWith('/p/')) return await handlePreview(res, route);
      if (await handleStatic(res, route)) return;
      send(res, 404, 'Not found', 'text/plain');
    } catch (err) {
      const status = err instanceof AppError ? err.status : 500;
      if (status === 500) console.error('[http]', err);
      if (res.headersSent) return void res.end();
      sendJson(res, status, { error: status === 500 ? 'Internal error.' : (err as Error).message });
    }
  });
}
