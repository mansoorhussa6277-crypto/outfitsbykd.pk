import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createServer as createViteServer } from 'vite';
import worker from './worker/index';
import type { Env } from './functions/_lib/types';

const ROOT_DIR = process.cwd();

function loadEnvFile(filename: string): void {
  const fullPath = path.join(ROOT_DIR, filename);
  if (!fs.existsSync(fullPath)) return;
  const content = fs.readFileSync(fullPath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && (process.env[key] === undefined || process.env[key] === '')) {
      process.env[key] = val;
    }
  }
}

loadEnvFile('.env');
loadEnvFile('.env.local');
loadEnvFile('.dev.vars');

function buildWorkerEnv(): Env {
  return {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    SUPABASE_SERVICE_KEY: process.env.SUPABASE_SERVICE_KEY,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ADMIN_PASSCODE: process.env.ADMIN_PASSCODE,
    APP_URL: process.env.APP_URL,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    MY_GEMINI_KEY: process.env.MY_GEMINI_KEY,
    GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
    GOOGLE_GENAI_API_KEY: process.env.GOOGLE_GENAI_API_KEY,
    AI_MONTHLY_BUDGET_USD: process.env.AI_MONTHLY_BUDGET_USD,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_REPLY_TO: process.env.EMAIL_REPLY_TO,
  };
}

async function readRawBody(req: express.Request): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;
  const host = '0.0.0.0';

  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Mount Cloudflare Worker API routes via Web Standard Request/Response
  app.use('/api', async (req, res) => {
    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${port}`)
        .split(',')[0]
        .trim();
      const fullUrl = new URL(req.originalUrl, `${proto}://${reqHost}`);

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }

      const method = (req.method || 'GET').toUpperCase();
      let body: BodyInit | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const raw = await readRawBody(req);
        if (raw.length > 0) {
          body = new Uint8Array(raw);
        }
      }

      const webReq = new Request(fullUrl.toString(), {
        method,
        headers,
        body,
      });

      const executionCtx = {
        waitUntil: (promise: Promise<unknown>) => {
          promise.catch((err) => console.warn('[api:waitUntil]', err));
        },
        passThroughOnException: () => {},
      };

      const webRes = await worker.fetch(webReq, buildWorkerEnv(), executionCtx);

      res.status(webRes.status);
      const setCookies =
        typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') return;
        res.setHeader(key, value);
      });
      if (setCookies.length > 0) {
        res.setHeader('set-cookie', setCookies);
      }

      if (!webRes.body || method === 'HEAD') {
        res.end();
        return;
      }

      Readable.fromWeb(webRes.body as any).pipe(res);
    } catch (err: any) {
      const message = err?.message || 'Unexpected server error.';
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    }
  });

  // Serve live XML sitemap via Worker in both dev and production
  app.get('/sitemap.xml', async (req, res) => {
    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${port}`)
        .split(',')[0]
        .trim();
      const fullUrl = new URL(req.originalUrl, `${proto}://${reqHost}`);
      const webReq = new Request(fullUrl.toString(), { method: req.method });
      const webRes = await worker.fetch(webReq, buildWorkerEnv(), {
        waitUntil: (promise: Promise<unknown>) => {
          promise.catch((err) => console.warn('[sitemap:waitUntil]', err));
        },
        passThroughOnException: () => {},
      });
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      if (!webRes.body) {
        res.end();
        return;
      }
      Readable.fromWeb(webRes.body as any).pipe(res);
    } catch (err: any) {
      res.status(500).send(err?.message || 'Unable to generate sitemap.');
    }
  });

  if (isProd) {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: 0,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('version.json')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (/[\\/]src[\\/]assets[\\/]|[\\/]images[\\/]/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          } else if (/[\\/]assets[\\/]/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    app.use(async (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const indexPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        return res.status(404).send('Production build not found. Run npm run build first.');
      }

      const isAdminPath = req.path === '/admin' || req.path.startsWith('/admin/');
      const hasFileExt = /\.[a-z0-9]{1,8}$/i.test(req.path) && req.path !== '/index.html';
      if (!isAdminPath && !hasFileExt) {
        try {
          const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
          const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${port}`)
            .split(',')[0]
            .trim();
          const fullUrl = new URL(req.originalUrl, `${proto}://${reqHost}`);
          const webReq = new Request(fullUrl.toString(), { method: req.method });
          const workerEnv: Env = {
            ...buildWorkerEnv(),
            ASSETS: {
              fetch: async () =>
                new Response(fs.readFileSync(indexPath, 'utf-8'), {
                  status: 200,
                  headers: { 'Content-Type': 'text/html; charset=utf-8' },
                }),
            },
          };
          const executionCtx = {
            waitUntil: (promise: Promise<unknown>) => {
              promise.catch((err) => console.warn('[ssr:waitUntil]', err));
            },
            passThroughOnException: () => {},
          };
          const webRes = await worker.fetch(webReq, workerEnv, executionCtx);
          res.status(webRes.status);
          webRes.headers.forEach((value, key) => res.setHeader(key, value));
          if (!webRes.body || req.method === 'HEAD') {
            res.end();
            return;
          }
          Readable.fromWeb(webRes.body as any).pipe(res);
          return;
        } catch (err) {
          console.warn('[ssr:fallback]', err);
        }
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      return res.sendFile(indexPath);
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, host, () => {
    console.log(`Server listening on http://${host}:${port} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
