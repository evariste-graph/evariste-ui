import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_TARGET || 'http://localhost:8080';
  return {
    plugins: [react()],
    base: '/app/',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        '@evariste/ui-core': path.resolve(__dirname, 'packages/ui-core/src'),
      },
      dedupe: ['react', 'react-dom', 'react-router-dom', 'reactflow', 'lucide-react'],
    },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/user': { target: apiTarget, ws: true },
        '/v1': { target: apiTarget, ws: true },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (
              id.includes('react-markdown') ||
              id.includes('remark') ||
              id.includes('rehype') ||
              id.includes('micromark') ||
              id.includes('mdast') ||
              id.includes('unist') ||
              id.includes('hast')
            ) {
              return 'vendor-markdown';
            }
            if (
              id.includes('react-router') ||
              id.includes('react-dom') ||
              id.includes('/react/') ||
              id.includes('scheduler')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
  };
});
