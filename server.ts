import express from 'express';
import http from 'http';
import path from 'path';
import dotenv from 'dotenv';
import { adminRouter } from './src/server/routes-admin.ts';
import { sessionsRouter } from './src/server/routes-sessions.ts';
import { leaveReportsRouter } from './src/server/routes-leave-reports.ts';

dotenv.config();

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '3mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'AttendFlow' });
  });

  app.use('/api', adminRouter);
  app.use('/api', sessionsRouter);
  app.use('/api', leaveReportsRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`AttendFlow server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AttendFlow server:', err);
  process.exit(1);
});
