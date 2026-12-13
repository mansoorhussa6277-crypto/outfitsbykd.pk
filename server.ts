import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import {
  getDb,
  initDatabase,
  must,
  mustExec,
  mustMaybe,
  SupabaseConfigError,
  syncProductExplicitColumns,
} from './server/db.ts';
import {
  asyncHandler,
  downloadStorageBuffer,
  isSupabaseServerConfigured,
  PROOFS_BUCKET,
  uploadBufferToStorage,
} from './server/supabase.ts';
import { migrateFromLocalToSupabaseIfNeeded } from './server/firstRunMigration.ts';
import { seedDatabaseIfEmpty } from './server/seed.ts';
import { loadShowcaseSideMap, resolveShowcaseSideImage } from './server/showcaseSideStore.ts';
import {
  getPreviewBlogPost,
  getPreviewBlogPosts,
  getPreviewBootstrapPayload,
  getPreviewCollectionPayload,
  getPreviewHomePayload,
  getPreviewProductPayload,
  getPreviewSearchPayload,
  getPreviewShowcasePayload,
  getPreviewStaticPage,
  syncPreviewSession,
  validatePreviewDiscount,
  verifyPreviewCartItems,
} from './server/dummyCatalog.ts';
import {
  attachCustomer,
  AuthedRequest,
  clearAuthCookie,
  extractBearerOrCookie,
  hashPassword,
  rateLimit,
  requireCustomer,
  setAuthCookie,
  signToken,
  verifyCsrfIfCookieAuth,
  verifyPassword,
  verifyToken,
} from './server/auth.ts';
import {
  calculateDiscountAmount,
  getCollectionProducts,
  hydrateProducts,
  safeJsonParse,
} from './server/catalog.ts';
import {
  buildEasypaisaCheckoutPayload,
  buildJazzCashCheckoutPayload,
  getEasypaisaSecretForMode,
  getEffectiveGatewayMode,
  getGatewayEnvStatus,
  getJazzCashSecretForMode,
  resolveBankDetails,
  sanitizeProofObjectName,
  signProofAccess,
  verifyEasypaisaHash,
  verifyJazzCashHash,
  verifyProofAccess,
} from './server/paymentGateways.ts';
import { adminRouter } from './server/adminRoutes.ts';

process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled promise rejection:', reason);
  process.exit(1);
});

const app = express();
app.set('trust proxy', 1);
app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());

app.use('/api', verifyCsrfIfCookieAuth);

const GUEST_SID_COOKIE = 'obkd_guest_sid';

function sanitizeSessionId(raw: unknown): string {
  const s = String(raw || '').trim();
  if (/^[a-zA-Z0-9_-]{8,120}$/.test(s)) return s;
  return '';
}

function getOrCreateGuestSessionId(req: Request, res: Response): string {
  const existing = sanitizeSessionId(req.cookies?.[GUEST_SID_COOKIE]);
  if (existing) return existing;
  const fresh = `sid_${crypto.randomBytes(16).toString('hex')}`;
  res.cookie(GUEST_SID_COOKIE, fresh, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 1000 * 60 * 60 * 24 * 365,
    path: '/',
  });
  return fresh;
}

// --- Helper to build nested menus ---
async function getMenuTree(handle: string) {
  const supabase = getDb();
  const menu = await mustMaybe<{ id: number }>(
    supabase.from('menus').select('id').eq('handle', handle).maybeSingle()
  );
  if (!menu) return [];
  const items = await must<any[]>(
    supabase
      .from('menu_items')
      .select('*')
      .eq('menu_id', menu.id)
      .order('position', { ascending: true })
  );
  const visible = items.filter((i) => i.is_visible === null || i.is_visible === undefined || i.is_visible === 1);
  const top = visible.filter((i) => !i.parent_id);
  return top.map((parent) => ({
    ...parent,
    children: visible.filter((c) => c.parent_id === parent.id),
  }));
}

async function getRawSiteSettingsRow() {
  return mustMaybe<any>(getDb().from('site_settings').select('*').eq('id', 1).maybeSingle());
}

async function getSiteSettings() {
  const raw = await getRawSiteSettingsRow();
  const { bank_details: _hiddenBankDetails, ...safeRaw } = raw || {};
  return {
    ...safeRaw,
    announcement_messages: safeJsonParse(raw?.announcement_messages, []),
    announcement_config: safeJsonParse(raw?.announcement_config, {
      enabled: true,
      bg_color: '#F7F7F8',
      text_color: '#1F2937',
    }),
    social_links: safeJsonParse(raw?.social_links, {}),
    payment_methods: safeJsonParse(raw?.payment_methods, {
      cod: true,
      bank_transfer: true,
      jazzcash: true,
      easypaisa: true,
      card: false,
    }),
    gateway_mode: getEffectiveGatewayMode(raw),
    gateway_status: getGatewayEnvStatus(),
    return_days: Math.max(1, Number(raw?.return_days || 7)),
  };
}

function getBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function normalizePkMobile(raw: string): string {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+92')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('92') && digits.length === 12) digits = '0' + digits.slice(2);
  return digits;
}

function normalizeOrderNumberParam(raw: string): string {
  const clean = decodeURIComponent(String(raw || '')).trim();
  if (!clean) return '';
  return clean.startsWith('#') ? clean : `#${clean}`;
}

function sanitizeOrderForClient(order: any) {
  if (!order) return null;
  const { payment_token: _pt, gateway_raw_response: _grr, ...rest } = order;
  return {
    ...rest,
    shipping_address: typeof order.shipping_address === 'string' ? safeJsonParse(order.shipping_address, {}) : order.shipping_address,
    payment_proof_signed_url: order.payment_proof_url ? signProofAccess(order.payment_proof_url, 3600) : null,
  };
}

function getOrderCookieTokenMap(req: Request): Record<string, string> {
  const rawCookie = req.cookies?.obkd_order_access;
  if (typeof rawCookie !== 'string' || !rawCookie) return {};
  const verified = verifyToken(rawCookie) as any;
  if (verified && verified.kind === 'customer' && typeof verified.orders === 'object' && verified.orders) {
    return verified.orders;
  }
  return {};
}

function setOrderAccessCookie(res: Response, req: Request, orderNumber: string, paymentToken: string) {
  const existing = getOrderCookieTokenMap(req);
  const keys = Object.keys(existing).slice(-9);
  const nextMap: Record<string, string> = {};
  for (const k of keys) nextMap[k] = existing[k];
  nextMap[orderNumber] = paymentToken;

  const signed = signToken(
    { sub: 0, email: orderNumber, kind: 'customer', orders: nextMap } as any,
    60 * 60 * 24 * 7
  );
  setAuthCookie(res, 'obkd_order_access', signed);
}

function authorizeOrderPaymentAccess(
  req: AuthedRequest,
  order: any
): 'authorized' | 'forbidden' | 'needs_verification' {
  if (!order) return 'needs_verification';

  if (req.customer) {
    if (order.customer_id && req.customer.id !== order.customer_id) {
      return 'forbidden';
    }
    if (order.customer_id && req.customer.id === order.customer_id) {
      return 'authorized';
    }
    if (!order.customer_id && req.customer.email.toLowerCase() === String(order.email || '').toLowerCase()) {
      return 'authorized';
    }
  }

  const headerToken = String(req.headers['x-payment-token'] || '').trim();
  const queryToken = String(req.query.token || '').trim();
  const cookieTokens = getOrderCookieTokenMap(req);
  const cookieToken = String(cookieTokens[order.order_number] || '').trim();
  const storedToken = String(order.payment_token || '').trim();

  if (storedToken) {
    for (const candidate of [headerToken, queryToken, cookieToken]) {
      if (candidate && candidate.length === storedToken.length) {
        if (crypto.timingSafeEqual(Buffer.from(candidate, 'utf8'), Buffer.from(storedToken, 'utf8'))) {
          return 'authorized';
        }
      }
    }
  }

  return 'needs_verification';
}

function mergeUniqueNumArrays(a: unknown, b: unknown, limit = 50): number[] {
  const first = Array.isArray(a) ? a : [];
  const second = Array.isArray(b) ? b : [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const raw of [...first, ...second]) {
    const num = Number(raw);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
      if (out.length >= limit) break;
    }
  }
  return out;
}

function mergeCartItems(customerItemsRaw: unknown, guestItemsRaw: unknown): any[] {
  const customerItems = Array.isArray(customerItemsRaw) ? customerItemsRaw : [];
  const guestItems = Array.isArray(guestItemsRaw) ? guestItemsRaw : [];
  const map = new Map<number, any>();
  for (const item of customerItems) {
    const vid = Number(item?.variant_id);
    if (vid > 0) map.set(vid, { ...item });
  }
  for (const item of guestItems) {
    const vid = Number(item?.variant_id);
    if (vid <= 0) continue;
    const existing = map.get(vid);
    if (existing) {
      existing.quantity = Math.min(50, Math.max(1, Number(existing.quantity || 1) + Number(item.quantity || 1)));
    } else {
      map.set(vid, { ...item });
    }
  }
  return Array.from(map.values());
}

async function mergeGuestCartOnAuth(customerId: number, guestSid: string): Promise<void> {
  if (!guestSid || !isSupabaseServerConfigured()) return;
  const supabase = getDb();
  const guestCart = await mustMaybe<any>(
    supabase.from('carts').select('*').eq('session_id', guestSid).is('customer_id', null).maybeSingle()
  );
  if (!guestCart) return;

  const guestItems = safeJsonParse<any[]>(guestCart.items, []);
  const guestWishlist = mergeUniqueNumArrays(safeJsonParse<number[]>(guestCart.wishlist_ids, []), []);
  const guestRecent = mergeUniqueNumArrays(safeJsonParse<number[]>(guestCart.recently_viewed, []), [], 12);

  const custCart = await mustMaybe<any>(
    supabase.from('carts').select('*').eq('customer_id', customerId).maybeSingle()
  );

  if (custCart) {
    const mergedItems = mergeCartItems(safeJsonParse<any[]>(custCart.items, []), guestItems);
    const mergedWishlist = mergeUniqueNumArrays(
      safeJsonParse<number[]>(custCart.wishlist_ids, []),
      guestWishlist
    );
    const mergedRecent = mergeUniqueNumArrays(
      safeJsonParse<number[]>(custCart.recently_viewed, []),
      guestRecent,
      12
    );
    await mustExec(
      supabase
        .from('carts')
        .update({
          items: JSON.stringify(mergedItems),
          wishlist_ids: mergedWishlist,
          recently_viewed: mergedRecent,
          discount_code: custCart.discount_code || guestCart.discount_code || null,
          note: custCart.note || guestCart.note || '',
          updated_at: new Date().toISOString(),
        })
        .eq('id', custCart.id)
    );
  } else {
    await mustExec(
      supabase.from('carts').insert({
        customer_id: customerId,
        session_id: guestSid,
        items: JSON.stringify(guestItems),
        wishlist_ids: guestWishlist,
        recently_viewed: guestRecent,
        discount_code: guestCart.discount_code || null,
        note: guestCart.note || '',
      })
    );
  }

  for (const pid of guestWishlist) {
    await supabase
      .from('wishlists')
      .upsert({ customer_id: customerId, product_id: pid }, { onConflict: 'customer_id,product_id', ignoreDuplicates: true });
  }

  await supabase.from('carts').delete().eq('id', guestCart.id);
}

let lastDeadlineCheckMs = 0;
export async function processPaymentDeadlines(force = false): Promise<void> {
  const nowMs = Date.now();
  if (!force && nowMs - lastDeadlineCheckMs < 30_000) return;
  lastDeadlineCheckMs = nowMs;
  if (!isSupabaseServerConfigured()) return;

  const supabase = getDb();
  const nowIso = new Date(nowMs).toISOString();
  const twelveHoursAheadIso = new Date(nowMs + 12 * 60 * 60 * 1000).toISOString();
  const siteBase = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  try {
    // 1. Send payment reminder when <= 12h left and not yet reminded
    const { data: remindCandidates, error: remErr } = await supabase
      .from('orders')
      .select('id, order_number, email, total, payment_deadline')
      .neq('payment_method', 'cod')
      .in('payment_status', ['pending', 'failed'])
      .eq('order_status', 'placed')
      .not('payment_deadline', 'is', null)
      .gt('payment_deadline', nowIso)
      .lte('payment_deadline', twelveHoursAheadIso)
      .is('reminder_sent_at', null);

    if (remErr) return;

    for (const ord of remindCandidates || []) {
      const payUrl = `${siteBase}/payment/${encodeURIComponent(ord.order_number)}`;
      await supabase.from('orders').update({ reminder_sent_at: nowIso }).eq('id', ord.id);
      await supabase.from('email_logs').insert({
        recipient: ord.email,
        subject: `Payment Reminder for Order ${ord.order_number} — Outfits By KD`,
        template: 'payment_reminder',
        body_preview: `Your order ${ord.order_number} (Rs. ${Number(ord.total).toLocaleString()}) is awaiting payment. Complete payment before ${new Date(ord.payment_deadline).toLocaleString()} at ${payUrl}`,
      });
    }

    // 2. Auto-cancel expired unpaid orders past 24h deadline
    const { data: expiredOrders } = await supabase
      .from('orders')
      .select('id, order_number, email, total, payment_rejected_reason')
      .neq('payment_method', 'cod')
      .in('payment_status', ['pending', 'failed'])
      .eq('order_status', 'placed')
      .not('payment_deadline', 'is', null)
      .lte('payment_deadline', nowIso);

    const affectedProductIds = new Set<number>();
    for (const ord of expiredOrders || []) {
      await supabase
        .from('orders')
        .update({
          order_status: 'cancelled',
          payment_status: 'failed',
          payment_rejected_reason: ord.payment_rejected_reason || '24-hour payment deadline expired',
          updated_at: new Date().toISOString(),
        })
        .eq('id', ord.id);

      const { data: items } = await supabase
        .from('order_items')
        .select('product_id, variant_id, quantity')
        .eq('order_id', ord.id);

      for (const it of items || []) {
        const { data: vr } = await supabase
          .from('product_variants')
          .select('stock_quantity, track_inventory')
          .eq('id', it.variant_id)
          .maybeSingle();

        if (vr && vr.track_inventory) {
          const nextQty = Number(vr.stock_quantity || 0) + Number(it.quantity || 0);
          await supabase
            .from('product_variants')
            .update({ stock_quantity: nextQty, updated_at: new Date().toISOString() })
            .eq('id', it.variant_id);

          await supabase.from('stock_history').insert({
            variant_id: it.variant_id,
            product_id: it.product_id,
            delta: it.quantity,
            previous_qty: vr.stock_quantity,
            new_qty: nextQty,
            reason: 'payment_expired',
          });
          affectedProductIds.add(Number(it.product_id));
        }
      }

      await supabase.from('order_events').insert({
        order_id: ord.id,
        status: 'cancelled',
        note: 'Order auto-cancelled: 24-hour payment deadline expired.',
      });
      await supabase.from('email_logs').insert({
        recipient: ord.email,
        subject: `Order ${ord.order_number} Cancelled (Payment Expired) — Outfits By KD`,
        template: 'order_cancelled_unpaid',
        body_preview: `Order ${ord.order_number} was automatically cancelled because payment was not completed within 24 hours.`,
      });
    }

    for (const pid of affectedProductIds) {
      await syncProductExplicitColumns(pid);
    }
  } catch (err) {
    console.error('[PaymentDeadlines] Processing error:', err);
  }
}

// --- Bootstrap Storefront State ---
app.get(
  '/api/bootstrap',
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const guestSid = getOrCreateGuestSessionId(req, res);
    if (!isSupabaseServerConfigured()) {
      return res.json(getPreviewBootstrapPayload(guestSid));
    }
    const supabase = getDb();

    const [
      settings,
      headerMenu,
      footerShop,
      footerHelp,
      homepageRows,
      collectionRows,
      shippingZones,
    ] = await Promise.all([
      getSiteSettings(),
      getMenuTree('header'),
      getMenuTree('footer_shop'),
      getMenuTree('footer_help'),
      must<any[]>(
        supabase
          .from('homepage_sections')
          .select('*')
          .eq('is_visible', 1)
          .order('position', { ascending: true })
      ),
      must<any[]>(supabase.from('collections').select('*').order('sort_order', { ascending: true })),
      must<any[]>(
        supabase.from('shipping_zones').select('*').eq('is_active', 1).order('city', { ascending: true })
      ),
    ]);

    const homepageSections = homepageRows.map((s) => ({ ...s, content: safeJsonParse(s.content, {}) }));
    const collections = collectionRows.map((c) => ({ ...c, rules: safeJsonParse(c.rules, []) }));

    let customer: any = null;
    let wishlistIds: number[] = [];
    let cart: any[] = [];
    let recentlyViewedIds: number[] = [];
    let cartNote = '';
    let appliedDiscountCode: string | null = null;

    if (req.customer) {
      customer = await mustMaybe<any>(
        supabase
          .from('customers')
          .select('id, email, name, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at')
          .eq('id', req.customer.id)
          .maybeSingle()
      );
      if (customer) {
        customer.tags = safeJsonParse(customer.tags, []);
        const [wishRows, custCart] = await Promise.all([
          must<Array<{ product_id: number }>>(
            supabase.from('wishlists').select('product_id').eq('customer_id', customer.id)
          ),
          mustMaybe<any>(supabase.from('carts').select('*').eq('customer_id', customer.id).maybeSingle()),
        ]);
        const tableWish = wishRows.map((w) => Number(w.product_id));
        const cartWish = custCart ? safeJsonParse<number[]>(custCart.wishlist_ids, []) : [];
        wishlistIds = mergeUniqueNumArrays(tableWish, cartWish);
        if (custCart) {
          cart = safeJsonParse<any[]>(custCart.items, []);
          recentlyViewedIds = mergeUniqueNumArrays(safeJsonParse<number[]>(custCart.recently_viewed, []), [], 12);
          cartNote = String(custCart.note || '');
          appliedDiscountCode = custCart.discount_code || null;
        }
      }
    } else {
      const guestCart = await mustMaybe<any>(
        supabase.from('carts').select('*').eq('session_id', guestSid).is('customer_id', null).maybeSingle()
      );
      if (guestCart) {
        cart = safeJsonParse<any[]>(guestCart.items, []);
        wishlistIds = mergeUniqueNumArrays(safeJsonParse<number[]>(guestCart.wishlist_ids, []), []);
        recentlyViewedIds = mergeUniqueNumArrays(safeJsonParse<number[]>(guestCart.recently_viewed, []), [], 12);
        cartNote = String(guestCart.note || '');
        appliedDiscountCode = guestCart.discount_code || null;
      }
    }

    res.json({
      settings,
      menus: { header: headerMenu, footerShop, footerHelp },
      homepageSections,
      collections,
      shippingZones,
      customer,
      wishlistIds,
      cart,
      recentlyViewedIds,
      cartNote,
      appliedDiscountCode,
      guestSessionId: guestSid,
    });
  })
);

// --- Home Page Aggregated Data ---
app.get(
  '/api/home',
  asyncHandler(async (_req, res) => {
    if (!isSupabaseServerConfigured()) {
      return res.json(getPreviewHomePayload());
    }
    const supabase = getDb();
    const [allProducts, rawReviews, blogPosts] = await Promise.all([
      hydrateProducts(),
      must<any[]>(
        supabase
          .from('reviews')
          .select('*, products(title, slug)')
          .eq('status', 'approved')
          .order('created_at', { ascending: false })
          .limit(8)
      ),
      must<any[]>(
        supabase.from('blog_posts').select('*').order('published_at', { ascending: false }).limit(3)
      ),
    ]);

    const featuredProducts = allProducts.filter((p) => p.is_featured === 1).slice(0, 12);
    const newArrivals = [...allProducts]
      .sort((a, b) => (b.is_new - a.is_new) || String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 12);
    const bestSellers = [...allProducts]
      .sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0))
      .slice(0, 12);

    const reviews = rawReviews.map((r) => {
      const { products: prodRel, ...rest } = r;
      return {
        ...rest,
        product_title: prodRel?.title || '',
        product_slug: prodRel?.slug || '',
        photos: safeJsonParse(r.photos, []),
      };
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      featuredProducts,
      newArrivals,
      bestSellers,
      reviews,
      blogPosts,
    });
  })
);

// --- Public Collection Showcase Feed (synced with Admin Showcase Manager, max 15) ---
app.get(
  '/api/showcase',
  asyncHandler(async (_req, res) => {
    if (!isSupabaseServerConfigured()) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.json(getPreviewShowcasePayload());
    }
    const supabase = getDb();
    const [rawRows, sideMap] = await Promise.all([
      must<any[]>(
        supabase
          .from('showcase_items')
          .select('*, products(status, deleted_at)')
          .eq('is_active', 1)
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true })
      ),
      loadShowcaseSideMap(),
    ]);

    const activeRows = rawRows
      .filter((r) => {
        if (String(r.key || '').startsWith('kd-shoe-')) return false;
        if (!r.product_id) return true;
        return r.products && r.products.status === 'active' && !r.products.deleted_at;
      })
      .slice(0, 15);

    const dresses = activeRows.map((r) => ({
      id: r.key || `show-${r.id}`,
      name: r.title,
      frontImage: r.front_image,
      backImage: r.back_image || r.front_image,
      sideImage: resolveShowcaseSideImage(r, sideMap),
      price: Number(r.price || 0),
      salePrice:
        r.sale_price !== null && r.sale_price !== undefined && Number(r.sale_price) < Number(r.price)
          ? Number(r.sale_price)
          : null,
      fabric: r.fabric || 'Atelier Fabric',
      sizes: safeJsonParse<string[]>(r.sizes, ['S', 'M', 'L']),
      description: r.description || '',
      isCenter: Boolean(r.is_center),
      productId: r.product_id || null,
    }));

    const centerIdx = dresses.findIndex((d) => d.isCenter);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      dresses,
      defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, dresses.length - 1)),
    });
  })
);

// --- Collection Page (Server-side Filtering, Sorting, Facets & Pagination) ---
app.get(
  '/api/collections/:slug',
  asyncHandler(async (req, res) => {
    if (!isSupabaseServerConfigured()) {
      const preview = getPreviewCollectionPayload(req.params.slug, req.query as Record<string, any>);
      if (!preview) return res.status(404).json({ error: 'Collection not found.' });
      return res.json(preview);
    }
    const data = await getCollectionProducts(req.params.slug);
    if (!data) return res.status(404).json({ error: 'Collection not found.' });

    const baseProducts = data.products;

    const sizeCounts: Record<string, number> = {};
    const colorCounts: Record<string, number> = {};
    const vendorCounts: Record<string, number> = {};
    const tagCounts: Record<string, number> = {};
    let minPossiblePrice = Infinity;
    let maxPossiblePrice = 0;

    baseProducts.forEach((p) => {
      vendorCounts[p.vendor] = (vendorCounts[p.vendor] || 0) + 1;
      p.tags.forEach((t) => {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      });
      const sizesSeen = new Set<string>();
      const colorsSeen = new Set<string>();
      p.variants.forEach((v) => {
        if (v.price < minPossiblePrice) minPossiblePrice = v.price;
        if (v.price > maxPossiblePrice) maxPossiblePrice = v.price;
        if (v.option1 && !sizesSeen.has(v.option1)) {
          sizesSeen.add(v.option1);
          sizeCounts[v.option1] = (sizeCounts[v.option1] || 0) + 1;
        }
        if (v.option2 && !colorsSeen.has(v.option2)) {
          colorsSeen.add(v.option2);
          colorCounts[v.option2] = (colorCounts[v.option2] || 0) + 1;
        }
      });
    });

    const size = String(req.query.size || '').trim();
    const color = String(req.query.color || '').trim();
    const brand = String(req.query.brand || '').trim();
    const tag = String(req.query.tag || '').trim();
    const inStock = req.query.in_stock === 'true';
    const priceMin = req.query.price_min ? Number(req.query.price_min) : 0;
    const priceMax = req.query.price_max ? Number(req.query.price_max) : Infinity;
    const minRating = req.query.rating ? Number(req.query.rating) : 0;
    const sort = String(req.query.sort || 'featured');
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));

    const filtered = baseProducts.filter((p) => {
      const prices = p.variants.map((v) => v.price);
      const pMin = prices.length ? Math.min(...prices) : 0;
      if (pMin < priceMin || pMin > priceMax) return false;
      if (brand && p.vendor !== brand) return false;
      if (tag && !p.tags.includes(tag)) return false;
      if (minRating && (p.avg_rating || 0) < minRating) return false;
      if (inStock && !p.variants.some((v) => v.stock_quantity > 0 || v.allow_backorder)) return false;
      if (size && !p.variants.some((v) => v.option1 === size && (v.stock_quantity > 0 || !inStock))) return false;
      if (color && !p.variants.some((v) => v.option2 === color && (v.stock_quantity > 0 || !inStock))) return false;
      return true;
    });

    filtered.sort((a, b) => {
      const aPrice = a.variants[0]?.price ?? 0;
      const bPrice = b.variants[0]?.price ?? 0;
      switch (sort) {
        case 'price_asc':
          return aPrice - bPrice;
        case 'price_desc':
          return bPrice - aPrice;
        case 'newest':
          return String(b.created_at).localeCompare(String(a.created_at));
        case 'best_selling':
          return (b.sales_count || 0) - (a.sales_count || 0);
        case 'az':
          return a.title.localeCompare(b.title);
        default:
          return b.is_featured - a.is_featured;
      }
    });

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const paginated = filtered.slice((page - 1) * limit, page * limit);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      collection: data.collection,
      products: paginated,
      totalCount,
      page,
      totalPages,
      facets: {
        sizes: sizeCounts,
        colors: colorCounts,
        vendors: vendorCounts,
        tags: tagCounts,
        priceRange: {
          min: minPossiblePrice === Infinity ? 0 : minPossiblePrice,
          max: maxPossiblePrice || 20000,
        },
      },
    });
  })
);

// --- Product Detail Page ---
app.get(
  '/api/products/:slug',
  asyncHandler(async (req, res) => {
    if (!isSupabaseServerConfigured()) {
      const preview = getPreviewProductPayload(req.params.slug);
      if (!preview) return res.status(404).json({ error: 'Product not found.' });
      return res.json(preview);
    }
    const supabase = getDb();

    const redir = await mustMaybe<{ to_path: string }>(
      supabase
        .from('redirects')
        .select('to_path')
        .eq('from_path', `/products/${req.params.slug}`)
        .maybeSingle()
    );
    if (redir) {
      const targetSlug = redir.to_path.replace('/products/', '');
      const targetRow = await mustMaybe<{ id: number }>(
        supabase
          .from('products')
          .select('id')
          .eq('slug', targetSlug)
          .eq('status', 'active')
          .is('deleted_at', null)
          .maybeSingle()
      );
      if (targetRow) return res.json({ redirectTo: redir.to_path });
    }

    const row = await mustMaybe<{ id: number }>(
      supabase
        .from('products')
        .select('id')
        .eq('slug', req.params.slug)
        .eq('status', 'active')
        .is('deleted_at', null)
        .maybeSingle()
    );
    if (!row) return res.status(404).json({ error: 'Product not found.' });

    const [hydratedTarget, rawReviews, allProducts] = await Promise.all([
      hydrateProducts([row.id]),
      must<any[]>(
        supabase
          .from('reviews')
          .select('*')
          .eq('product_id', row.id)
          .eq('status', 'approved')
          .order('created_at', { ascending: false })
      ),
      hydrateProducts(),
    ]);

    const product = hydratedTarget[0];
    if (!product) return res.status(404).json({ error: 'Product not found.' });

    const reviews = rawReviews.map((r) => ({ ...r, photos: safeJsonParse(r.photos, []) }));
    const breakdown = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: reviews.filter((r) => r.rating === star).length,
    }));

    const related = allProducts.filter((p) => p.id !== row.id).slice(0, 4);

    res.json({
      product,
      reviews,
      breakdown,
      related,
    });
  })
);

// --- Predictive Search & Full Search Results ---
app.get(
  '/api/search',
  asyncHandler(async (req, res) => {
    if (!isSupabaseServerConfigured()) {
      return res.json(getPreviewSearchPayload(String(req.query.q || '')));
    }
    const supabase = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();

    const [allProducts, allCollections, allPosts] = await Promise.all([
      hydrateProducts(),
      must<any[]>(supabase.from('collections').select('*').order('sort_order', { ascending: true })),
      must<any[]>(supabase.from('blog_posts').select('id, title, slug, excerpt, cover_image')),
    ]);

    if (!q) {
      return res.json({
        products: allProducts.slice(0, 8),
        collections: allCollections.slice(0, 4),
        articles: allPosts,
      });
    }

    const matchedProducts = allProducts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.vendor.toLowerCase().includes(q) ||
        p.product_type.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q))
    );

    const matchedCollections = allCollections.filter(
      (c) =>
        String(c.title || '').toLowerCase().includes(q) ||
        String(c.description || '').toLowerCase().includes(q)
    );

    const matchedArticles = allPosts.filter(
      (a) =>
        String(a.title || '').toLowerCase().includes(q) ||
        String(a.excerpt || '').toLowerCase().includes(q)
    );

    res.json({
      products: matchedProducts,
      collections: matchedCollections,
      articles: matchedArticles,
    });
  })
);

// --- Cart Verification & Sync ---
app.post(
  '/api/cart/verify',
  asyncHandler(async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!isSupabaseServerConfigured()) {
      return res.json({ items: verifyPreviewCartItems(items) });
    }
    const supabase = getDb();
    const variantIds = Array.from(
      new Set(items.map((it: any) => Number(it.variant_id)).filter((n: number) => Number.isInteger(n) && n > 0))
    );
    if (variantIds.length === 0) return res.json({ items: [] });

    const variantRows = await must<any[]>(
      supabase.from('product_variants').select('*').in('id', variantIds)
    );
    const prodIds = Array.from(new Set(variantRows.map((v) => Number(v.product_id))));
    const [prodRows, imgRows] = prodIds.length
      ? await Promise.all([
          must<any[]>(
            supabase
              .from('products')
              .select('id, title, slug, status, deleted_at')
              .in('id', prodIds)
          ),
          must<any[]>(
            supabase
              .from('product_images')
              .select('product_id, url, position')
              .in('product_id', prodIds)
              .order('position', { ascending: true })
          ),
        ])
      : [[], []];

    const prodMap = new Map<number, any>(prodRows.map((p) => [Number(p.id), p]));
    const firstImgMap = new Map<number, string>();
    for (const im of imgRows) {
      if (!firstImgMap.has(Number(im.product_id))) {
        firstImgMap.set(Number(im.product_id), im.url);
      }
    }
    const varMap = new Map<number, any>(variantRows.map((v) => [Number(v.id), v]));

    const verified: any[] = [];
    for (const item of items) {
      const v = varMap.get(Number(item.variant_id));
      if (!v) continue;
      const p = prodMap.get(Number(v.product_id));
      if (!p || p.status !== 'active' || p.deleted_at) continue;

      const maxQty = v.track_inventory && !v.allow_backorder ? v.stock_quantity : 99;
      const clampedQty = Math.min(Math.max(1, Number(item.quantity || 1)), Math.max(0, maxQty));
      if (clampedQty <= 0) continue;

      verified.push({
        product_id: v.product_id,
        variant_id: v.id,
        slug: p.slug,
        title: p.title,
        variant_title: [v.option1, v.option2, v.option3].filter(Boolean).join(' / '),
        sku: v.sku,
        price: v.price,
        compare_at_price: v.compare_at_price,
        quantity: clampedQty,
        weight: v.weight || 0.5,
        image: firstImgMap.get(Number(v.product_id)) || '/src/assets/images/garment_charcoal_tunic_1796932376341.jpg',
        stock_quantity: v.stock_quantity,
      });
    }
    res.json({ items: verified });
  })
);

app.post(
  '/api/cart/sync',
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const body = req.body || {};
    const cookieSid = sanitizeSessionId(req.cookies?.[GUEST_SID_COOKIE]);
    const passedSid = sanitizeSessionId(body.session_id);
    const guestSid = cookieSid || passedSid || getOrCreateGuestSessionId(req, res);
    if (!isSupabaseServerConfigured()) {
      syncPreviewSession(guestSid, body);
      return res.json({ ok: true, guestSessionId: guestSid });
    }
    const supabase = getDb();

    const hasItems = Array.isArray(body.items);
    const hasWishlist = Array.isArray(body.wishlist_ids);
    const hasRecent = Array.isArray(body.recently_viewed);
    const hasDiscount = body.discount_code !== undefined;
    const hasNote = body.note !== undefined;

    if (req.customer) {
      const existing = await mustMaybe<any>(
        supabase.from('carts').select('*').eq('customer_id', req.customer.id).maybeSingle()
      );
      const nextPayload = {
        customer_id: req.customer.id,
        session_id: guestSid,
        items: hasItems ? JSON.stringify(body.items) : existing?.items || '[]',
        wishlist_ids: hasWishlist
          ? mergeUniqueNumArrays(body.wishlist_ids, [])
          : safeJsonParse(existing?.wishlist_ids, []),
        recently_viewed: hasRecent
          ? mergeUniqueNumArrays(body.recently_viewed, [], 12)
          : safeJsonParse(existing?.recently_viewed, []),
        discount_code: hasDiscount ? body.discount_code || null : existing?.discount_code ?? null,
        note: hasNote ? String(body.note || '') : existing?.note ?? '',
        updated_at: new Date().toISOString(),
      };
      if (existing) {
        await mustExec(supabase.from('carts').update(nextPayload).eq('id', existing.id));
      } else {
        await mustExec(supabase.from('carts').insert(nextPayload));
      }
    } else {
      const existing = await mustMaybe<any>(
        supabase
          .from('carts')
          .select('*')
          .eq('session_id', guestSid)
          .is('customer_id', null)
          .maybeSingle()
      );
      const nextPayload = {
        customer_id: null,
        session_id: guestSid,
        items: hasItems ? JSON.stringify(body.items) : existing?.items || '[]',
        wishlist_ids: hasWishlist
          ? mergeUniqueNumArrays(body.wishlist_ids, [])
          : safeJsonParse(existing?.wishlist_ids, []),
        recently_viewed: hasRecent
          ? mergeUniqueNumArrays(body.recently_viewed, [], 12)
          : safeJsonParse(existing?.recently_viewed, []),
        discount_code: hasDiscount ? body.discount_code || null : existing?.discount_code ?? null,
        note: hasNote ? String(body.note || '') : existing?.note ?? '',
        updated_at: new Date().toISOString(),
      };
      if (existing) {
        await mustExec(supabase.from('carts').update(nextPayload).eq('id', existing.id));
      } else {
        await mustExec(supabase.from('carts').insert(nextPayload));
      }
    }

    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    const phone = body.phone ? String(body.phone).trim() : null;
    const items = hasItems ? body.items : [];
    if ((email || phone) && items.length > 0) {
      const serialized = JSON.stringify(items);
      const subtotal = items.reduce(
        (s: number, it: any) => s + Number(it.price || 0) * Number(it.quantity || 1),
        0
      );
      const cartKey = String(body.session_id || guestSid || email);
      const existingAb = await mustMaybe<{ id: number }>(
        supabase
          .from('abandoned_carts')
          .select('id')
          .eq('cart_id', cartKey)
          .eq('recovered', 0)
          .maybeSingle()
      );
      if (existingAb) {
        await mustExec(
          supabase
            .from('abandoned_carts')
            .update({
              email,
              phone,
              items: serialized,
              subtotal,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingAb.id)
        );
      } else {
        await mustExec(
          supabase.from('abandoned_carts').insert({
            cart_id: cartKey,
            email,
            phone,
            items: serialized,
            subtotal,
          })
        );
      }
    }

    res.json({ ok: true, guestSessionId: guestSid });
  })
);

// --- Discount & Gift Card Validation ---
app.post(
  '/api/discounts/validate',
  asyncHandler(async (req, res) => {
    const { code, items, city } = req.body as {
      code: string;
      items: Array<{ variant_id: number; quantity: number }>;
      city?: string;
    };
    if (!isSupabaseServerConfigured()) {
      const result = validatePreviewDiscount(code, items, city);
      return res.status(result.status).json(result.body);
    }
    const supabase = getDb();
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return res.status(400).json({ error: 'Enter a discount or gift card code.' });

    const variantIds = Array.from(
      new Set((items || []).map((it) => Number(it.variant_id)).filter((n) => n > 0))
    );
    const variants = variantIds.length
      ? await must<Array<{ id: number; price: number; weight: number }>>(
          supabase.from('product_variants').select('id, price, weight').in('id', variantIds)
        )
      : [];
    const varMap = new Map(variants.map((v) => [Number(v.id), v]));

    let subtotal = 0;
    let totalWeight = 0;
    const resolvedItems: Array<{ price: number; quantity: number }> = [];
    for (const item of items || []) {
      const v = varMap.get(Number(item.variant_id));
      if (v) {
        const qty = Math.max(1, Number(item.quantity || 1));
        subtotal += v.price * qty;
        totalWeight += (v.weight || 0.5) * qty;
        resolvedItems.push({ price: v.price, quantity: qty });
      }
    }

    const [settings, zone] = await Promise.all([
      getSiteSettings(),
      city
        ? mustMaybe<any>(
            supabase
              .from('shipping_zones')
              .select('*')
              .eq('city', city)
              .eq('is_active', 1)
              .maybeSingle()
          )
        : Promise.resolve(null),
    ]);

    const shippingTotal =
      subtotal >= (zone?.free_shipping_above ?? settings.free_shipping_threshold)
        ? 0
        : (zone?.base_rate ?? 250) + Math.floor(totalWeight) * (zone?.rate_per_kg ?? 50);

    const gc = await mustMaybe<any>(
      supabase
        .from('gift_cards')
        .select('*')
        .eq('code', cleanCode)
        .eq('is_active', 1)
        .maybeSingle()
    );
    if (gc && gc.balance > 0) {
      const discountAmount = Math.min(gc.balance, subtotal);
      return res.json({
        valid: true,
        kind: 'gift_card',
        code: gc.code,
        discountAmount,
        freeShipping: false,
        message: `Gift card applied (Rs. ${discountAmount.toLocaleString()} off)`,
      });
    }

    const disc = await mustMaybe<any>(
      supabase.from('discounts').select('*').eq('code', cleanCode).maybeSingle()
    );
    if (!disc) return res.status(404).json({ valid: false, message: 'Code not found.' });

    const result = calculateDiscountAmount(disc, subtotal, resolvedItems, shippingTotal);
    if (!result.valid) return res.status(400).json(result);

    res.json({
      valid: true,
      kind: 'discount',
      code: disc.code,
      type: disc.type,
      discountAmount: result.discountAmount,
      freeShipping: result.freeShipping,
      message: result.freeShipping
        ? 'Free shipping unlocked'
        : `Code ${disc.code} applied (Rs. ${result.discountAmount.toLocaleString()} off)`,
    });
  })
);

// --- Checkout (Zod Validated, Strict Mobile & Payment Method Checks, Idempotency, 24h Deadline) ---
const checkoutSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  phone: z
    .string()
    .trim()
    .refine(
      (val) => /^03\d{9}$/.test(normalizePkMobile(val)),
      'Enter a valid Pakistani mobile number in 03XXXXXXXXX format (e.g. 03001234567)'
    ),
  name: z.string().trim().min(2, 'Full name is required'),
  address_line: z.string().trim().min(5, 'Complete street address is required'),
  city: z.string().trim().min(2, 'City is required'),
  province: z.string().trim().min(2, 'Province is required'),
  postal_code: z.string().optional().default(''),
  payment_method: z.enum(
    ['cod', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'],
    'Please select a payment method before placing your order.'
  ),
  payment_reference: z.string().optional().default(''),
  discount_code: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  use_store_credit: z.boolean().optional().default(false),
  idempotency_key: z.string().trim().max(120).optional().default(''),
  session_id: z.string().optional().default(''),
  website_hp: z.string().optional().default(''),
  items: z
    .array(
      z.object({
        variant_id: z.number().int().positive(),
        quantity: z.number().int().positive().max(50),
      })
    )
    .min(1, 'Cart cannot be empty'),
});

app.post(
  '/api/checkout',
  rateLimit('checkout', 12, 60_000),
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const supabase = getDb();
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout fields.' });
    }
    const input = parsed.data;
    if (input.website_hp && input.website_hp.trim().length > 0) {
      return res.status(400).json({ error: 'Invalid submission.' });
    }

    const normalizedPhone = normalizePkMobile(input.phone);
    const rawSettings = await getRawSiteSettingsRow();
    const settings = await getSiteSettings();
    const gatewayMode = getEffectiveGatewayMode(rawSettings);
    const envStatus = getGatewayEnvStatus();
    const pmFlags = settings.payment_methods || {};

    if (input.idempotency_key) {
      const existingDup = await mustMaybe<any>(
        supabase.from('orders').select('*').eq('idempotency_key', input.idempotency_key).maybeSingle()
      );
      if (existingDup) {
        const items = await must<any[]>(
          supabase.from('order_items').select('*').eq('order_id', existingDup.id)
        );
        if (existingDup.payment_token) {
          setOrderAccessCookie(res, req, existingDup.order_number, existingDup.payment_token);
        }
        return res.json({
          order: {
            ...sanitizeOrderForClient(existingDup),
            items,
            payment_token: existingDup.payment_token || undefined,
          },
          duplicatePrevented: true,
        });
      }
    }

    if (!pmFlags[input.payment_method]) {
      return res.status(400).json({ error: 'Selected payment method is currently disabled.' });
    }
    if (['jazzcash', 'easypaisa', 'card'].includes(input.payment_method)) {
      if (gatewayMode === 'coming_soon') {
        return res.status(400).json({
          error: `${input.payment_method.toUpperCase()} online checkout is coming soon. Please choose Bank Transfer (Bank Alfalah) or Cash on Delivery.`,
        });
      }
      if (gatewayMode === 'live') {
        if (input.payment_method === 'jazzcash' && !envStatus.jazzcashConfigured) {
          return res.status(400).json({ error: 'JazzCash live merchant credentials are not configured yet.' });
        }
        if (input.payment_method === 'easypaisa' && !envStatus.easypaisaConfigured) {
          return res.status(400).json({ error: 'Easypaisa live merchant credentials are not configured yet.' });
        }
      }
    }

    const deductedVariants: Array<{ variantId: number; productId: number; qty: number; prevStock: number }> = [];
    let creditUsed = 0;

    try {
      let subtotal = 0;
      let totalWeight = 0;
      const lineItems: Array<{
        product_id: number;
        variant_id: number;
        title: string;
        variant_title: string;
        sku: string;
        price: number;
        quantity: number;
        image: string;
        prevStock: number;
      }> = [];

      for (const reqItem of input.items) {
        const v = await mustMaybe<any>(
          supabase.from('product_variants').select('*').eq('id', reqItem.variant_id).maybeSingle()
        );
        if (!v) {
          throw new Error('One of the items in your bag is no longer available.');
        }
        const prod = await mustMaybe<any>(
          supabase
            .from('products')
            .select('id, title, status, deleted_at')
            .eq('id', v.product_id)
            .maybeSingle()
        );
        if (!prod || prod.status !== 'active' || prod.deleted_at) {
          throw new Error('One of the items in your bag is no longer available.');
        }
        if (v.track_inventory && !v.allow_backorder && v.stock_quantity < reqItem.quantity) {
          throw new Error(`Insufficient stock for ${prod.title} (${v.option1 || v.sku}). Only ${v.stock_quantity} left.`);
        }

        const firstImg = await mustMaybe<{ url: string }>(
          supabase
            .from('product_images')
            .select('url')
            .eq('product_id', prod.id)
            .order('position', { ascending: true })
            .limit(1)
            .maybeSingle()
        );

        subtotal += v.price * reqItem.quantity;
        totalWeight += (v.weight || 0.5) * reqItem.quantity;
        lineItems.push({
          product_id: v.product_id,
          variant_id: v.id,
          title: prod.title,
          variant_title: [v.option1, v.option2, v.option3].filter(Boolean).join(' / '),
          sku: v.sku,
          price: v.price,
          quantity: reqItem.quantity,
          image: firstImg?.url || 'svg:mandarin-shirt',
          prevStock: v.stock_quantity,
        });

        if (v.track_inventory) {
          const nextQty = Math.max(0, v.stock_quantity - reqItem.quantity);
          await mustExec(
            supabase
              .from('product_variants')
              .update({ stock_quantity: nextQty, updated_at: new Date().toISOString() })
              .eq('id', v.id)
          );
          await mustExec(
            supabase.from('stock_history').insert({
              variant_id: v.id,
              product_id: v.product_id,
              delta: -reqItem.quantity,
              previous_qty: v.stock_quantity,
              new_qty: nextQty,
              reason: 'order_checkout',
            })
          );
          deductedVariants.push({
            variantId: v.id,
            productId: v.product_id,
            qty: reqItem.quantity,
            prevStock: v.stock_quantity,
          });
        }
      }

      const cityZone = await mustMaybe<any>(
        supabase
          .from('shipping_zones')
          .select('*')
          .eq('city', input.city)
          .eq('is_active', 1)
          .maybeSingle()
      );
      const fallbackZone = !cityZone
        ? await mustMaybe<any>(
            supabase
              .from('shipping_zones')
              .select('*')
              .eq('city', 'Other')
              .eq('is_active', 1)
              .maybeSingle()
          )
        : null;
      const zone = cityZone || fallbackZone;

      const freeThreshold = zone?.free_shipping_above ?? settings.free_shipping_threshold ?? 5000;
      let shippingTotal =
        subtotal >= freeThreshold ? 0 : (zone?.base_rate ?? 250) + Math.floor(totalWeight) * (zone?.rate_per_kg ?? 50);

      let discountTotal = 0;
      const cleanCode = input.discount_code.trim().toUpperCase();
      if (cleanCode) {
        const gc = await mustMaybe<any>(
          supabase.from('gift_cards').select('*').eq('code', cleanCode).eq('is_active', 1).maybeSingle()
        );
        if (gc && gc.balance > 0) {
          discountTotal = Math.min(gc.balance, subtotal);
          await mustExec(
            supabase
              .from('gift_cards')
              .update({ balance: gc.balance - discountTotal, updated_at: new Date().toISOString() })
              .eq('id', gc.id)
          );
        } else {
          const disc = await mustMaybe<any>(
            supabase.from('discounts').select('*').eq('code', cleanCode).maybeSingle()
          );
          if (disc) {
            const calc = calculateDiscountAmount(disc, subtotal, lineItems, shippingTotal);
            if (calc.valid) {
              if (calc.freeShipping) {
                shippingTotal = 0;
              } else {
                discountTotal = calc.discountAmount;
              }
              await mustExec(
                supabase
                  .from('discounts')
                  .update({ used_count: Number(disc.used_count || 0) + 1, updated_at: new Date().toISOString() })
                  .eq('id', disc.id)
              );
            }
          }
        }
      }

      const taxable = Math.max(0, subtotal - discountTotal);
      const taxTotal = Math.round((taxable * (settings.tax_percent || 0)) / 100);
      const preCreditTotal = taxable + shippingTotal + taxTotal;

      if (input.use_store_credit && req.customer) {
        const custRow = await mustMaybe<{ store_credit: number }>(
          supabase.from('customers').select('store_credit').eq('id', req.customer.id).maybeSingle()
        );
        const availableCredit = Math.max(0, Number(custRow?.store_credit || 0));
        creditUsed = Math.min(availableCredit, preCreditTotal);
        if (creditUsed > 0) {
          await mustExec(
            supabase
              .from('customers')
              .update({
                store_credit: Math.max(0, availableCredit - creditUsed),
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.customer.id)
          );
        }
      }

      const total = Math.max(0, preCreditTotal - creditUsed);

      const lastOrder = await mustMaybe<{ id: number }>(
        supabase.from('orders').select('id').order('id', { ascending: false }).limit(1).maybeSingle()
      );
      const nextNum = 1001 + (lastOrder?.id || 0);
      const orderNumber = `#${nextNum}`;

      const isCod = input.payment_method === 'cod' && total > 0;
      const paymentStatus = total === 0 ? 'paid' : isCod ? 'cod' : 'pending';
      const orderStatus = total === 0 || isCod ? 'confirmed' : 'placed';
      const paymentDeadline =
        paymentStatus === 'pending' ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null;
      const paymentToken = crypto.randomBytes(24).toString('hex');

      const shippingAddr = {
        name: input.name,
        phone: normalizedPhone,
        address_line: input.address_line,
        city: input.city,
        province: input.province,
        postal_code: input.postal_code,
      };

      const insertedOrder = await must<{ id: number }>(
        supabase
          .from('orders')
          .insert({
            order_number: orderNumber,
            customer_id: req.customer?.id ?? null,
            email: input.email.toLowerCase(),
            phone: normalizedPhone,
            shipping_address: JSON.stringify(shippingAddr),
            subtotal,
            discount_total: discountTotal,
            shipping_total: shippingTotal,
            tax_total: taxTotal,
            credit_used: creditUsed,
            total,
            payment_method: input.payment_method,
            payment_status: paymentStatus,
            fulfillment_status: 'unfulfilled',
            order_status: orderStatus,
            notes: input.notes || '',
            discount_code: cleanCode || null,
            payment_deadline: paymentDeadline,
            payment_token: paymentToken,
            idempotency_key: input.idempotency_key || null,
          })
          .select('id')
          .single()
      );
      const orderId = insertedOrder.id;

      await mustExec(
        supabase.from('order_items').insert(
          lineItems.map((li) => ({
            order_id: orderId,
            product_id: li.product_id,
            variant_id: li.variant_id,
            title: li.title,
            variant_title: li.variant_title,
            sku: li.sku,
            price: li.price,
            quantity: li.quantity,
            image: li.image,
          }))
        )
      );

      await mustExec(
        supabase.from('order_events').insert({
          order_id: orderId,
          status: orderStatus,
          note: isCod
            ? 'Order confirmed (Cash on Delivery).'
            : total === 0
            ? 'Order confirmed (Paid via Store Credit).'
            : `Order placed via ${input.payment_method.toUpperCase()} — Pending Payment (24h window).`,
        })
      );

      if (req.customer) {
        const custStats = await mustMaybe<{ total_spent: number; orders_count: number }>(
          supabase.from('customers').select('total_spent, orders_count').eq('id', req.customer.id).maybeSingle()
        );
        await supabase
          .from('customers')
          .update({
            total_spent: Number(custStats?.total_spent || 0) + total,
            orders_count: Number(custStats?.orders_count || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', req.customer.id);
        await supabase
          .from('carts')
          .update({ items: '[]', discount_code: null, note: '', updated_at: new Date().toISOString() })
          .eq('customer_id', req.customer.id);
      } else {
        const guestSid = sanitizeSessionId(req.cookies?.[GUEST_SID_COOKIE] || input.session_id);
        if (guestSid) {
          await supabase
            .from('carts')
            .update({ items: '[]', discount_code: null, note: '', updated_at: new Date().toISOString() })
            .eq('session_id', guestSid)
            .is('customer_id', null);
        }
      }

      if (input.session_id || input.email) {
        const filters = [
          input.session_id ? `cart_id.eq.${input.session_id}` : '',
          input.email ? `email.eq.${input.email.toLowerCase()}` : '',
        ].filter(Boolean);
        if (filters.length > 0) {
          await supabase
            .from('abandoned_carts')
            .update({ recovered: 1, updated_at: new Date().toISOString() })
            .or(filters.join(','));
        }
      }

      const affectedPidSet = new Set(deductedVariants.map((d) => d.productId));
      for (const pid of affectedPidSet) {
        await syncProductExplicitColumns(pid);
      }

      const orderResult = {
        id: orderId,
        order_number: orderNumber,
        subtotal,
        discount_total: discountTotal,
        shipping_total: shippingTotal,
        tax_total: taxTotal,
        credit_used: creditUsed,
        total,
        payment_method: input.payment_method,
        payment_status: paymentStatus,
        order_status: orderStatus,
        payment_deadline: paymentDeadline,
        payment_token: paymentToken,
        shipping_address: shippingAddr,
        items: lineItems,
      };

      setOrderAccessCookie(res, req, orderResult.order_number, orderResult.payment_token);

      const baseUrl = getBaseUrl(req);
      const payUrl = `${baseUrl}/payment/${encodeURIComponent(orderResult.order_number)}`;
      const emailLogsToInsert = [
        orderResult.payment_status === 'pending'
          ? {
              recipient: input.email.toLowerCase(),
              subject: `Complete Payment for Order ${orderResult.order_number} — Outfits By KD`,
              template: 'order_payment_pending',
              body_preview: `Thank you ${input.name}! Order ${orderResult.order_number} (Rs. ${orderResult.total.toLocaleString()}) is reserved for 24 hours. Pay Now: ${payUrl}`,
            }
          : {
              recipient: input.email.toLowerCase(),
              subject: `Order ${orderResult.order_number} Confirmed — Outfits By KD`,
              template: 'order_confirmation',
              body_preview: `Thank you ${input.name}! Order ${orderResult.order_number} is Confirmed (${orderResult.payment_status === 'cod' ? 'Cash on Delivery' : 'Paid'}). Payable Total: Rs. ${orderResult.total.toLocaleString()} to ${input.city}.`,
            },
        {
          recipient: settings.contact_email || 'concierge@outfitsbykd.pk',
          subject: `New Order ${orderResult.order_number} (Rs. ${orderResult.total.toLocaleString()})`,
          template: 'admin_new_order',
          body_preview: `${input.name} (${input.city}) ordered ${orderResult.items.length} line item(s) via ${input.payment_method} [${orderResult.payment_status}].`,
        },
      ];
      await supabase.from('email_logs').insert(emailLogsToInsert);

      res.json({ order: orderResult });
    } catch (err: any) {
      // Compensation rollback for deducted stock / store credit if checkout aborted mid-way
      for (const dv of deductedVariants) {
        try {
          await supabase
            .from('product_variants')
            .update({ stock_quantity: dv.prevStock, updated_at: new Date().toISOString() })
            .eq('id', dv.variantId);
          await supabase.from('stock_history').insert({
            variant_id: dv.variantId,
            product_id: dv.productId,
            delta: dv.qty,
            previous_qty: Math.max(0, dv.prevStock - dv.qty),
            new_qty: dv.prevStock,
            reason: 'checkout_rollback',
          });
        } catch {
          // ignore cleanup failure
        }
      }
      if (creditUsed > 0 && req.customer) {
        try {
          const cur = await mustMaybe<{ store_credit: number }>(
            supabase.from('customers').select('store_credit').eq('id', req.customer.id).maybeSingle()
          );
          if (cur) {
            await supabase
              .from('customers')
              .update({ store_credit: Number(cur.store_credit || 0) + creditUsed })
              .eq('id', req.customer.id);
          }
        } catch {
          // ignore cleanup failure
        }
      }
      res.status(400).json({ error: err?.message || 'Unable to process checkout.' });
    }
  })
);

// --- Customer Order Payment Page Endpoints (Strictly Owner-Authorized) ---
app.get(
  '/api/orders/:orderNumber/payment',
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    await processPaymentDeadlines();
    const supabase = getDb();
    const orderNumber = normalizeOrderNumberParam(req.params.orderNumber);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const access = authorizeOrderPaymentAccess(req, order);
    if (access === 'forbidden') {
      return res.status(403).json({ error: 'You are not authorized to view payment details for this order.' });
    }
    if (access === 'needs_verification') {
      return res.status(401).json({
        error: 'Please verify your email and mobile number to access payment details for this order.',
        needsVerification: true,
        order_number: order.order_number,
      });
    }

    const [rawSettings, items, events] = await Promise.all([
      getRawSiteSettingsRow(),
      must<any[]>(supabase.from('order_items').select('*').eq('order_id', order.id)),
      must<any[]>(
        supabase
          .from('order_events')
          .select('*')
          .eq('order_id', order.id)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      ),
    ]);

    res.json({
      order: {
        ...sanitizeOrderForClient(order),
        items,
        events,
      },
      bank_details: resolveBankDetails(rawSettings),
      gateway_mode: getEffectiveGatewayMode(rawSettings),
      gateway_status: getGatewayEnvStatus(),
      whatsapp_number: rawSettings?.whatsapp_number || '923709317114',
    });
  })
);

app.post(
  '/api/orders/:orderNumber/verify-access',
  rateLimit('order_verify', 12, 60_000),
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const supabase = getDb();
    const orderNumber = normalizeOrderNumberParam(req.params.orderNumber);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    if (req.customer && order.customer_id && req.customer.id !== order.customer_id) {
      return res.status(403).json({ error: 'You are not authorized to access this order.' });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = normalizePkMobile(String(req.body?.phone || ''));
    const orderPhone = normalizePkMobile(order.phone || '');

    if (!email || email !== String(order.email || '').toLowerCase() || !phone || phone !== orderPhone) {
      return res.status(403).json({ error: 'Email and mobile number do not match this order.' });
    }

    let token = order.payment_token;
    if (!token) {
      token = crypto.randomBytes(24).toString('hex');
      await mustExec(supabase.from('orders').update({ payment_token: token }).eq('id', order.id));
    }
    setOrderAccessCookie(res, req, order.order_number, token);
    res.json({ ok: true, payment_token: token });
  })
);

app.post(
  '/api/orders/:orderNumber/payment-proof',
  rateLimit('payment_proof', 12, 60_000),
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    await processPaymentDeadlines();
    const supabase = getDb();
    const orderNumber = normalizeOrderNumberParam(req.params.orderNumber);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const access = authorizeOrderPaymentAccess(req, order);
    if (access === 'forbidden') {
      return res.status(403).json({ error: 'You are not authorized to submit payment for this order.' });
    }
    if (access === 'needs_verification') {
      return res.status(401).json({ error: 'Order ownership verification required.', needsVerification: true });
    }

    if (order.order_status === 'cancelled') {
      return res.status(400).json({ error: 'This order has been cancelled and can no longer accept payment.' });
    }
    if (order.payment_status === 'paid' || order.payment_status === 'cod') {
      return res.status(400).json({ error: 'Payment has already been completed for this order.' });
    }
    if (order.payment_status === 'awaiting_verification') {
      return res.status(400).json({ error: 'Payment proof has already been submitted and is awaiting verification.' });
    }
    if (order.payment_deadline && new Date(order.payment_deadline).getTime() <= Date.now()) {
      await processPaymentDeadlines(true);
      return res.status(400).json({ error: 'The 24-hour payment deadline for this order has expired.' });
    }

    const parsed = z
      .object({
        transaction_id: z.string().trim().min(4, 'Enter a valid Transaction ID (minimum 4 characters)').max(100),
        screenshot: z.string().min(30, 'Payment screenshot image is required'),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment proof data.' });
    }

    const match = parsed.data.screenshot.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Screenshot must be a valid JPEG, PNG, or WebP image.' });
    }

    const mimeSubtype = match[1] === 'png' ? 'png' : match[1] === 'webp' ? 'webp' : 'jpeg';
    const ext = match[1] === 'png' ? '.png' : match[1] === 'webp' ? '.webp' : '.jpg';
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Screenshot image must be smaller than 5 MB.' });
    }

    const filename = `proof_${order.id}_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
    const storedObjectPath = await uploadBufferToStorage(
      PROOFS_BUCKET,
      filename,
      buffer,
      `image/${mimeSubtype}`,
      true
    );

    const nowIso = new Date().toISOString();
    await mustExec(
      supabase
        .from('orders')
        .update({
          payment_method: 'bank_transfer',
          payment_status: 'awaiting_verification',
          payment_reference: parsed.data.transaction_id,
          payment_proof_url: storedObjectPath,
          payment_submitted_at: nowIso,
          payment_rejected_reason: null,
          updated_at: nowIso,
        })
        .eq('id', order.id)
    );

    await mustExec(
      supabase.from('order_events').insert({
        order_id: order.id,
        status: 'awaiting_verification',
        note: `Bank Transfer proof submitted (TID: ${parsed.data.transaction_id})`,
      })
    );

    const rawSettings = await getRawSiteSettingsRow();
    await supabase.from('email_logs').insert([
      {
        recipient: order.email,
        subject: `Payment Proof Received for Order ${order.order_number} — Outfits By KD`,
        template: 'payment_proof_submitted',
        body_preview: `We received your Bank Transfer proof (TID: ${parsed.data.transaction_id}) for Order ${order.order_number}. Our team will verify and confirm shortly.`,
      },
      {
        recipient: rawSettings?.contact_email || 'concierge@outfitsbykd.pk',
        subject: `Verify Payment: Order ${order.order_number} (Rs. ${Number(order.total).toLocaleString()})`,
        template: 'admin_payment_proof_alert',
        body_preview: `Customer submitted TID ${parsed.data.transaction_id} for Order ${order.order_number}. Review in Admin -> Pending Payments.`,
      },
    ]);

    const [updated, items, events] = await Promise.all([
      mustMaybe<any>(supabase.from('orders').select('*').eq('id', order.id).maybeSingle()),
      must<any[]>(supabase.from('order_items').select('*').eq('order_id', order.id)),
      must<any[]>(
        supabase
          .from('order_events')
          .select('*')
          .eq('order_id', order.id)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      ),
    ]);

    res.json({
      ok: true,
      order: {
        ...sanitizeOrderForClient(updated),
        items,
        events,
      },
    });
  })
);

// --- Protected Payment Proof Image Endpoint (HMAC-Signed URL OR Staff Auth, backed by Private Storage) ---
app.get(
  '/api/payment-proofs/:filename',
  asyncHandler(async (req, res) => {
    const cleanName = sanitizeProofObjectName(String(req.params.filename || '').trim());
    if (!cleanName) {
      return res.status(400).json({ error: 'Invalid proof filename.' });
    }

    const exp = String(req.query.exp || '');
    const sig = String(req.query.sig || '');
    const staffPayload = extractBearerOrCookie(req, 'zayr_admin_session');
    const isStaff = Boolean(staffPayload && staffPayload.kind === 'staff');
    const hasSignedUrl = verifyProofAccess(cleanName, exp, sig);

    if (!isStaff && !hasSignedUrl) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const downloaded = await downloadStorageBuffer(PROOFS_BUCKET, cleanName);
    if (!downloaded) {
      return res.status(404).json({ error: 'Payment proof not found.' });
    }

    const ext = path.extname(cleanName).toLowerCase();
    const contentType =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
        ? 'image/webp'
        : downloaded.contentType !== 'application/octet-stream'
        ? downloaded.contentType
        : 'image/jpeg';

    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(downloaded.buffer);
  })
);

// --- JazzCash & Easypaisa Hosted Checkout Initiation & Signed Callbacks ---
app.post(
  '/api/gateway/initiate',
  rateLimit('gateway_init', 15, 60_000),
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    await processPaymentDeadlines();
    const supabase = getDb();
    const parsed = z
      .object({
        order_number: z.string().min(1),
        gateway: z.enum(['jazzcash', 'easypaisa', 'card']),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment gateway request.' });

    const orderNumber = normalizeOrderNumberParam(parsed.data.order_number);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const access = authorizeOrderPaymentAccess(req, order);
    if (access === 'forbidden') return res.status(403).json({ error: 'Access denied.' });
    if (access === 'needs_verification') {
      return res.status(401).json({ error: 'Order verification required.', needsVerification: true });
    }

    if (order.order_status === 'cancelled') {
      return res.status(400).json({ error: 'Cancelled order cannot be paid.' });
    }
    if (order.payment_status === 'paid' || order.payment_status === 'cod') {
      return res.status(400).json({ error: 'Order is already paid.' });
    }
    if (order.payment_status === 'awaiting_verification') {
      return res.status(400).json({ error: 'Bank Transfer proof is already awaiting verification.' });
    }

    const rawSettings = await getRawSiteSettingsRow();
    const gatewayMode = getEffectiveGatewayMode(rawSettings);
    const envStatus = getGatewayEnvStatus();
    if (gatewayMode === 'coming_soon') {
      return res.status(400).json({ error: 'Online gateway is coming soon. Please use Bank Transfer (Bank Alfalah).' });
    }
    if (gatewayMode === 'live') {
      if (parsed.data.gateway === 'jazzcash' && !envStatus.jazzcashConfigured) {
        return res.status(400).json({ error: 'JazzCash merchant credentials are not configured in environment.' });
      }
      if (parsed.data.gateway === 'easypaisa' && !envStatus.easypaisaConfigured) {
        return res.status(400).json({ error: 'Easypaisa merchant credentials are not configured in environment.' });
      }
      if (parsed.data.gateway === 'card') {
        return res.status(400).json({ error: 'Card gateway is not configured in live mode yet.' });
      }
    }

    const txnRefNo = `KD${Date.now()}${order.id}`;
    const baseUrl = getBaseUrl(req);
    const built =
      parsed.data.gateway === 'easypaisa'
        ? buildEasypaisaCheckoutPayload({
            orderNumber: order.order_number,
            amountPkr: order.total,
            customerEmail: order.email,
            customerPhone: order.phone,
            baseUrl,
            mode: gatewayMode,
            txnRefNo,
          })
        : buildJazzCashCheckoutPayload({
            orderNumber: order.order_number,
            amountPkr: order.total,
            customerEmail: order.email,
            customerPhone: order.phone,
            baseUrl,
            mode: gatewayMode,
            txnRefNo,
          });

    await mustExec(
      supabase
        .from('orders')
        .update({
          payment_method: parsed.data.gateway,
          gateway_transaction_id: txnRefNo,
          updated_at: new Date().toISOString(),
        })
        .eq('id', order.id)
    );

    if (gatewayMode === 'sandbox') {
      return res.json({
        mode: 'sandbox',
        gateway: parsed.data.gateway,
        order_number: order.order_number,
        amount: order.total,
        gateway_transaction_id: txnRefNo,
        signature_preview: String(built.fields.pp_SecureHash || built.fields.merchantHashedReq || '').slice(0, 20),
      });
    }

    return res.json({
      mode: 'redirect',
      gateway: parsed.data.gateway,
      actionUrl: built.actionUrl,
      fields: built.fields,
    });
  })
);

app.post(
  '/api/gateway/sandbox/complete',
  rateLimit('gateway_sandbox', 20, 60_000),
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const supabase = getDb();
    const rawSettings = await getRawSiteSettingsRow();
    if (getEffectiveGatewayMode(rawSettings) !== 'sandbox') {
      return res.status(403).json({ error: 'Sandbox gateway completion is only allowed in sandbox mode.' });
    }

    const parsed = z
      .object({
        order_number: z.string().min(1),
        gateway: z.enum(['jazzcash', 'easypaisa', 'card']),
        outcome: z.enum(['success', 'failure']),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid sandbox completion request.' });

    const orderNumber = normalizeOrderNumberParam(parsed.data.order_number);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const access = authorizeOrderPaymentAccess(req, order);
    if (access === 'forbidden') return res.status(403).json({ error: 'Access denied.' });
    if (access === 'needs_verification') {
      return res.status(401).json({ error: 'Order verification required.', needsVerification: true });
    }
    if (order.order_status === 'cancelled') {
      return res.status(400).json({ error: 'Cancelled orders cannot accept payment.' });
    }
    if (order.payment_status === 'paid') {
      return res.status(400).json({ error: 'Order is already marked Paid.' });
    }

    const txnId = order.gateway_transaction_id || `SBX${Date.now()}${order.id}`;
    const isSuccess = parsed.data.outcome === 'success';

    if (parsed.data.gateway === 'easypaisa') {
      const key = getEasypaisaSecretForMode('sandbox');
      const callbackParams: Record<string, string> = {
        orderRefNum: order.order_number.replace(/^#/, ''),
        transactionId: txnId,
        status: isSuccess ? '0000' : '0002',
        amount: Number(order.total).toFixed(2),
      };
      const signed = crypto
        .createHmac('sha256', key)
        .update(
          Object.keys(callbackParams)
            .sort()
            .map((k) => `${k}=${callbackParams[k]}`)
            .join('&')
        )
        .digest('hex')
        .toUpperCase();
      callbackParams.merchantHashedReq = signed;
      if (!verifyEasypaisaHash(callbackParams, key)) {
        return res.status(500).json({ error: 'Sandbox Easypaisa signature verification error.' });
      }
    } else {
      const salt = getJazzCashSecretForMode('sandbox');
      const callbackParams: Record<string, string> = {
        pp_TxnRefNo: txnId,
        pp_BillReference: order.order_number.replace(/^#/, ''),
        pp_Amount: String(Math.round(order.total * 100)),
        pp_ResponseCode: isSuccess ? '000' : '124',
        pp_ResponseMessage: isSuccess ? 'Sandbox Approved' : 'Sandbox Payment Declined',
      };
      const sortedVals = Object.keys(callbackParams)
        .filter((k) => k.startsWith('pp_'))
        .sort()
        .map((k) => callbackParams[k])
        .join('&');
      callbackParams.pp_SecureHash = crypto
        .createHmac('sha256', salt)
        .update(`${salt}&${sortedVals}`)
        .digest('hex')
        .toUpperCase();
      if (!verifyJazzCashHash(callbackParams, salt)) {
        return res.status(500).json({ error: 'Sandbox JazzCash signature verification error.' });
      }
    }

    const nowIso = new Date().toISOString();
    if (isSuccess) {
      await mustExec(
        supabase
          .from('orders')
          .update({
            payment_method: parsed.data.gateway,
            payment_status: 'paid',
            order_status: order.order_status === 'placed' ? 'confirmed' : order.order_status,
            payment_reference: txnId,
            gateway_transaction_id: txnId,
            payment_verified_at: nowIso,
            payment_rejected_reason: null,
            updated_at: nowIso,
          })
          .eq('id', order.id)
      );
      await mustExec(
        supabase.from('order_events').insert({
          order_id: order.id,
          status: 'confirmed',
          note: `${parsed.data.gateway.toUpperCase()} sandbox payment verified (${txnId}).`,
        })
      );
      await supabase.from('email_logs').insert({
        recipient: order.email,
        subject: `Payment Confirmed for Order ${order.order_number} — Outfits By KD`,
        template: 'payment_verified',
        body_preview: `Your ${parsed.data.gateway.toUpperCase()} payment (${txnId}) for Order ${order.order_number} was successful and your order is confirmed.`,
      });
    } else {
      await mustExec(
        supabase
          .from('orders')
          .update({
            payment_method: parsed.data.gateway,
            payment_status: 'failed',
            gateway_transaction_id: txnId,
            payment_rejected_reason: 'Gateway declined test transaction. Please retry or use Bank Transfer.',
            updated_at: nowIso,
          })
          .eq('id', order.id)
      );
      await mustExec(
        supabase.from('order_events').insert({
          order_id: order.id,
          status: 'payment_failed',
          note: `${parsed.data.gateway.toUpperCase()} sandbox transaction failed (${txnId}).`,
        })
      );
    }

    const [updated, items, events] = await Promise.all([
      mustMaybe<any>(supabase.from('orders').select('*').eq('id', order.id).maybeSingle()),
      must<any[]>(supabase.from('order_items').select('*').eq('order_id', order.id)),
      must<any[]>(
        supabase
          .from('order_events')
          .select('*')
          .eq('order_id', order.id)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      ),
    ]);
    return res.json({
      ok: isSuccess,
      order: { ...sanitizeOrderForClient(updated), items, events },
    });
  })
);

app.post(
  '/api/gateway/jazzcash/return',
  asyncHandler(async (req, res) => {
    const supabase = getDb();
    const payload = req.body || {};
    const rawSettings = await getRawSiteSettingsRow();
    const mode = getEffectiveGatewayMode(rawSettings);
    const salt = getJazzCashSecretForMode(mode);

    if (!verifyJazzCashHash(payload, salt)) {
      return res.status(401).json({ error: 'Invalid JazzCash response signature.' });
    }

    const orderNumRaw = String(payload.pp_BillReference || payload.order_number || '').trim();
    const orderNumber = normalizeOrderNumberParam(orderNumRaw);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const isSuccess = String(payload.pp_ResponseCode || '') === '000';
    const txnId = String(payload.pp_TxnRefNo || order.gateway_transaction_id || '');
    const safeRedirectUrl = `/payment/${encodeURIComponent(order.order_number)}?gateway=jazzcash&result=${isSuccess ? 'success' : 'failed'}`;

    if (order.payment_status === 'paid') {
      return res.redirect(302, safeRedirectUrl);
    }

    const nowIso = new Date().toISOString();
    if (isSuccess) {
      await mustExec(
        supabase
          .from('orders')
          .update({
            payment_method: 'jazzcash',
            payment_status: 'paid',
            order_status: order.order_status === 'placed' ? 'confirmed' : order.order_status,
            payment_reference: txnId,
            gateway_transaction_id: txnId,
            gateway_raw_response: JSON.stringify({ code: payload.pp_ResponseCode, txnId }),
            payment_verified_at: nowIso,
            payment_rejected_reason: null,
            updated_at: nowIso,
          })
          .eq('id', order.id)
      );
      await mustExec(
        supabase.from('order_events').insert({
          order_id: order.id,
          status: 'confirmed',
          note: `JazzCash payment verified (${txnId}).`,
        })
      );
      await supabase.from('email_logs').insert({
        recipient: order.email,
        subject: `Payment Confirmed for Order ${order.order_number} — Outfits By KD`,
        template: 'payment_verified',
        body_preview: `Your JazzCash payment (${txnId}) for Order ${order.order_number} is confirmed.`,
      });
    } else {
      const msg = String(payload.pp_ResponseMessage || 'JazzCash payment was not completed.');
      await mustExec(
        supabase
          .from('orders')
          .update({
            payment_method: 'jazzcash',
            payment_status: 'failed',
            gateway_transaction_id: txnId,
            gateway_raw_response: JSON.stringify({ code: payload.pp_ResponseCode, msg }),
            payment_rejected_reason: msg,
            updated_at: nowIso,
          })
          .eq('id', order.id)
      );
      await mustExec(
        supabase.from('order_events').insert({
          order_id: order.id,
          status: 'payment_failed',
          note: `JazzCash payment failed: ${msg}`,
        })
      );
    }

    return res.redirect(302, safeRedirectUrl);
  })
);

const handleEasypaisaReturn = asyncHandler(async (req, res) => {
  const supabase = getDb();
  const payload = Object.keys(req.body || {}).length > 0 ? req.body : req.query || {};
  const rawSettings = await getRawSiteSettingsRow();
  const mode = getEffectiveGatewayMode(rawSettings);
  const hashKey = getEasypaisaSecretForMode(mode);

  if (!verifyEasypaisaHash(payload as Record<string, unknown>, hashKey)) {
    return res.status(401).json({ error: 'Invalid Easypaisa response signature.' });
  }

  const orderNumRaw = String((payload as any).orderRefNum || (payload as any).order_number || '').trim();
  const orderNumber = normalizeOrderNumberParam(orderNumRaw);
  const order = await mustMaybe<any>(
    supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
  );
  if (!order) return res.status(404).json({ error: 'Order not found.' });

  const statusCode = String((payload as any).status || (payload as any).responseCode || '');
  const isSuccess = statusCode === '0000' || statusCode === '000';
  const txnId = String((payload as any).transactionId || order.gateway_transaction_id || '');
  const safeRedirectUrl = `/payment/${encodeURIComponent(order.order_number)}?gateway=easypaisa&result=${isSuccess ? 'success' : 'failed'}`;

  if (order.payment_status === 'paid') {
    return res.redirect(302, safeRedirectUrl);
  }

  const nowIso = new Date().toISOString();
  if (isSuccess) {
    await mustExec(
      supabase
        .from('orders')
        .update({
          payment_method: 'easypaisa',
          payment_status: 'paid',
          order_status: order.order_status === 'placed' ? 'confirmed' : order.order_status,
          payment_reference: txnId,
          gateway_transaction_id: txnId,
          gateway_raw_response: JSON.stringify({ status: statusCode, txnId }),
          payment_verified_at: nowIso,
          payment_rejected_reason: null,
          updated_at: nowIso,
        })
        .eq('id', order.id)
    );
    await mustExec(
      supabase.from('order_events').insert({
        order_id: order.id,
        status: 'confirmed',
        note: `Easypaisa payment verified (${txnId}).`,
      })
    );
    await supabase.from('email_logs').insert({
      recipient: order.email,
      subject: `Payment Confirmed for Order ${order.order_number} — Outfits By KD`,
      template: 'payment_verified',
      body_preview: `Your Easypaisa payment (${txnId}) for Order ${order.order_number} is confirmed.`,
    });
  } else {
    const msg = String((payload as any).desc || (payload as any).message || 'Easypaisa payment was not completed.');
    await mustExec(
      supabase
        .from('orders')
        .update({
          payment_method: 'easypaisa',
          payment_status: 'failed',
          gateway_transaction_id: txnId,
          gateway_raw_response: JSON.stringify({ status: statusCode, msg }),
          payment_rejected_reason: msg,
          updated_at: nowIso,
        })
        .eq('id', order.id)
    );
    await mustExec(
      supabase.from('order_events').insert({
        order_id: order.id,
        status: 'payment_failed',
        note: `Easypaisa payment failed: ${msg}`,
      })
    );
  }

  return res.redirect(302, safeRedirectUrl);
});

app.post('/api/gateway/easypaisa/return', handleEasypaisaReturn);
app.get('/api/gateway/easypaisa/return', handleEasypaisaReturn);

// --- Payment Webhook (Strict Mandatory HMAC-SHA256 Verification) ---
app.post(
  '/api/payment/webhook',
  asyncHandler(async (req, res) => {
    const sig = String(req.headers['x-payment-signature'] || '').trim();
    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() || '';
    if (!secret) {
      return res.status(503).json({ error: 'Payment webhook secret is not configured.' });
    }
    const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body || {})).digest('hex');
    if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return res.status(401).json({ error: 'Invalid or missing webhook signature.' });
    }

    const parsed = z
      .object({
        order_number: z.string().min(1),
        payment_status: z.enum(['paid', 'failed']),
        transaction_id: z.string().optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid webhook payload.' });

    const supabase = getDb();
    const orderNumber = normalizeOrderNumberParam(parsed.data.order_number);
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    if (order.payment_status === 'paid') {
      return res.json({ ok: true, alreadyPaid: true });
    }

    const nowIso = new Date().toISOString();
    if (parsed.data.payment_status === 'paid') {
      await mustExec(
        supabase
          .from('orders')
          .update({
            payment_status: 'paid',
            order_status: order.order_status === 'placed' ? 'confirmed' : order.order_status,
            payment_reference: parsed.data.transaction_id || order.payment_reference || null,
            gateway_transaction_id: parsed.data.transaction_id || order.gateway_transaction_id || null,
            payment_verified_at: nowIso,
            payment_rejected_reason: null,
            updated_at: nowIso,
          })
          .eq('id', order.id)
      );
      await mustExec(
        supabase.from('order_events').insert({
          order_id: order.id,
          status: 'confirmed',
          note: `Payment confirmed via webhook${parsed.data.transaction_id ? ` (${parsed.data.transaction_id})` : ''}.`,
        })
      );
    } else {
      await mustExec(
        supabase
          .from('orders')
          .update({
            payment_status: 'failed',
            payment_rejected_reason: 'Gateway reported payment failure',
            updated_at: nowIso,
          })
          .eq('id', order.id)
      );
      await mustExec(
        supabase.from('order_events').insert({
          order_id: order.id,
          status: 'payment_failed',
          note: 'Gateway reported payment failure via webhook.',
        })
      );
    }

    res.json({ ok: true });
  })
);

// --- Order Tracking & Returns ---
app.post(
  '/api/orders/track',
  asyncHandler(async (req, res) => {
    await processPaymentDeadlines();
    const supabase = getDb();
    const rawNum = String(req.body?.order_number || '').trim();
    const orderNumber = rawNum.startsWith('#') ? rawNum : `#${rawNum}`;
    const contact = String(req.body?.contact || '').trim().toLowerCase();

    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle()
    );
    if (!order) return res.status(404).json({ error: 'No order found with that order number.' });

    const emailMatch = String(order.email || '').toLowerCase() === contact;
    const phoneMatch =
      normalizePkMobile(order.phone) === normalizePkMobile(contact) && contact.replace(/\D/g, '').length >= 7;
    if (!emailMatch && !phoneMatch) {
      return res.status(403).json({ error: 'Email or phone number does not match this order.' });
    }

    let token = order.payment_token;
    if (!token) {
      token = crypto.randomBytes(24).toString('hex');
      await mustExec(supabase.from('orders').update({ payment_token: token }).eq('id', order.id));
    }
    setOrderAccessCookie(res, req, order.order_number, token);

    const [items, events, returns] = await Promise.all([
      must<any[]>(supabase.from('order_items').select('*').eq('order_id', order.id)),
      must<any[]>(
        supabase
          .from('order_events')
          .select('*')
          .eq('order_id', order.id)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      ),
      must<any[]>(supabase.from('returns').select('*').eq('order_id', order.id)),
    ]);

    res.json({
      order: {
        ...sanitizeOrderForClient(order),
        payment_token: token,
        items,
        events,
        returns,
      },
    });
  })
);

app.post(
  '/api/returns',
  rateLimit('returns', 10, 60_000),
  asyncHandler(async (req, res) => {
    const supabase = getDb();
    const { order_number, email, items, reason, photo } = req.body || {};
    const order = await mustMaybe<any>(
      supabase.from('orders').select('*').eq('order_number', String(order_number || '')).maybeSingle()
    );
    if (!order || String(order.email || '').toLowerCase() !== String(email || '').toLowerCase()) {
      return res.status(404).json({ error: 'Matching order not found.' });
    }
    const settings = await getSiteSettings();
    const returnDays = Math.max(1, Number(settings.return_days || 7));
    const refTimestamp = Date.parse(order.updated_at || order.created_at);
    if (order.fulfillment_status === 'delivered' && Number.isFinite(refTimestamp)) {
      const daysElapsed = (Date.now() - refTimestamp) / (1000 * 60 * 60 * 24);
      if (daysElapsed > returnDays) {
        return res.status(400).json({
          error: `Exchange or return is allowed within ${returnDays} days of delivery only. No exchange or return after ${returnDays} days.`,
        });
      }
    }
    const refundEstimate = Array.isArray(items)
      ? items.reduce((sum: number, i: any) => sum + Number(i.price || 0) * Number(i.quantity || 1), 0)
      : order.total;

    const inserted = await must<{ id: number }>(
      supabase
        .from('returns')
        .insert({
          order_id: order.id,
          order_number: order.order_number,
          customer_email: order.email,
          items: JSON.stringify(items || []),
          reason: reason || 'Size / Fit issue',
          photo: photo || null,
          status: 'requested',
          refund_amount: refundEstimate,
        })
        .select('id')
        .single()
    );
    res.json({ id: inserted.id, status: 'requested' });
  })
);

// --- Reviews, Back in Stock, Newsletter, Contact ---
app.post(
  '/api/reviews',
  rateLimit('reviews', 10, 60_000),
  attachCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        product_id: z.number().int().positive(),
        author_name: z.string().min(2).max(80),
        rating: z.number().int().min(1).max(5),
        title: z.string().max(120).optional().default(''),
        body: z.string().min(5).max(1500),
        photos: z.array(z.string()).max(3).optional().default([]),
      })
      .safeParse(req.body);

    if (!parsed.success) return res.status(400).json({ error: 'Please complete all review fields.' });

    const supabase = getDb();
    let verified = false;
    if (req.customer) {
      const custOrders = await must<Array<{ id: number }>>(
        supabase.from('orders').select('id').eq('customer_id', req.customer.id)
      );
      if (custOrders.length > 0) {
        const match = await mustMaybe<{ id: number }>(
          supabase
            .from('order_items')
            .select('id')
            .eq('product_id', parsed.data.product_id)
            .in(
              'order_id',
              custOrders.map((o) => o.id)
            )
            .limit(1)
            .maybeSingle()
        );
        verified = Boolean(match);
      }
    }

    await mustExec(
      supabase.from('reviews').insert({
        product_id: parsed.data.product_id,
        customer_id: req.customer?.id ?? null,
        author_name: parsed.data.author_name,
        rating: parsed.data.rating,
        title: parsed.data.title,
        body: parsed.data.body,
        photos: JSON.stringify(parsed.data.photos),
        status: 'pending',
        verified_purchase: verified ? 1 : 0,
      })
    );

    res.json({ ok: true, message: 'Thank you. Your review has been submitted for studio moderation.' });
  })
);

app.post(
  '/api/back-in-stock',
  rateLimit('bis', 15, 60_000),
  asyncHandler(async (req, res) => {
    const { variant_id, product_id, contact } = req.body || {};
    if (!variant_id || !contact) return res.status(400).json({ error: 'Email or WhatsApp number is required.' });
    if (!isSupabaseServerConfigured()) {
      return res.json({ ok: true, message: 'You will be notified as soon as this size is restocked.' });
    }
    await mustExec(
      getDb().from('back_in_stock_requests').insert({
        variant_id: Number(variant_id),
        product_id: Number(product_id),
        contact: String(contact).trim(),
      })
    );
    res.json({ ok: true, message: 'You will be notified as soon as this size is restocked.' });
  })
);

app.post(
  '/api/newsletter',
  rateLimit('newsletter', 15, 60_000),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (!isSupabaseServerConfigured()) {
      return res.json({ ok: true, message: 'Welcome to Outfits By KD. Use WELCOME10 for 10% off.' });
    }
    const email = parsed.data.email.toLowerCase();
    const supabase = getDb();
    const exists = await mustMaybe<{ id: number }>(
      supabase.from('newsletter_subscribers').select('id').eq('email', email).maybeSingle()
    );
    if (exists) {
      return res.json({ ok: true, alreadySubscribed: true, message: 'You are already on our studio dispatch list.' });
    }
    await mustExec(supabase.from('newsletter_subscribers').insert({ email }));
    res.json({ ok: true, message: 'Welcome to Outfits By KD. Use WELCOME10 for 10% off.' });
  })
);

app.post(
  '/api/contact',
  rateLimit('contact', 10, 60_000),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        email: z.string().optional().default(''),
        phone: z.string().min(3),
        message: z.string().min(3),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please complete all required fields.' });
    if (!isSupabaseServerConfigured()) {
      return res.json({ ok: true });
    }
    await mustExec(
      getDb().from('contact_messages').insert({
        name: parsed.data.name,
        email: parsed.data.email || '',
        phone: parsed.data.phone,
        message: parsed.data.message,
      })
    );
    res.json({ ok: true });
  })
);

// --- Blog & Pages ---
app.get(
  '/api/blog',
  asyncHandler(async (_req, res) => {
    if (!isSupabaseServerConfigured()) {
      return res.json({ posts: getPreviewBlogPosts() });
    }
    const posts = await must<any[]>(
      getDb().from('blog_posts').select('*').order('published_at', { ascending: false })
    );
    res.json({ posts });
  })
);

app.get(
  '/api/blog/:slug',
  asyncHandler(async (req, res) => {
    if (!isSupabaseServerConfigured()) {
      const preview = getPreviewBlogPost(req.params.slug);
      if (!preview) return res.status(404).json({ error: 'Article not found.' });
      return res.json(preview);
    }
    const supabase = getDb();
    const [post, related] = await Promise.all([
      mustMaybe<any>(supabase.from('blog_posts').select('*').eq('slug', req.params.slug).maybeSingle()),
      must<any[]>(
        supabase
          .from('blog_posts')
          .select('*')
          .neq('slug', req.params.slug)
          .order('published_at', { ascending: false })
          .limit(3)
      ),
    ]);
    if (!post) return res.status(404).json({ error: 'Article not found.' });
    res.json({ post, related });
  })
);

app.get(
  '/api/pages/:slug',
  asyncHandler(async (req, res) => {
    if (!isSupabaseServerConfigured()) {
      const page = getPreviewStaticPage(req.params.slug);
      if (!page) return res.status(404).json({ error: 'Page not found.' });
      return res.json({ page });
    }
    const page = await mustMaybe<any>(
      getDb().from('pages').select('*').eq('slug', req.params.slug).maybeSingle()
    );
    if (!page) return res.status(404).json({ error: 'Page not found.' });
    res.json({ page });
  })
);

// --- Customer Authentication & Account Dashboard ---
app.post(
  '/api/auth/signup',
  rateLimit('auth_signup', 10, 60_000),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        email: z.string().email(),
        phone: z.string().optional().default(''),
        password: z.string().min(8),
        accepts_marketing: z.boolean().optional().default(true),
        guest_session_id: z.string().optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup fields.' });
    }

    const supabase = getDb();
    const email = parsed.data.email.toLowerCase();
    const exists = await mustMaybe<{ id: number }>(
      supabase.from('customers').select('id').eq('email', email).maybeSingle()
    );
    if (exists) return res.status(409).json({ error: 'An account with this email already exists.' });

    const created = await must<any>(
      supabase
        .from('customers')
        .insert({
          email,
          password_hash: hashPassword(parsed.data.password),
          name: parsed.data.name,
          phone: parsed.data.phone,
          accepts_marketing: parsed.data.accepts_marketing ? 1 : 0,
        })
        .select('id, email, name, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at')
        .single()
    );

    const guestSid = sanitizeSessionId(req.cookies?.[GUEST_SID_COOKIE] || parsed.data.guest_session_id);
    if (guestSid) {
      await mergeGuestCartOnAuth(created.id, guestSid);
    }

    await supabase.from('email_logs').insert({
      recipient: email,
      subject: 'Welcome to Outfits By KD',
      template: 'welcome_email',
      body_preview: `Welcome ${parsed.data.name}. Your customer account is ready.`,
    });

    const token = signToken({ sub: created.id, email, kind: 'customer' });
    setAuthCookie(res, 'zayr_customer_session', token);
    created.tags = [];
    res.json({ token, customer: created });
  })
);

app.post(
  '/api/auth/login',
  rateLimit('auth_login', 15, 60_000),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        email: z.string().email(),
        password: z.string().min(1),
        guest_session_id: z.string().optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Valid email and password required.' });

    const supabase = getDb();
    const row = await mustMaybe<any>(
      supabase.from('customers').select('*').eq('email', parsed.data.email.toLowerCase()).maybeSingle()
    );
    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    const guestSid = sanitizeSessionId(req.cookies?.[GUEST_SID_COOKIE] || parsed.data.guest_session_id);
    if (guestSid) {
      await mergeGuestCartOnAuth(row.id, guestSid);
    }

    const token = signToken({ sub: row.id, email: row.email, kind: 'customer' });
    setAuthCookie(res, 'zayr_customer_session', token);
    const { password_hash: _ph, reset_token: _rt, ...safeCustomer } = row;
    safeCustomer.tags = safeJsonParse(safeCustomer.tags, []);
    res.json({ token, customer: safeCustomer });
  })
);

app.post('/api/auth/logout', (_req, res) => {
  clearAuthCookie(res, 'zayr_customer_session');
  res.json({ ok: true });
});

app.post(
  '/api/auth/forgot-password',
  rateLimit('forgot_pw', 8, 60_000),
  asyncHandler(async (req, res) => {
    const supabase = getDb();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const row = await mustMaybe<{ id: number; name: string }>(
      supabase.from('customers').select('id, name').eq('email', email).maybeSingle()
    );
    if (row) {
      const resetToken = crypto.randomBytes(16).toString('hex');
      const exp = new Date(Date.now() + 3600_000).toISOString();
      await supabase.from('customers').update({ reset_token: resetToken, reset_expires_at: exp }).eq('id', row.id);
      await supabase.from('email_logs').insert({
        recipient: email,
        subject: 'Reset Your Outfits By KD Password',
        template: 'password_reset',
        body_preview: `Password reset token issued for ${row.name}.`,
      });
    }
    res.json({ ok: true, message: 'If an account matches that email, password reset instructions have been sent.' });
  })
);

app.get(
  '/api/account/dashboard',
  requireCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    await processPaymentDeadlines();
    const supabase = getDb();
    const cid = req.customer!.id;

    const [cust, rawOrders, addresses, wishlistRows, rawReturns] = await Promise.all([
      mustMaybe<{ store_credit?: number }>(
        supabase.from('customers').select('store_credit').eq('id', cid).maybeSingle()
      ),
      must<any[]>(
        supabase.from('orders').select('*').eq('customer_id', cid).order('created_at', { ascending: false })
      ),
      must<any[]>(
        supabase
          .from('addresses')
          .select('*')
          .eq('customer_id', cid)
          .order('is_default', { ascending: false })
          .order('id', { ascending: false })
      ),
      must<Array<{ product_id: number }>>(
        supabase.from('wishlists').select('product_id').eq('customer_id', cid)
      ),
      must<any[]>(
        supabase
          .from('returns')
          .select('*')
          .eq('customer_email', req.customer!.email)
          .order('created_at', { ascending: false })
      ),
    ]);

    const orderIds = rawOrders.map((o) => o.id);
    const [allOrderItems, allOrderEvents] = orderIds.length
      ? await Promise.all([
          must<any[]>(supabase.from('order_items').select('*').in('order_id', orderIds)),
          must<any[]>(
            supabase
              .from('order_events')
              .select('*')
              .in('order_id', orderIds)
              .order('created_at', { ascending: true })
          ),
        ])
      : [[], []];

    const orders = rawOrders.map((o) => ({
      ...sanitizeOrderForClient(o),
      items: allOrderItems.filter((it) => it.order_id === o.id),
      events: allOrderEvents.filter((ev) => ev.order_id === o.id),
    }));

    const wishlistProducts = await hydrateProducts(wishlistRows.map((w) => Number(w.product_id)));
    const returns = rawReturns.map((r) => ({ ...r, items: safeJsonParse(r.items, []) }));

    res.json({
      orders,
      addresses,
      wishlistProducts,
      returns,
      store_credit: cust?.store_credit ?? 0,
    });
  })
);

app.put(
  '/api/account/profile',
  requireCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const { name, phone, accepts_marketing } = req.body || {};
    await mustExec(
      getDb()
        .from('customers')
        .update({
          name,
          phone: phone || '',
          accepts_marketing: accepts_marketing ? 1 : 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', req.customer!.id)
    );
    res.json({ ok: true });
  })
);

app.post(
  '/api/account/addresses',
  requireCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const supabase = getDb();
    const a = req.body || {};
    if (a.is_default) {
      await mustExec(
        supabase.from('addresses').update({ is_default: 0 }).eq('customer_id', req.customer!.id)
      );
    }
    await mustExec(
      supabase.from('addresses').insert({
        customer_id: req.customer!.id,
        name: a.name,
        phone: a.phone,
        address_line: a.address_line,
        city: a.city,
        province: a.province,
        postal_code: a.postal_code || '',
        is_default: a.is_default ? 1 : 0,
      })
    );
    res.json({ ok: true });
  })
);

app.delete(
  '/api/account/addresses/:id',
  requireCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    await mustExec(
      getDb()
        .from('addresses')
        .delete()
        .eq('id', Number(req.params.id))
        .eq('customer_id', req.customer!.id)
    );
    res.json({ ok: true });
  })
);

app.post(
  '/api/account/wishlist/toggle',
  requireCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const supabase = getDb();
    const pid = Number(req.body?.product_id);
    const exists = await mustMaybe<{ id: number }>(
      supabase
        .from('wishlists')
        .select('id')
        .eq('customer_id', req.customer!.id)
        .eq('product_id', pid)
        .maybeSingle()
    );
    if (exists) {
      await mustExec(
        supabase.from('wishlists').delete().eq('customer_id', req.customer!.id).eq('product_id', pid)
      );
      return res.json({ saved: false });
    }
    await supabase
      .from('wishlists')
      .upsert(
        { customer_id: req.customer!.id, product_id: pid },
        { onConflict: 'customer_id,product_id', ignoreDuplicates: true }
      );
    res.json({ saved: true });
  })
);

app.post(
  '/api/account/wishlist/sync',
  requireCustomer,
  asyncHandler(async (req: AuthedRequest, res) => {
    const supabase = getDb();
    const ids = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
    for (const pid of ids) {
      const cleanPid = Number(pid);
      if (Number.isInteger(cleanPid) && cleanPid > 0) {
        await supabase
          .from('wishlists')
          .upsert(
            { customer_id: req.customer!.id, product_id: cleanPid },
            { onConflict: 'customer_id,product_id', ignoreDuplicates: true }
          );
      }
    }
    const all = await must<Array<{ product_id: number }>>(
      supabase.from('wishlists').select('product_id').eq('customer_id', req.customer!.id)
    );
    res.json({ wishlistIds: all.map((w) => Number(w.product_id)) });
  })
);

// --- Admin Panel Routes ---
app.use('/api/admin', adminRouter);

// --- SEO: Dynamic Sitemap, Robots & Google/Meta Product Feeds ---
app.get('/robots.txt', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${baseUrl}/sitemap.xml\n`);
});

app.get(
  '/sitemap.xml',
  asyncHandler(async (req, res) => {
    const supabase = getDb();
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const [products, collections, posts, pages] = await Promise.all([
      must<any[]>(supabase.from('products').select('slug, updated_at').eq('status', 'active').is('deleted_at', null)),
      must<any[]>(supabase.from('collections').select('slug, updated_at')),
      must<any[]>(supabase.from('blog_posts').select('slug, updated_at')),
      must<any[]>(supabase.from('pages').select('slug, updated_at')),
    ]);

    const urls = [
      `<url><loc>${baseUrl}/</loc><priority>1.0</priority></url>`,
      ...collections.map((c) => `<url><loc>${baseUrl}/collections/${c.slug}</loc><priority>0.8</priority></url>`),
      ...products.map((p) => `<url><loc>${baseUrl}/products/${p.slug}</loc><priority>0.9</priority></url>`),
      ...posts.map((p) => `<url><loc>${baseUrl}/blog/${p.slug}</loc><priority>0.6</priority></url>`),
      ...pages.map((p) => `<url><loc>${baseUrl}/pages/${p.slug}</loc><priority>0.5</priority></url>`),
    ];

    res
      .type('application/xml')
      .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`);
  })
);

app.get(
  '/api/feed.xml',
  asyncHandler(async (req, res) => {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const products = await hydrateProducts();
    const itemsXml = products
      .map((p) => {
        const v = p.variants[0];
        const inStock = p.variants.some((vr) => vr.stock_quantity > 0) ? 'in stock' : 'out of stock';
        const imgUrl = p.images[0]?.url || '';
        const resolvedImg = imgUrl.startsWith('http') ? imgUrl : `${baseUrl}${imgUrl}`;
        return `    <item>
      <g:id>${v?.sku || p.id}</g:id>
      <g:title><![CDATA[${p.title}]]></g:title>
      <g:description><![CDATA[${p.description}]]></g:description>
      <g:link>${baseUrl}/products/${p.slug}</g:link>
      <g:image_link>${resolvedImg}</g:image_link>
      <g:availability>${inStock}</g:availability>
      <g:price>${v?.price || 0} PKR</g:price>
      <g:brand><![CDATA[${p.vendor}]]></g:brand>
    </item>`;
      })
      .join('\n');
    res
      .type('application/xml')
      .send(`<?xml version="1.0" encoding="UTF-8"?>\n<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n  <channel>\n    <title>Outfits By KD Product Feed</title>\n    <link>${baseUrl}</link>\n${itemsXml}\n  </channel>\n</rss>`);
  })
);

app.get(
  '/api/feed.csv',
  asyncHandler(async (req, res) => {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const products = await hydrateProducts();
    const header = 'id,title,description,availability,condition,price,link,image_link,brand\n';
    const rows = products
      .map((p) => {
        const v = p.variants[0];
        const avail = p.variants.some((vr) => vr.stock_quantity > 0) ? 'in stock' : 'out of stock';
        const imgUrl = p.images[0]?.url || '';
        const resolvedImg = imgUrl.startsWith('http') ? imgUrl : `${baseUrl}${imgUrl}`;
        return [
          v?.sku || p.id,
          p.title,
          p.description,
          avail,
          'new',
          `${v?.price || 0} PKR`,
          `${baseUrl}/products/${p.slug}`,
          resolvedImg,
          p.vendor,
        ]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(',');
      })
      .join('\n');
    res.type('text/csv').send(header + rows);
  })
);

// --- Centralized API Error Middleware (handles SupabaseConfigError & async rejections) ---
app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SupabaseConfigError) {
    return res.status(err.statusCode || 503).json({
      error: err.message,
      setupRequired: true,
    });
  }
  const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
  console.error('[API Error]', err?.message || err);
  return res.status(status).json({
    error: err?.message || 'Internal server error.',
  });
});

async function startServer() {
  try {
    console.log('[Startup] Connecting to Supabase...');
    const dbStatus = await initDatabase();
    if (dbStatus.configured && dbStatus.schemaReady) {
      const migRes = await migrateFromLocalToSupabaseIfNeeded();
      if (migRes.migrated) {
        console.log('[Startup] Initial local data/assets migration to Supabase complete.');
      }
      await seedDatabaseIfEmpty();
      console.log('[Startup] Supabase database and storage ready.');
    } else {
      console.warn(
        '[Startup] Running in pending-setup mode until Supabase env vars & supabase_setup.sql are applied.'
      );
    }

    const parseCliFlag = (flag: string): string | undefined => {
      const idx = process.argv.indexOf(flag);
      if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
      const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
      return prefixed ? prefixed.slice(flag.length + 1) : undefined;
    };
    const cliPortRaw = parseCliFlag('--port');
    const cliPort = cliPortRaw ? Number(cliPortRaw) : 0;
    const envPort = Number(process.env.PORT);
    const isProd = process.env.NODE_ENV === 'production';
    const PORT =
      Number.isFinite(cliPort) && cliPort > 0
        ? cliPort
        : isProd
          ? (Number.isFinite(envPort) && envPort > 0 ? envPort : 3000)
          : (Number.isFinite(envPort) && envPort > 0 && envPort !== 8080 ? envPort : 3000);
    const HOST = parseCliFlag('--host') || '0.0.0.0';
    const publicDir = path.resolve(process.cwd(), 'public');
    if (fs.existsSync(publicDir)) {
      app.get(['/favicon.ico', '/favicon.svg'], (req, res, next) => {
        const target = path.join(publicDir, req.path.replace(/^\/+/, ''));
        if (fs.existsSync(target)) {
          res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          return res.sendFile(target);
        }
        return next();
      });
    }

    const generatedAssetsDir = path.resolve(process.cwd(), 'src/assets/images');
    if (fs.existsSync(generatedAssetsDir)) {
      app.use(
        '/src/assets/images',
        express.static(generatedAssetsDir, {
          etag: true,
          lastModified: true,
          setHeaders: (res) => {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          },
        })
      );
    }

    app.get('/healthz', (_req, res) => {
      res.status(200).json({ ok: true });
    });

    if (process.env.NODE_ENV !== 'production') {
      const hmrDisabled = process.env.DISABLE_HMR === 'true';
      if (hmrDisabled) {
        app.get('/@vite/client', (_req, res) => {
          res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
        });
      }

      const vitePromise = (async () => {
        const { createServer: createViteServer } = await import('vite');
        return createViteServer({
          server: {
            middlewareMode: true,
            ...(hmrDisabled ? { hmr: false, ws: false } : {}),
          },
          appType: 'spa',
        });
      })();

      vitePromise.catch((err) => {
        console.error('[FATAL] Vite initialization error:', err);
        process.exit(1);
      });

      app.use(async (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          return res.status(404).json({ error: 'Not found.' });
        }
        try {
          const vite = await vitePromise;
          vite.middlewares(req, res, next);
        } catch (err) {
          next(err);
        }
      });
    } else {
      const distPath = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(path.join(distPath, 'index.html'))) {
        console.warn('[Startup] Warning: dist/index.html not found. Run "npm run build" before starting in production.');
      }
      app.use(
        express.static(distPath, {
          etag: true,
          lastModified: true,
          setHeaders: (res, filePath) => {
            const rel = path.relative(distPath, filePath).replace(/\\/g, '/');
            if (rel === 'index.html') {
              res.setHeader('Cache-Control', 'no-cache, must-revalidate');
            } else if (rel.startsWith('assets/')) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            }
          },
        })
      );
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          return res.status(404).json({ error: 'Not found.' });
        }
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    const httpServer = app.listen(PORT, HOST, () => {
      console.log(`Outfits By KD storefront & admin server running on http://${HOST}:${PORT}`);
      if (dbStatus.configured && dbStatus.schemaReady) {
        processPaymentDeadlines(true);
        setInterval(() => processPaymentDeadlines(true), 5 * 60_000);
      }
    });
    httpServer.on('error', (err) => {
      console.error('[FATAL] HTTP server error:', err);
      process.exit(1);
    });
  } catch (err) {
    console.error('[FATAL] Failed to start server:', err);
    process.exit(1);
  }
}

startServer();
