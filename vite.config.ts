import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const BUILD_ID =
  process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 12) ||
  process.env.CF_PAGES_COMMIT_SHA?.slice(0, 12) ||
  process.env.GITHUB_SHA?.slice(0, 12) ||
  `b${Date.now().toString(36)}`;

/**
 * Stamps every production build with a unique version ID so browsers and Cloudflare
 * immediately detect new pushes, bust stale local caches, and serve fresh unhashed images.
 */
function buildVersionPlugin(): Plugin {
  return {
    name: 'obkd-build-version',
    transformIndexHtml(html) {
      const marker = `<meta name="app-build" content="${BUILD_ID}" />\n    <script>window.__OBKD_BUILD_ID__=${JSON.stringify(BUILD_ID)};</script>`;
      if (html.includes('</head>')) {
        return html.replace('</head>', `    ${marker}\n  </head>`);
      }
      return html;
    },
    closeBundle() {
      const outDir = path.resolve(import.meta.dirname, 'dist');
      if (!fs.existsSync(outDir)) return;
      fs.writeFileSync(
        path.join(outDir, 'version.json'),
        JSON.stringify({ buildId: BUILD_ID, builtAt: new Date().toISOString() }),
        'utf-8'
      );
    },
  };
}

/**
 * Copies src/assets/images into dist/src/assets/images during production build
 * while excluding legacy JPG/PNG files that already have compressed WebP replacements.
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
    define: {
      __OBKD_BUILD_ID__: JSON.stringify(BUILD_ID),
    },
    plugins: [
      react(),
      tailwindcss(),
      buildVersionPlugin(),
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
