import { defineConfig } from 'vite';

export default defineConfig({
  // No plugins needed for prototype
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
  server: {
    port: 5173,
  },
});
