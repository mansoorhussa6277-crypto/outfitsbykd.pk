import { corsPreflight, errorJson } from '../functions/_lib/http';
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

export default {
  async fetch(request: Request, env: Env, executionCtx: WorkerExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const res = routeApi(request, url.pathname, env, executionCtx);
        if (res) return await res;
      }

      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        const ct = assetRes.headers.get('content-type') || '';
        if (ct.includes('text/html')) {
          const headers = new Headers(assetRes.headers);
          headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          headers.set('Pragma', 'no-cache');
          return new Response(assetRes.body, {
            status: assetRes.status,
            statusText: assetRes.statusText,
            headers,
          });
        }
        return assetRes;
      }

      return new Response('Not found', { status: 404 });
    } catch (err: any) {
      const message = err?.message || 'Unexpected Worker error.';
      return errorJson(message, 500, request);
    }
  },
};
