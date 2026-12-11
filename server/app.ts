import express from 'express';
import { initSupabaseConnection } from './supabase.ts';
import { authAndAdminRouter } from './routes/authAndAdmin.ts';
import { correspondenceRouter } from './routes/correspondence.ts';

export function createApiApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  // Ensure Supabase connection is initialized once before handling API requests (critical for Vercel cold starts)
  app.use('/api', async (_req, _res, next) => {
    try {
      await initSupabaseConnection();
    } catch (err) {
      console.error('Init Supabase middleware error:', err);
    }
    next();
  });

  // API routes
  app.use('/api', authAndAdminRouter);
  app.use('/api', correspondenceRouter);

  // Return JSON 404 for unmatched API endpoints instead of SPA HTML fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Express error handler for multer / JSON parse errors
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error('Server error:', err);
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
      res.status(400).json({ error: message });
    }
  );

  return app;
}
