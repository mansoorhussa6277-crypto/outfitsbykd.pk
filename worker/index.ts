import { hydrateProducts } from '../functions/_lib/catalog';
import { corsPreflight, errorJson } from '../functions/_lib/http';
import { SEED_COLLECTIONS, SEED_PRODUCTS } from '../functions/_lib/seed';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../functions/_lib/supabase';
import type { Env, PagesContext } from '../functions/_lib/types';

import { onRequest as accountHandler } from '../functions/api/account/[[path]]';
import { onRequest as adminHandler } from '../functions/api/admin/[[path]]';
import { onRequestPost as authForgotPassword } from '../functions/api/auth/forgot-password';
import { onRequestPost as authLogin } from '../functions/api/auth/login';
import { onRequestPost as authLogout } from '../functions/api/auth/logout';
import { onRequestPost as authOauth } from '../functions/api/auth/oauth';
import { onRequestPost as authSignup } from '../functions/api/auth/signup';
import { onRequestPost as backInStock } from '../functions/api/back-in-stock';
import { onRequestGet as blogList } from '../functions/api/blog/index';
import { onRequestGet as blogDetail } from '../functions/api/blog/[slug]';
import { onRequestGet as bootstrap } from '../functions/api/bootstrap';
import { onRequestPost as cartSync } from '../functions/api/cart/sync';
import { onRequestPost as cartVerify } from '../functions/api/cart/verify';
import { onRequestPost as checkout } from '../functions/api/checkout';
import { onRequestGet as collectionDetail } from '../functions/api/collections/[slug]';
import { onRequestPost as contact } from '../functions/api/contact';
import { onRequestPost as discountValidate } from '../functions/api/discounts/validate';
import { onRequest as healthz } from '../functions/api/healthz';
import { onRequestGet as home } from '../functions/api/home';
import { onRequestPost as newsletter } from '../functions/api/newsletter';
import { onRequestGet as orderPayment } from '../functions/api/orders/[orderNumber]/payment';
import { onRequestPost as orderPaymentProof } from '../functions/api/orders/[orderNumber]/payment-proof';
import { onRequestPost as orderTrack } from '../functions/api/orders/track';
import { onRequestGet as pageDetail } from '../functions/api/pages/[slug]';
import { onRequestGet as productDetail } from '../functions/api/products/[slug]';
import { onRequestPost as returns } from '../functions/api/returns';
import { onRequestPost as reviews } from '../functions/api/reviews';
import { onRequestGet as search } from '../functions/api/search';
import { onRequestGet as showcase } from '../functions/api/showcase';
import { onRequestPost as visit } from '../functions/api/visit';

type AnyHandler = (ctx: PagesContext<any>) => Promise<Response> | Response;

interface WorkerExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void;
  passThroughOnException?: () => void;
}

function makeCtx<P extends Record<string, string | string[]>>(
  request: Request,
  env: Env,
  executionCtx: WorkerExecutionContext,
  params: P
): PagesContext<P> {
  return {
    request,
    env,
    params,
    waitUntil: (promise) => executionCtx.waitUntil(promise),
    next: () => (env.ASSETS ? env.ASSETS.fetch(request) : Promise.resolve(errorJson('Not found', 404, request))),
    data: {},
  };
}

function dispatch(
  handler: AnyHandler,
  request: Request,
  env: Env,
  executionCtx: WorkerExecutionContext,
  params: Record<string, string | string[]> = {}
): Promise<Response> {
  return Promise.resolve(handler(makeCtx(request, env, executionCtx, params)));
}

function routeApi(
  request: Request,
  pathname: string,
  env: Env,
  executionCtx: WorkerExecutionContext
): Promise<Response> | null {
  const method = request.method.toUpperCase();
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  if (method === 'OPTIONS') {
    return Promise.resolve(corsPreflight(request));
  }

  // Exact routes
  if (clean === '/api/healthz') return dispatch(healthz, request, env, executionCtx);
  if (clean === '/api/bootstrap' && method === 'GET') return dispatch(bootstrap, request, env, executionCtx);
  if (clean === '/api/home' && method === 'GET') return dispatch(home, request, env, executionCtx);
  if (clean === '/api/showcase' && method === 'GET') return dispatch(showcase, request, env, executionCtx);
  if (clean === '/api/search' && method === 'GET') return dispatch(search, request, env, executionCtx);
  if (clean === '/api/checkout' && method === 'POST') return dispatch(checkout, request, env, executionCtx);
  if (clean === '/api/cart/sync' && method === 'POST') return dispatch(cartSync, request, env, executionCtx);
  if (clean === '/api/cart/verify' && method === 'POST') return dispatch(cartVerify, request, env, executionCtx);
  if (clean === '/api/discounts/validate' && method === 'POST') return dispatch(discountValidate, request, env, executionCtx);
  if (clean === '/api/auth/login' && method === 'POST') return dispatch(authLogin, request, env, executionCtx);
  if (clean === '/api/auth/signup' && method === 'POST') return dispatch(authSignup, request, env, executionCtx);
  if (clean === '/api/auth/logout' && method === 'POST') return dispatch(authLogout, request, env, executionCtx);
  if (clean === '/api/auth/oauth' && method === 'POST') return dispatch(authOauth, request, env, executionCtx);
  if (clean === '/api/auth/forgot-password' && method === 'POST') return dispatch(authForgotPassword, request, env, executionCtx);
  if (clean === '/api/orders/track' && method === 'POST') return dispatch(orderTrack, request, env, executionCtx);
  if (clean === '/api/blog' && method === 'GET') return dispatch(blogList, request, env, executionCtx);
  if (clean === '/api/newsletter' && method === 'POST') return dispatch(newsletter, request, env, executionCtx);
  if (clean === '/api/contact' && method === 'POST') return dispatch(contact, request, env, executionCtx);
  if (clean === '/api/reviews' && method === 'POST') return dispatch(reviews, request, env, executionCtx);
  if (clean === '/api/returns' && method === 'POST') return dispatch(returns, request, env, executionCtx);
  if (clean === '/api/back-in-stock' && method === 'POST') return dispatch(backInStock, request, env, executionCtx);
  if (clean === '/api/visit' && method === 'POST') return dispatch(visit, request, env, executionCtx);

  // Catch-all routes
  if (clean === '/api/account' || clean.startsWith('/api/account/')) {
    const rest = clean.slice('/api/account'.length).replace(/^\/+/, '');
    const path = rest ? rest.split('/').map(decodeURIComponent) : [];
    return dispatch(accountHandler, request, env, executionCtx, { path });
  }
  if (clean === '/api/admin' || clean.startsWith('/api/admin/')) {
    const rest = clean.slice('/api/admin'.length).replace(/^\/+/, '');
    const path = rest ? rest.split('/').map(decodeURIComponent) : [];
    return dispatch(adminHandler, request, env, executionCtx, { path });
  }

  // Dynamic routes
  const orderProofMatch = clean.match(/^\/api\/orders\/([^/]+)\/payment-proof$/);
  if (orderProofMatch && method === 'POST') {
    return dispatch(orderPaymentProof, request, env, executionCtx, {
      orderNumber: decodeURIComponent(orderProofMatch[1]),
    });
  }
  const orderPayMatch = clean.match(/^\/api\/orders\/([^/]+)\/payment$/);
  if (orderPayMatch && method === 'GET') {
    return dispatch(orderPayment, request, env, executionCtx, {
      orderNumber: decodeURIComponent(orderPayMatch[1]),
    });
  }
  const collectionMatch = clean.match(/^\/api\/collections\/([^/]+)$/);
  if (collectionMatch && method === 'GET') {
    return dispatch(collectionDetail, request, env, executionCtx, {
      slug: decodeURIComponent(collectionMatch[1]),
    });
  }
  const productMatch = clean.match(/^\/api\/products\/([^/]+)$/);
  if (productMatch && method === 'GET') {
    return dispatch(productDetail, request, env, executionCtx, {
      slug: decodeURIComponent(productMatch[1]),
    });
  }
  const blogMatch = clean.match(/^\/api\/blog\/([^/]+)$/);
  if (blogMatch && method === 'GET') {
    return dispatch(blogDetail, request, env, executionCtx, {
      slug: decodeURIComponent(blogMatch[1]),
    });
  }
  const pageMatch = clean.match(/^\/api\/pages\/([^/]+)$/);
  if (pageMatch && method === 'GET') {
    return dispatch(pageDetail, request, env, executionCtx, {
      slug: decodeURIComponent(pageMatch[1]),
    });
  }

  return Promise.resolve(errorJson(`API route not found: ${method} ${clean}`, 404, request));
}

interface ProductOgMeta {
  title: string;
  description: string;
  image: string | null;
  url: string;
  price: number | null;
  currency: string;
  availability: 'in stock' | 'out of stock';
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripPlainText(value: string, maxLen = 200): string {
  const cleaned = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function isLocalHostname(hostname: string): boolean {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '[::1]' || h.endsWith('.local');
}

function isClientHttps(request: Request, url: URL): boolean {
  if (url.protocol === 'https:') return true;
  const xfProto = String(request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (xfProto === 'https') return true;
  const cfVisitor = String(request.headers.get('cf-visitor') || '').toLowerCase();
  if (cfVisitor.includes('"scheme":"https"') || cfVisitor.includes('"scheme": "https"')) return true;
  return false;
}

function applyHttpsSecurityHeaders(headers: Headers, isLocal: boolean): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!isLocal) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    headers.set('Content-Security-Policy', 'upgrade-insecure-requests');
  }
}

function applyNoStoreHeaders(headers: Headers): void {
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');
  headers.delete('etag');
  headers.delete('last-modified');
}

function resolveSafeOrigin(request: Request, env: Env): string {
  const configured = String(env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        if (!isLocalHostname(parsed.hostname) && parsed.protocol === 'http:') {
          parsed.protocol = 'https:';
        }
        return parsed.origin;
      }
    } catch {
      // Fall back to request origin
    }
  }
  const reqUrl = new URL(request.url);
  if (!isLocalHostname(reqUrl.hostname) && reqUrl.protocol === 'http:') {
    reqUrl.protocol = 'https:';
  }
  return reqUrl.origin;
}

function resolveSafeOgImage(raw: unknown, origin: string): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('svg:')
  ) {
    return null;
  }
  if (s.startsWith('/') && !s.startsWith('//')) {
    return `${origin}${s}`;
  }
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function buildProductOgMeta(product: any, slug: string, origin: string): ProductOgMeta {
  const rawTitle = String(product?.seo_title || product?.title || '').trim();
  const title = rawTitle
    ? rawTitle.includes('Outfits By KD')
      ? rawTitle
      : `${rawTitle} | Outfits By KD`
    : 'Outfits By KD';

  const descSource =
    String(product?.seo_description || '').trim() ||
    String(product?.description || '').trim() ||
    `Shop ${product?.title || 'contemporary apparel'} at Outfits By KD with delivery all over Pakistan.`;
  const description = stripPlainText(descSource, 200);

  const images = Array.isArray(product?.images) ? product.images : [];
  let image: string | null = null;
  for (const im of images) {
    const candidate = resolveSafeOgImage(typeof im === 'string' ? im : im?.url, origin);
    if (candidate) {
      image = candidate;
      break;
    }
  }
  if (!image) {
    image =
      resolveSafeOgImage(product?.front_image, origin) ||
      resolveSafeOgImage(product?.side_image || product?.back_image, origin) ||
      resolveSafeOgImage(product?.image_url || product?.image, origin);
  }

  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const activeVariant = variants.find((v: any) => Number(v?.stock_quantity || 0) > 0) || variants[0];
  const rawPrice =
    activeVariant?.price ??
    (Number(product?.sale_price || 0) > 0 ? product.sale_price : product?.price);
  const numericPrice = Number(rawPrice);
  const price = Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : null;

  const hasStock =
    variants.length > 0
      ? variants.some((v: any) => Number(v?.stock_quantity || 0) > 0)
      : Number(product?.stock || 0) > 0;

  const canonicalSlug = String(product?.slug || slug).trim();
  const url = `${origin}/product/${encodeURIComponent(canonicalSlug)}`;

  return {
    title,
    description,
    image,
    url,
    price,
    currency: 'PKR',
    availability: hasStock ? 'in stock' : 'out of stock',
  };
}

async function lookupProductForOg(rawSlug: string, request: Request, env: Env): Promise<ProductOgMeta | null> {
  const slug = rawSlug.trim();
  if (!slug) return null;
  const origin = resolveSafeOrigin(request, env);

  if (isSupabaseConfigured(env)) {
    try {
      const db = getSupabaseAdmin(env);
      const row = await mustMaybe<any>(
        db.from('products').select('*').eq('slug', slug).eq('status', 'active').is('deleted_at', null).maybeSingle()
      );
      if (row) {
        const [hydrated] = await hydrateProducts(env, [row]);
        return buildProductOgMeta(hydrated || row, slug, origin);
      }
    } catch {
      // Fall through to seed fallback below
    }
  }

  const seed = SEED_PRODUCTS.find((p) => p.slug === slug);
  if (seed) {
    return buildProductOgMeta(seed, slug, origin);
  }
  return null;
}

function injectProductOgTags(html: string, meta: ProductOgMeta): string {
  // Remove existing default title / description / OG / Twitter / canonical tags so Facebook reads one clean set
  let out = html
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+[^>]*name=["'](?:description|twitter:card|twitter:title|twitter:description|twitter:image)["'][^>]*>/gi, '')
    .replace(/<meta\s+[^>]*property=["'](?:og:[^"']+|product:[^"']+)["'][^>]*>/gi, '')
    .replace(/<link\s+[^>]*rel=["']canonical["'][^>]*>/gi, '');

  const tags: string[] = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.url)}" />`,
    `<meta property="og:site_name" content="Outfits By KD" />`,
    `<meta property="og:type" content="product" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}" />`,
    `<meta property="product:availability" content="${escapeHtml(meta.availability)}" />`,
  ];

  if (meta.image) {
    tags.push(`<meta property="og:image" content="${escapeHtml(meta.image)}" />`);
    tags.push(`<meta property="og:image:alt" content="${escapeHtml(meta.title)}" />`);
  }
  if (meta.price !== null) {
    tags.push(`<meta property="product:price:amount" content="${escapeHtml(meta.price.toFixed(2))}" />`);
    tags.push(`<meta property="product:price:currency" content="${escapeHtml(meta.currency)}" />`);
    tags.push(`<meta property="og:price:amount" content="${escapeHtml(meta.price.toFixed(2))}" />`);
    tags.push(`<meta property="og:price:currency" content="${escapeHtml(meta.currency)}" />`);
  }

  tags.push(`<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`);
  tags.push(`<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`);
  tags.push(`<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`);
  if (meta.image) {
    tags.push(`<meta name="twitter:image" content="${escapeHtml(meta.image)}" />`);
  }

  const block = `\n    ${tags.join('\n    ')}\n`;
  if (/<\/head>/i.test(out)) {
    return out.replace(/<\/head>/i, `${block}  </head>`);
  }
  return `${block}${out}`;
}

async function buildSitemapXml(request: Request, env: Env): Promise<string> {
  const origin = resolveSafeOrigin(request, env);
  const paths = new Set<string>([
    '/',
    '/shop',
    '/collection',
    '/contact',
    '/track-order',
    '/shipping',
    '/returns',
    '/faq',
    '/blog',
  ]);

  let collectionSlugs: string[] = [];
  let productSlugs: string[] = [];

  if (isSupabaseConfigured(env)) {
    try {
      const db = getSupabaseAdmin(env);
      const [colRes, prodRes] = await Promise.all([
        db.from('collections').select('slug').limit(100),
        db.from('products').select('slug').eq('status', 'active').is('deleted_at', null).limit(500),
      ]);
      if (!colRes.error && Array.isArray(colRes.data)) {
        collectionSlugs = colRes.data.map((r: any) => String(r?.slug || '').trim()).filter(Boolean);
      }
      if (!prodRes.error && Array.isArray(prodRes.data)) {
        productSlugs = prodRes.data.map((r: any) => String(r?.slug || '').trim()).filter(Boolean);
      }
    } catch {
      // Fall back to seed catalog below
    }
  }

  if (collectionSlugs.length === 0) {
    collectionSlugs = SEED_COLLECTIONS.map((c) => String(c.slug || '').trim()).filter(Boolean);
  }
  if (productSlugs.length === 0) {
    productSlugs = SEED_PRODUCTS.filter((p) => p.status === 'active')
      .map((p) => String(p.slug || '').trim())
      .filter(Boolean);
  }

  for (const slug of collectionSlugs) {
    paths.add(`/collection/${encodeURIComponent(slug)}`);
  }
  for (const slug of productSlugs) {
    paths.add(`/product/${encodeURIComponent(slug)}`);
  }

  const urls = Array.from(paths)
    .map((p) => `  <url><loc>${escapeHtml(`${origin}${p}`)}</loc></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export default {
  async fetch(request: Request, env: Env, executionCtx: WorkerExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      const method = request.method.toUpperCase();
      const isLocal = isLocalHostname(url.hostname);

      // Force HTTPS on public domains so iPhone Safari / mobile browsers never show "Not Secure"
      if (!isLocal && (method === 'GET' || method === 'HEAD') && !isClientHttps(request, url)) {
        const httpsUrl = new URL(url.toString());
        httpsUrl.protocol = 'https:';
        const redirectHeaders = new Headers({
          Location: httpsUrl.toString(),
          'Cache-Control': 'public, max-age=3600',
        });
        applyHttpsSecurityHeaders(redirectHeaders, false);
        return new Response(null, { status: 301, headers: redirectHeaders });
      }

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const res = routeApi(request, url.pathname, env, executionCtx);
        if (res) {
          const apiRes = await res;
          const headers = new Headers(apiRes.headers);
          if (method !== 'OPTIONS') {
            applyNoStoreHeaders(headers);
          }
          applyHttpsSecurityHeaders(headers, isLocal);
          return new Response(apiRes.body, {
            status: apiRes.status,
            statusText: apiRes.statusText,
            headers,
          });
        }
      }

      if (url.pathname === '/sitemap.xml' && (method === 'GET' || method === 'HEAD')) {
        const xml = await buildSitemapXml(request, env);
        const headers = new Headers({
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        });
        applyHttpsSecurityHeaders(headers, isLocal);
        return new Response(method === 'HEAD' ? null : xml, {
          status: 200,
          headers,
        });
      }
      const isAdminPath = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
      const NAVY_FONTS_LINK =
        '<link id="obkd-navy-fonts" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,400;6..96,500;6..96,600;6..96,700&family=Manrope:wght@400;500;600;700&display=swap" />';

      const fetchNavyThemeEnabled = async (): Promise<boolean> => {
        if (isAdminPath || !isSupabaseConfigured(env)) return false;
        try {
          const { data, error } = await getSupabaseAdmin(env)
            .from('site_settings')
            .select('navy_theme_enabled')
            .eq('id', 1)
            .maybeSingle();
          if (error || !data) return false;
          return Boolean((data as { navy_theme_enabled?: boolean }).navy_theme_enabled);
        } catch {
          return false;
        }
      };

      const applyNavyThemeToHtml = (rawHtml: string, enabled: boolean): string => {
        let out = rawHtml.replace(/<html([^>]*?)\s+data-theme=(["'])navy\2([^>]*)>/i, '<html$1$3>');
        if (enabled && !isAdminPath) {
          out = out.replace(/<html(\b[^>]*)>/i, '<html$1 data-theme="navy">');
          if (!out.includes('id="obkd-navy-fonts"')) {
            out = out.replace(/<\/head>/i, `    ${NAVY_FONTS_LINK}\n  </head>`);
          }
        }
        return out;
      };

      const productPageMatch =
        (method === 'GET' || method === 'HEAD')
          ? url.pathname.match(/^\/(?:product|products)\/([^/]+)\/?$/)
          : null;

      if (productPageMatch && env.ASSETS) {
        let decodedSlug = '';
        try {
          decodedSlug = decodeURIComponent(productPageMatch[1]);
        } catch {
          decodedSlug = productPageMatch[1];
        }

        const indexReq = new Request(new URL('/index.html', url.origin).toString(), {
          method: 'GET',
          headers: { Accept: 'text/html' },
        });
        const [assetRes, ogMeta, navyEnabled] = await Promise.all([
          env.ASSETS.fetch(indexReq),
          lookupProductForOg(decodedSlug, request, env),
          fetchNavyThemeEnabled(),
        ]);
        const ct = assetRes.headers.get('content-type') || '';

        if (assetRes.ok && ct.includes('text/html')) {
          let html = await assetRes.text();
          if (ogMeta) {
            html = injectProductOgTags(html, ogMeta);
          }
          html = applyNavyThemeToHtml(html, navyEnabled);
          const headers = new Headers(assetRes.headers);
          headers.set('Content-Type', 'text/html; charset=utf-8');
          applyNoStoreHeaders(headers);
          headers.delete('content-length');
          applyHttpsSecurityHeaders(headers, isLocal);
          return new Response(method === 'HEAD' ? null : html, {
            status: 200,
            headers,
          });
        }
      }

      if (env.ASSETS) {
        const isStaticImmutable = url.pathname.startsWith('/assets/');
        const isNonHashedAsset = url.pathname.startsWith('/src/assets/') || url.pathname === '/favicon.ico' || url.pathname === '/favicon.svg';
        let assetRequest = request;
        if (!isStaticImmutable && (method === 'GET' || method === 'HEAD')) {
          const reqHeaders = new Headers(request.headers);
          reqHeaders.delete('if-none-match');
          reqHeaders.delete('if-modified-since');
          assetRequest = new Request(request.url, {
            method,
            headers: reqHeaders,
          });
        }
        const assetRes = await env.ASSETS.fetch(assetRequest);
        const ct = assetRes.headers.get('content-type') || '';

        // Never return SPA index.html for a deleted/old hashed JS or CSS chunk after a deploy
        if (isStaticImmutable && ct.includes('text/html')) {
          const errHeaders = new Headers({
            'Content-Type': 'text/plain; charset=utf-8',
          });
          applyNoStoreHeaders(errHeaders);
          applyHttpsSecurityHeaders(errHeaders, isLocal);
          return new Response('Asset not found', { status: 404, headers: errHeaders });
        }

        if (ct.includes('text/html') && !isAdminPath && (method === 'GET' || method === 'HEAD') && assetRes.ok) {
          const navyEnabled = await fetchNavyThemeEnabled();
          const rawHtml = await assetRes.text();
          const html = applyNavyThemeToHtml(rawHtml, navyEnabled);
          const headers = new Headers(assetRes.headers);
          headers.set('Content-Type', 'text/html; charset=utf-8');
          applyNoStoreHeaders(headers);
          headers.delete('content-length');
          applyHttpsSecurityHeaders(headers, isLocal);
          return new Response(method === 'HEAD' ? null : html, {
            status: assetRes.status,
            statusText: assetRes.statusText,
            headers,
          });
        }

        const headers = new Headers(assetRes.headers);
        applyHttpsSecurityHeaders(headers, isLocal);
        if (ct.includes('text/html') || url.pathname === '/sw.js' || url.pathname === '/version.json') {
          applyNoStoreHeaders(headers);
        } else if (assetRes.ok && isStaticImmutable) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (assetRes.ok && isNonHashedAsset) {
          headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
        }
        return new Response(assetRes.body, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers,
        });
      }

      return new Response('Not found', { status: 404 });
    } catch (err: any) {
      const message = err?.message || 'Unexpected Worker error.';
      return errorJson(message, 500, request);
    }
  },
};
