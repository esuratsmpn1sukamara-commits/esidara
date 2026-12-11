import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { initDatabase } from './server/db.ts';
import { initSupabaseConnection } from './server/supabase.ts';
import { authAndAdminRouter } from './server/routes/authAndAdmin.ts';
import { correspondenceRouter } from './server/routes/correspondence.ts';

initDatabase();

async function startServer() {
  await initSupabaseConnection();
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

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

  // Serve static public emblems in both dev & prod
  const publicDir = path.resolve(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`E-SIDARA SMPN 1 Sukamara running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
