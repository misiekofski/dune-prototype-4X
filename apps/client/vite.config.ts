import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // works under any path on the VPS
  build: { chunkSizeWarningLimit: 2000 }, // Phaser alone is ~1.2 MB
});
