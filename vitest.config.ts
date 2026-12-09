import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@evariste/ui-core': path.resolve(__dirname, 'packages/ui-core/src'),
    },
    dedupe: ['react', 'react-dom', 'react-router-dom', 'reactflow', 'lucide-react'],
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
  },
});
