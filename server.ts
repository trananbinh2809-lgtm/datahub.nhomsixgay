import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createViteServer } from 'vite';
import type { AuthedRequest } from './server/auth.ts';
import { initDatabase, pool, startAuthCleanupJob, stopAuthCleanupJob } from './server/db.ts';
import { securityHeaders } from './server/http.ts';
import { attachRealtime, closeRealtime, emitActorScopeChanged } from './server/realtime.ts';
import { registerAdminRoutes } from './server/routes/admin.ts';
import { registerAuthRoutes } from './server/routes/auth.ts';
import { registerFileRoutes } from './server/routes/files.ts';
import { registerHierarchyRoutes } from './server/routes/hierarchy.ts';
import { registerMessageRoutes } from './server/routes/messages.ts';
import { registerScoreRoutes } from './server/routes/scores.ts';
import { registerWorkspaceRoutes } from './server/routes/workspace.ts';
import { migrateLegacyDefaultPasswords } from './server/shared.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);
app.use(express.json({ limit: '2mb' }));

// API không bị cache; sau thao tác ghi thành công chỉ phát data:changed
// tới người dùng trong phạm vi liên quan (không broadcast toàn hệ thống).
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && !req.path.startsWith('/auth/') && !req.path.startsWith('/messages/')) {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        const parts = req.originalUrl.split('?')[0].split('/').filter(Boolean);
        const scope = parts[1] || parts[0] || 'data';
        void emitActorScopeChanged((req as AuthedRequest).user, scope);
      }
    });
  }
  next();
});

registerAuthRoutes(app);
registerHierarchyRoutes(app);
registerWorkspaceRoutes(app);
registerFileRoutes(app);
registerScoreRoutes(app);
registerMessageRoutes(app);
registerAdminRoutes(app);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'Lỗi máy chủ nội bộ.' });
  }
});

async function startServer() {
  await initDatabase();
  await migrateLegacyDefaultPasswords();
  startAuthCleanupJob();

  const PORT = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' || process.argv[1]?.endsWith('.mjs');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = createHttpServer(app);
  attachRealtime(httpServer);

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Đang dừng DATAHUB (${signal})...`);
    stopAuthCleanupJob();
    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    forceTimer.unref();
    void (async () => {
      await closeRealtime().catch(() => undefined);
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await pool.end().catch(() => undefined);
      process.exit(0);
    })();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DATAHUB running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
