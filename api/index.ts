import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../server/app.js';
import { ensureDatabaseReady } from '../server/db.js';

function restoreOriginalApiUrl(req: IncomingMessage): void {
  const rawUrl = req.url || '/';
  // Handle Vercel rewrite forwarding original subpath via query parameter (?__path=...)
  if (rawUrl.startsWith('/api/index')) {
    const parsed = new URL(rawUrl, 'http://localhost');
    const capturedParts = parsed.searchParams.getAll('__path');
    if (capturedParts.length > 0) {
      parsed.searchParams.delete('__path');
      const restQuery = parsed.searchParams.toString();
      const normalized = capturedParts.join('/').replace(/^\/+/, '');
      req.url = `/api/${normalized}${restQuery ? `?${restQuery}` : ''}`;
    }
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    restoreOriginalApiUrl(req);
    await ensureDatabaseReady();
  } catch (err) {
    console.error('Failed to initialize database in serverless handler:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: 'Layanan database server sedang tidak tersedia. Silakan coba beberapa saat lagi.',
      })
    );
    return;
  }

  return new Promise<void>((resolve) => {
    const done = () => resolve();
    res.once('finish', done);
    res.once('close', done);
    try {
      app(req as never, res as never, (err?: unknown) => {
        if (err) {
          console.error('Express serverless error:', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Terjadi kesalahan internal pada server.' }));
          }
          resolve();
          return;
        }
        if (!res.headersSent) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Endpoint API tidak ditemukan.' }));
        }
        resolve();
      });
    } catch (err) {
      console.error('Synchronous Express serverless error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Terjadi kesalahan internal pada server.' }));
      }
      resolve();
    }
  });
}
