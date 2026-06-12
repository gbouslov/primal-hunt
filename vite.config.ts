import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

const serveStaticHtmlRoutes = () => {
  const serveDaily = (req: { url?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body: string) => void }, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== '/daily' && path !== '/daily/') { next(); return; }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(readFileSync(resolve(root, 'public/daily/index.html'), 'utf8'));
  };
  return {
    name: 'primal-static-html-routes',
    configureServer(server: { middlewares: { use: (fn: typeof serveDaily) => void } }) {
      server.middlewares.use(serveDaily);
    },
    configurePreviewServer(server: { middlewares: { use: (fn: typeof serveDaily) => void } }) {
      server.middlewares.use(serveDaily);
    },
  };
};

// Chunking strategy (see INTEGRATION-SHELL.md):
// - ez-tree ships ~3.97MB of base64 bark/leaf textures in ONE module — isolate it
//   so the main entry stays small. It goes fully lazy once vegetation.ts switches
//   to a dynamic import of ./trees (diff in INTEGRATION-SHELL.md §3).
// - three / postfx / trystero split so app-code changes don't bust vendor caches.
// - Dev pages (mammoth/caveman/fauna/avatar/morph/audio/world2.html) are dev-only:
//   `vite build` input is index.html alone; the dev server serves them directly.
export default defineConfig({
  plugins: [serveStaticHtmlRoutes()],
  build: {
    chunkSizeWarningLimit: 1536, // rubric: main chunk ≤1.5MB gz; warn near it
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Order matters: groups also capture their dependencies, so `three`
          // must come FIRST or the ez-tree group swallows three's core (~650KB).
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'ez-tree', test: /node_modules[\\/]@dgreenheck[\\/]ez-tree[\\/]/ },
            { name: 'postfx', test: /node_modules[\\/](postprocessing|n8ao)[\\/]/ },
            { name: 'trystero', test: /node_modules[\\/]trystero[\\/]/ },
          ],
        },
      },
    },
  },
});
