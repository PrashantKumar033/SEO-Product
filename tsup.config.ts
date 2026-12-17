import { defineConfig } from 'tsup';
export default defineConfig({
  entry: { 'api/src/main': 'apps/api/src/main.ts', 'worker/src/main': 'apps/worker/src/main.ts' },
  format: ['esm'], platform: 'node', target: 'node24', outDir: 'dist', splitting: false, sourcemap: true,
  esbuildOptions(options) { options.packages = 'external'; }
});
