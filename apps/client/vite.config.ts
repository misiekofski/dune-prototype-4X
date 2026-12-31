import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// One version for the whole game, kept in the root package.json; release notes live in CHANGELOG.md.
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: './', // works under any path on the VPS
  build: { chunkSizeWarningLimit: 1000 }, // Three.js alone is ~600 kB
  define: { __APP_VERSION__: JSON.stringify(version) },
});
