import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Copies src/assets/images into dist/src/assets/images during production build
 * so runtime string URLs like /src/assets/images/*.png work on Cloudflare Pages.
 */
function copyShowcaseAssetsPlugin(): Plugin {
  return {
    name: 'copy-showcase-assets',
    apply: 'build',
    closeBundle() {
      const srcDir = path.resolve(import.meta.dirname, 'src/assets/images');
      const outDir = path.resolve(import.meta.dirname, 'dist/src/assets/images');
      if (!fs.existsSync(srcDir)) return;
      fs.mkdirSync(outDir, { recursive: true });
      for (const entry of fs.readdirSync(srcDir)) {
        const from = path.join(srcDir, entry);
        const to = path.join(outDir, entry);
        if (fs.statSync(from).isFile()) {
          fs.copyFileSync(from, to);
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      copyShowcaseAssetsPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: 'es2020',
      cssCodeSplit: true,
      outDir: 'dist',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/three')) {
              return 'vendor-three';
            }
          },
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
