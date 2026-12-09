import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../server/app';
import { ensureDatabaseReady } from '../server/db';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await ensureDatabaseReady();
  } catch (err) {
    console.error('Failed to initialize database in serverless handler:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Layanan database sedang tidak tersedia. Silakan coba lagi.' }));
    return;
  }

  return new Promise<void>((resolve) => {
    res.on('finish', resolve);
    res.on('close', resolve);
    app(req as never, res as never, () => {
      if (!res.headersSent) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Endpoint API tidak ditemukan.' }));
      }
      resolve();
    });
  });
}
