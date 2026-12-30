import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { notionRouter } from './server/routes/notion.ts';
import {
  createRateLimiter,
  requireSameOriginMutations,
} from './server/middleware/security.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers compatible with iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Official Notion backend proxy routes (NOTION_TOKEN strictly server-side; CSRF & rate limiting enforced)
  app.use(
    '/api/notion',
    createRateLimiter({ windowMs: 60_000, max: 120 }),
    requireSameOriginMutations,
    notionRouter
  );

  // Never let unknown API paths fall through to index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Route API introuvable.', code: 'not_found' });
  });

  app.use((err: { type?: string }, _req: Request, res: Response, next: (err?: unknown) => void) => {
    if (err?.type === 'entity.too.large') {
      res.status(413).json({
        error: 'Requête trop volumineuse (limite 1 Mo).',
        code: 'payload_too_large',
      });
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: 'Format JSON invalide.',
        code: 'invalid_json',
      });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // HMR and WebSocket are disabled in this preview runtime; keep Vite client
    // helpers (updateStyle, removeStyle, createHotContext) without opening a
    // failing WebSocket to port 24678.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in preview middleware mode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build introuvable. Lancez npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Knowledge Universe server listening on http://localhost:${PORT}`);
  });
}

// Allow importing createApp() inside automated tests without binding port 3000
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start Knowledge Universe server:', err);
    process.exit(1);
  });
}
