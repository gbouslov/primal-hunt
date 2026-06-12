// Throwaway build config for the fauna-aaa verifier ONLY. Adds fauna.html as a
// second build input so we can serve a STATIC bundle (no HMR reload mid-capture).
// Does not touch the shipping vite.config.ts. Run via fauna-aaa-verify.ts.
import { defineConfig } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

export default defineConfig({
  build: {
    outDir: 'dist-fauna',
    chunkSizeWarningLimit: 4096,
    rolldownOptions: {
      input: {
        index: resolve(root, 'index.html'),
        fauna: resolve(root, 'fauna.html'),
      },
    },
  },
});
