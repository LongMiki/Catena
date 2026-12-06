import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

function appShellWorker(): import('vite').Plugin {
  return {
    name: 'catena-app-shell',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const publicFiles = ['manifest.webmanifest', 'icons/catena-192.png', 'icons/catena-512.png'];
        const template = readFileSync(new URL('./src/pwa/service-worker.js', import.meta.url), 'utf8');
        const version = createHash('sha256').update(template);
        for (const file of publicFiles) version.update(readFileSync(new URL(`./public/${file}`, import.meta.url)));
        for (const [path, entry] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
          version.update(path).update(entry.type === 'chunk' ? entry.code : entry.source);
        }
        const precache = [...new Set(['index.html', ...publicFiles, ...Object.keys(bundle)])];
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: template.replace('__CACHE_VERSION__', version.digest('hex').slice(0, 16))
            .replace('/*__PRECACHE__*/ []', JSON.stringify(precache))
        });
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), appShellWorker()],
  define: {
    // Stamped into the bundle so a stale service-worker cache is obvious: the
    // header shows which build the browser is actually running.
    __APP_BUILD__: JSON.stringify(
      `v${JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version}·${Date.now().toString(36).slice(-5)}`
    )
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-runtime': ['react', 'react-dom', 'react-dom/client'],
          'canvas-runtime': ['@xyflow/react'],
          'local-storage': ['dexie', 'fflate']
        }
      }
    }
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
    globals: true
  }
});
