// AI Studio environment constraint: HMR is disabled.
process.env.DISABLE_HMR = 'true';

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import app from './server/apiApp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number(process.env.PORT) || 3000;

async function startServer() {
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const disableHmrSocketPlugin = {
      name: 'archtech:disable-hmr-websocket',
      enforce: 'post' as const,
      transform(code: string, id: string) {
        const cleanId = id.split('?')[0].replace(/\\/g, '/');
        if (!cleanId.endsWith('/vite/dist/client/client.mjs')) return null;

        const patched = code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          `const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });`
        );
        return patched === code ? null : { code: patched, map: null };
      }
    };
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false
      },
      plugins: [disableHmrSocketPlugin],
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }
}

startServer();
