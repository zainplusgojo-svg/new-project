import 'dotenv/config';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeUrlFrameSupport } from './server/urlCheck.ts';
import { buildStoreZip } from './src/lib/zipBuilder.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/probe-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    if (!rawUrl.trim()) {
      res.status(400).json({ error: 'URL is required.' });
      return;
    }
    try {
      const report = await probeUrlFrameSupport(rawUrl);
      res.json(report);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid URL.',
      });
    }
  });

  app.get('/api/download-extension', async (_req, res) => {
    const extDir = path.resolve(__dirname, 'extension');
    const files = ['manifest.json', 'bridge.js', 'background.js', 'README.txt'];

    try {
      const fileEntries = await Promise.all(
        files.map(async (fileName) => {
          const filePath = path.join(extDir, fileName);
          const content = await fs.readFile(filePath);
          return {
            name: fileName,
            content: new Uint8Array(content),
          };
        }),
      );

      const zipBytes = buildStoreZip(fileEntries);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="promptbridge-extension.zip"',
      );
      res.send(Buffer.from(zipBytes));
    } catch {
      res.status(500).json({ error: 'Failed to package extension archive.' });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`PromptBridge server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PromptBridge server:', err);
  process.exit(1);
});
