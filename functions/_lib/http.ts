export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

export function corsHeaders(request?: Request): HeadersInit {
  const origin = request?.headers.get('origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    'Vary': 'Origin',
  };
  if (origin) {
    const reqHost = (request?.headers.get('x-forwarded-host') || request?.headers.get('host') || '').split(',')[0].trim();
    try {
      const parsed = new URL(origin);
      if (reqHost && parsed.host === reqHost) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Credentials'] = 'true';
      }
    } catch {
      // ignore invalid origin header
    }
  }
  return headers;
}

export function json(
  data: unknown,
  status = 200,
  extraHeaders: HeadersInit = {},
  request?: Request
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Cloudflare-CDN-Cache-Control': 'no-store',
    'Pragma': 'no-cache',
    'Expires': '0',
    ...corsHeaders(request),
  });
  new Headers(extraHeaders).forEach((v, k) => headers.set(k, v));
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorJson(message: string, status = 500, request?: Request): Response {
  return json({ error: message }, status, {}, request);
}

export function corsPreflight(request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function readJsonBody<T = Record<string, unknown>>(request: Request): Promise<T> {
  const text = await request.text();
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError('Invalid JSON request body.', 400);
  }
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildSetCookie(name: string, token: string, maxAgeSeconds = 60 * 60 * 24 * 7): string {
  return `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`;
}

export function buildClearCookie(name: string): string {
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
}

export function withErrorHandling<C extends { request: Request }>(
  handler: (ctx: C) => Promise<Response>
): (ctx: C) => Promise<Response> {
  return async (ctx: C) => {
    if (ctx.request.method === 'OPTIONS') {
      return corsPreflight(ctx.request);
    }
    try {
      return await handler(ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        return errorJson(err.message, err.status, ctx.request);
      }
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      return errorJson(message, 500, ctx.request);
    }
  };
}
