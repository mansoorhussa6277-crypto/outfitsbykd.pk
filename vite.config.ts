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
      const entries = fs.readdirSync(srcDir);
      const webpBases = new Set(
        entries
          .filter((name) => name.toLowerCase().endsWith('.webp'))
          .map((name) => name.slice(0, -5).toLowerCase())
      );
      for (const entry of entries) {
        const lower = entry.toLowerCase();
        if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png')) {
          const base = entry.slice(0, entry.lastIndexOf('.')).toLowerCase();
          if (webpBases.has(base)) continue;
        }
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
            const normalized = id.replace(/\\/g, '/');
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (normalized.includes('/node_modules/@supabase/')) {
              return 'vendor-supabase';
            }
          },
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
