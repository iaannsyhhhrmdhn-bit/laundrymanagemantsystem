import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { app } from './server/app.js';
import { ensureDatabaseReady, getActiveDbDriver } from './server/db.js';

async function startServer() {
  await ensureDatabaseReady();

  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(
      `Laundry Management System server listening on http://0.0.0.0:${port} (db: ${getActiveDbDriver()})`
    );
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Gagal menjalankan server:', err);
    process.exit(1);
  });
}

export default app;
