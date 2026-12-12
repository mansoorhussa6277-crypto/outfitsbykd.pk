import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import sharp from 'sharp';
import { getDb, must, mustMaybe, mustExec, syncProductExplicitColumns } from './db.ts';
import {
  hasShowcaseSideColumn,
  loadShowcaseSideMap,
  resolveShowcaseSideImage,
  saveShowcaseSideMap,
} from './showcaseSideStore.ts';
import {
  asyncHandler,
  deleteStorageObject,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
  STORAGE_BUCKET,
  uploadBufferToStorage,
} from './supabase.ts';
import {
  AuthedRequest,
  clearAuthCookie,
  extractBearerOrCookie,
  extractRawBearer,
  hashPassword,
  rateLimit,
  recordAudit,
  requireStaff,
  setAuthCookie,
  signInStaffSupabaseSession,
  signToken,
  syncStaffToSupabaseAuth,
  verifyPassword,
} from './auth.ts';
import { hydrateProducts, safeJsonParse } from './catalog.ts';
import {
  getEffectiveGatewayMode,
  getGatewayEnvStatus,
  resolveBankDetails,
  signProofAccess,
} from './paymentGateways.ts';
import { aiRouter } from './aiRoutes.ts';

export const adminRouter = Router();

// --- Admin Auth Status / First-Run Setup / Login ---
adminRouter.get(
  '/auth/status',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { count: ownerCount } = await db
      .from('staff_users')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'owner')
      .eq('is_active', 1);

    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const needsClaim = !ownerCount || ownerCount === 0;

    let staff: any = null;
    const payload = extractBearerOrCookie(req, 'zayr_admin_session');
    if (payload && payload.kind === 'staff') {
      if (payload.sub === 0 && process.env.ADMIN_PASSCODE) {
        staff = { id: 0, email: payload.email, name: 'Store Owner', role: 'owner', permissions: ['*'] };
      } else {
        const staffRow = await mustMaybe<any>(
          db
            .from('staff_users')
            .select('id, name, email, role, permissions, is_active')
            .eq('id', payload.sub)
            .eq('is_active', 1)
            .maybeSingle()
        );
        if (staffRow) {
          staff = {
            id: staffRow.id,
            name: staffRow.name,
            email: staffRow.email,
            role: staffRow.role,
            permissions: safeJsonParse(staffRow.permissions, []),
          };
        }
      }
    } else {
      const rawBearer = extractRawBearer(req);
      if (rawBearer && isSupabaseServerConfigured()) {
        const { data: userRes } = await getSupabaseAdmin().auth.getUser(rawBearer);
        const supaEmail = userRes?.user?.email?.toLowerCase();
        if (supaEmail) {
          const staffRow = await mustMaybe<any>(
            db
              .from('staff_users')
              .select('id, name, email, role, permissions, is_active')
              .ilike('email', supaEmail)
              .eq('is_active', 1)
              .maybeSingle()
          );
          if (staffRow) {
            staff = {
              id: staffRow.id,
              name: staffRow.name,
              email: staffRow.email,
              role: staffRow.role,
              permissions: safeJsonParse(staffRow.permissions, []),
            };
          }
        }
      }
    }

    res.json({
      needsClaim,
      envPasscodeSet,
      authenticated: Boolean(staff),
      staff,
    });
  })
);

adminRouter.post(
  '/auth/claim',
  rateLimit('admin_claim', 15, 60_000),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { count: ownerCount } = await db
      .from('staff_users')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'owner')
      .eq('is_active', 1);

    if (ownerCount && ownerCount > 0) {
      return res.status(409).json({ error: 'Store owner account is already set up. Please sign in.' });
    }

    const parsed = z
      .object({
        name: z.string().trim().min(2, 'Please enter an admin name (min 2 characters).').max(80),
        email: z.string().trim().email('Please enter a valid email address.'),
        password: z.string().min(8, 'Password must be at least 8 characters.').max(120),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please provide a valid name, email, and password (min 8 chars).',
      });
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const hash = hashPassword(parsed.data.password);
    const existingByEmail = await mustMaybe<{ id: number }>(
      db.from('staff_users').select('id').ilike('email', normalizedEmail).maybeSingle()
    );

    let staffId: number;
    if (existingByEmail) {
      await mustExec(
        db
          .from('staff_users')
          .update({
            name: parsed.data.name,
            email: normalizedEmail,
            password_hash: hash,
            role: 'owner',
            permissions: JSON.stringify(['*']),
            is_active: 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingByEmail.id)
      );
      staffId = existingByEmail.id;
    } else {
      const inserted = await must<{ id: number }>(
        db
          .from('staff_users')
          .insert({
            name: parsed.data.name,
            email: normalizedEmail,
            password_hash: hash,
            role: 'owner',
            permissions: JSON.stringify(['*']),
            is_active: 1,
          })
          .select('id')
          .single()
      );
      staffId = inserted.id;
    }

    await syncStaffToSupabaseAuth(normalizedEmail, parsed.data.password, parsed.data.name);
    const supabaseSession = await signInStaffSupabaseSession(normalizedEmail, parsed.data.password);

    const token = signToken({
      sub: staffId,
      email: normalizedEmail,
      kind: 'staff',
      role: 'owner',
    });
    setAuthCookie(res, 'zayr_admin_session', token);
    await recordAudit(
      { id: staffId, email: normalizedEmail, name: parsed.data.name, role: 'owner', permissions: ['*'] },
      'CLAIM_OWNER',
      'staff_user',
      staffId
    );

    res.json({
      token,
      supabaseSession,
      staff: { id: staffId, name: parsed.data.name, email: normalizedEmail, role: 'owner', permissions: ['*'] },
    });
  })
);

adminRouter.post(
  '/auth/login',
  rateLimit('admin_login', 20, 60_000),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        email: z.string().trim().email().optional().or(z.literal('')),
        password: z.string().min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid credentials payload.' });

    const normalizedEmail = (parsed.data.email || '').trim().toLowerCase();
    const db = getDb();

    if (normalizedEmail) {
      const row = await mustMaybe<any>(
        db.from('staff_users').select('*').ilike('email', normalizedEmail).eq('is_active', 1).maybeSingle()
      );
      if (row && verifyPassword(parsed.data.password, row.password_hash)) {
        await syncStaffToSupabaseAuth(row.email, parsed.data.password, row.name);
        const supabaseSession = await signInStaffSupabaseSession(row.email, parsed.data.password);

        const token = signToken({ sub: row.id, email: row.email, kind: 'staff', role: row.role });
        setAuthCookie(res, 'zayr_admin_session', token);
        await recordAudit(
          { id: row.id, email: row.email, name: row.name, role: row.role, permissions: [] },
          'ADMIN_LOGIN',
          'staff_user',
          row.id
        );
        return res.json({
          token,
          supabaseSession,
          staff: {
            id: row.id,
            name: row.name,
            email: row.email,
            role: row.role,
            permissions: safeJsonParse(row.permissions, []),
          },
        });
      }
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode && parsed.data.password.length === envPasscode.length) {
      const a = Buffer.from(parsed.data.password);
      const b = Buffer.from(envPasscode);
      if (crypto.timingSafeEqual(a, b)) {
        const email = normalizedEmail || 'owner@outfitsbykd.pk';
        const token = signToken({ sub: 0, email, kind: 'staff', role: 'owner' });
        setAuthCookie(res, 'zayr_admin_session', token);
        return res.json({
          token,
          supabaseSession: null,
          staff: { id: 0, name: 'Store Owner', email, role: 'owner', permissions: ['*'] },
        });
      }
    }

    if (!normalizedEmail) {
      return res.status(400).json({ error: 'Staff email and password are required.' });
    }

    return res.status(401).json({ error: 'Invalid email or password. Please verify your admin credentials.' });
  })
);

adminRouter.post('/auth/logout', (_req, res) => {
  clearAuthCookie(res, 'zayr_admin_session');
  res.json({ ok: true });
});

// Protect all routes below
adminRouter.use(requireStaff());

// --- Update Logged-in Admin Name, Email & Password ---
adminRouter.put(
  '/auth/profile',
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().trim().min(2, 'Admin name must be at least 2 characters.').max(80),
        email: z.string().trim().email('Enter a valid email address.'),
        new_password: z.string().min(8, 'New password must be at least 8 characters.').max(120).optional().or(z.literal('')),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin profile details.' });
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const currentId = req.staff!.id;
    const db = getDb();

    const conflict = await mustMaybe<{ id: number }>(
      db.from('staff_users').select('id').ilike('email', normalizedEmail).neq('id', currentId).maybeSingle()
    );
    if (conflict) {
      return res.status(409).json({ error: 'Another staff member already uses this email.' });
    }

    let updatedId = currentId;
    let updatedRole = req.staff!.role;
    let updatedPerms = req.staff!.permissions;

    if (currentId === 0) {
      const existingOwner = await mustMaybe<any>(
        db.from('staff_users').select('*').eq('role', 'owner').order('id', { ascending: true }).limit(1).maybeSingle()
      );
      if (existingOwner) {
        updatedId = existingOwner.id;
        const nextHash = parsed.data.new_password
          ? hashPassword(parsed.data.new_password)
          : existingOwner.password_hash;
        await mustExec(
          db
            .from('staff_users')
            .update({
              name: parsed.data.name,
              email: normalizedEmail,
              password_hash: nextHash,
              updated_at: new Date().toISOString(),
            })
            .eq('id', updatedId)
        );
        updatedPerms = safeJsonParse(existingOwner.permissions, ['*']);
      } else {
        if (!parsed.data.new_password) {
          return res.status(400).json({
            error: 'Please enter a new password (min 8 chars) to save your owner account.',
          });
        }
        const inserted = await must<{ id: number }>(
          db
            .from('staff_users')
            .insert({
              name: parsed.data.name,
              email: normalizedEmail,
              password_hash: hashPassword(parsed.data.new_password),
              role: 'owner',
              permissions: JSON.stringify(['*']),
              is_active: 1,
            })
            .select('id')
            .single()
        );
        updatedId = inserted.id;
        updatedRole = 'owner';
        updatedPerms = ['*'];
      }
    } else {
      const currentRow = await mustMaybe<any>(db.from('staff_users').select('*').eq('id', currentId).maybeSingle());
      if (!currentRow) return res.status(404).json({ error: 'Staff account not found.' });
      const nextHash = parsed.data.new_password ? hashPassword(parsed.data.new_password) : currentRow.password_hash;
      await mustExec(
        db
          .from('staff_users')
          .update({
            name: parsed.data.name,
            email: normalizedEmail,
            password_hash: nextHash,
            updated_at: new Date().toISOString(),
          })
          .eq('id', currentId)
      );
    }

    let supabaseSession: { access_token: string; refresh_token: string } | null = null;
    if (parsed.data.new_password) {
      await syncStaffToSupabaseAuth(normalizedEmail, parsed.data.new_password, parsed.data.name);
      supabaseSession = await signInStaffSupabaseSession(normalizedEmail, parsed.data.new_password);
    }

    const token = signToken({ sub: updatedId, email: normalizedEmail, kind: 'staff', role: updatedRole });
    setAuthCookie(res, 'zayr_admin_session', token);
    await recordAudit(
      { id: updatedId, email: normalizedEmail, name: parsed.data.name, role: updatedRole, permissions: updatedPerms },
      'UPDATE_ADMIN_PROFILE',
      'staff_user',
      updatedId,
      parsed.data.new_password ? 'Updated name, email & password' : 'Updated name & email'
    );

    res.json({
      token,
      supabaseSession,
      staff: {
        id: updatedId,
        name: parsed.data.name,
        email: normalizedEmail,
        role: updatedRole,
        permissions: updatedPerms,
      },
    });
  })
);

// --- 6.1 Dashboard & 6.11 Analytics ---
adminRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const range = String(req.query.range || '30d');
    let cutoffIso: string | null = null;
    const now = new Date();
    if (range === 'today') {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      cutoffIso = d.toISOString();
    } else if (range === '7d') {
      cutoffIso = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    } else if (range === '30d') {
      cutoffIso = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    }

    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const todayStartIso = todayStart.toISOString();

    const [
      allOrders,
      customersRes,
      abandonedRes,
      pendingReviewsRes,
      pendingReturnsRes,
      pendingPaymentsRes,
      settingsRow,
      activeProductsRes,
      allVariants,
    ] = await Promise.all([
      must<any[]>(db.from('orders').select('*').order('created_at', { ascending: false })),
      db.from('customers').select('*', { count: 'exact', head: true }),
      db.from('abandoned_carts').select('*', { count: 'exact', head: true }).eq('recovered', 0),
      db.from('reviews').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      db.from('returns').select('*', { count: 'exact', head: true }).eq('status', 'requested'),
      db
        .from('orders')
        .select('*', { count: 'exact', head: true })
        .neq('payment_method', 'cod')
        .in('payment_status', ['awaiting_verification', 'pending', 'failed'])
        .neq('order_status', 'cancelled'),
      mustMaybe<{ low_stock_threshold: number }>(
        db.from('site_settings').select('low_stock_threshold').eq('id', 1).maybeSingle()
      ),
      must<any[]>(db.from('products').select('id, title, status, deleted_at').is('deleted_at', null)),
      must<any[]>(db.from('product_variants').select('*')),
    ]);

    const lowStockThreshold = settingsRow?.low_stock_threshold ?? 5;
    const activeProdMap = new Map<number, any>(activeProductsRes.map((p) => [p.id, p]));

    const nonCancelledOrders = allOrders.filter(
      (o) => o.order_status !== 'cancelled' && (!cutoffIso || String(o.created_at) >= cutoffIso)
    );
    const revenue = nonCancelledOrders.reduce((s, o) => s + Number(o.total || 0), 0);
    const ordersCount = nonCancelledOrders.length;
    const aov = ordersCount > 0 ? revenue / ordersCount : 0;
    const newOrdersToday = allOrders.filter((o) => String(o.created_at) >= todayStartIso).length;

    const lowStockVariants = allVariants
      .filter((v) => {
        const p = activeProdMap.get(v.product_id);
        return p && p.status === 'active' && v.track_inventory === 1 && Number(v.stock_quantity || 0) <= lowStockThreshold;
      })
      .sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity))
      .slice(0, 12)
      .map((v) => ({
        id: v.id,
        sku: v.sku,
        stock_quantity: v.stock_quantity,
        option1: v.option1,
        option2: v.option2,
        product_title: activeProdMap.get(v.product_id)?.title || '',
        product_id: v.product_id,
      }));

    const variantsByProd = new Map<number, any[]>();
    for (const v of allVariants) {
      const list = variantsByProd.get(v.product_id) || [];
      list.push(v);
      variantsByProd.set(v.product_id, list);
    }
    let outOfStockCount = 0;
    for (const p of activeProductsRes) {
      const pvs = variantsByProd.get(p.id) || [];
      if (
        pvs.length > 0 &&
        !pvs.some((v) => Number(v.stock_quantity || 0) > 0 || v.allow_backorder === 1 || v.track_inventory === 0)
      ) {
        outOfStockCount++;
      }
    }

    const recentSlice = allOrders.slice(0, 8);
    const recentOrderIds = recentSlice.map((o) => o.id);
    const recentItems = recentOrderIds.length
      ? await must<any[]>(db.from('order_items').select('*').in('order_id', recentOrderIds))
      : [];
    const itemsByOrder = new Map<number, any[]>();
    for (const it of recentItems) {
      const arr = itemsByOrder.get(it.order_id) || [];
      arr.push(it);
      itemsByOrder.set(it.order_id, arr);
    }

    const recentOrders = recentSlice.map((o) => ({
      id: o.id,
      order_number: o.order_number,
      email: o.email,
      phone: o.phone,
      shipping_address: safeJsonParse(o.shipping_address, {}),
      total: o.total,
      payment_method: o.payment_method,
      payment_status: o.payment_status,
      order_status: o.order_status,
      created_at: o.created_at,
      items: itemsByOrder.get(o.id) || [],
    }));

    const nonCancelledIds = nonCancelledOrders.map((o) => o.id);
    const matchingOrderItems = nonCancelledIds.length
      ? await must<any[]>(db.from('order_items').select('*').in('order_id', nonCancelledIds))
      : [];
    const topProdMap = new Map<string, { product_id: number; title: string; units_sold: number; revenue: number }>();
    for (const oi of matchingOrderItems) {
      const key = `${oi.product_id}:${oi.title}`;
      const cur = topProdMap.get(key) || {
        product_id: oi.product_id,
        title: oi.title,
        units_sold: 0,
        revenue: 0,
      };
      cur.units_sold += Number(oi.quantity || 0);
      cur.revenue += Number(oi.price || 0) * Number(oi.quantity || 0);
      topProdMap.set(key, cur);
    }
    const topProducts = Array.from(topProdMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const dayMap = new Map<string, { day: string; revenue: number; orders: number }>();
    const cityMap = new Map<string, { city: string; revenue: number; orders: number }>();
    const emailOrdersCount = new Map<string, number>();

    for (const o of nonCancelledOrders) {
      const day = String(o.created_at || '').slice(0, 10);
      if (day) {
        const dc = dayMap.get(day) || { day, revenue: 0, orders: 0 };
        dc.revenue += Number(o.total || 0);
        dc.orders += 1;
        dayMap.set(day, dc);
      }

      const addr = safeJsonParse<any>(o.shipping_address, {});
      const city = addr.city || 'Other';
      const cc = cityMap.get(city) || { city, revenue: 0, orders: 0 };
      cc.revenue += Number(o.total || 0);
      cc.orders += 1;
      cityMap.set(city, cc);

      emailOrdersCount.set(o.email, (emailOrdersCount.get(o.email) || 0) + 1);
    }

    let newCustomers = 0;
    let returningCustomers = 0;
    emailOrdersCount.forEach((cnt) => {
      if (cnt > 1) returningCustomers++;
      else newCustomers++;
    });

    const salesByDay = Array.from(dayMap.values())
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(-30);

    res.json({
      metrics: {
        revenue: Math.round(revenue),
        ordersCount,
        aov: Math.round(aov),
        customersCount: customersRes.count || 0,
        abandonedCount: abandonedRes.count || 0,
        pendingReviews: pendingReviewsRes.count || 0,
        pendingReturns: pendingReturnsRes.count || 0,
        pendingPayments: pendingPaymentsRes.count || 0,
        newCustomers,
        returningCustomers,
        totalProducts: activeProductsRes.length,
        totalOrders: allOrders.length,
        newOrdersToday,
        outOfStockCount,
        lowStockCount: lowStockVariants.length,
      },
      lowStockVariants,
      topProducts,
      recentOrders,
      latestOrders: recentOrders.slice(0, 5),
      salesByDay,
      citySales: Array.from(cityMap.values()).sort((a, b) => b.revenue - a.revenue),
    });
  })
);

// --- 6.2 Orders Management ---
adminRouter.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || '');
    const payment = String(req.query.payment || '');

    let rows = await must<any[]>(db.from('orders').select('*').order('created_at', { ascending: false }));
    if (status) rows = rows.filter((r) => r.order_status === status);
    if (payment) rows = rows.filter((r) => r.payment_status === payment);
    if (q) {
      rows = rows.filter(
        (r) =>
          String(r.order_number || '').toLowerCase().includes(q) ||
          String(r.email || '').toLowerCase().includes(q) ||
          String(r.phone || '').toLowerCase().includes(q) ||
          String(r.shipping_address || '').toLowerCase().includes(q)
      );
    }

    const orderIds = rows.map((r) => r.id);
    const [allItems, allEvents] = orderIds.length
      ? await Promise.all([
          must<any[]>(db.from('order_items').select('*').in('order_id', orderIds)),
          must<any[]>(
            db.from('order_events').select('*').in('order_id', orderIds).order('created_at', { ascending: true }).order('id', { ascending: true })
          ),
        ])
      : [[], []];

    const itemsByOrder = new Map<number, any[]>();
    for (const it of allItems) {
      const arr = itemsByOrder.get(it.order_id) || [];
      arr.push(it);
      itemsByOrder.set(it.order_id, arr);
    }
    const eventsByOrder = new Map<number, any[]>();
    for (const ev of allEvents) {
      const arr = eventsByOrder.get(ev.order_id) || [];
      arr.push(ev);
      eventsByOrder.set(ev.order_id, arr);
    }

    const enriched = rows.map((r) => {
      const { payment_token: _pt, gateway_raw_response: _grr, ...safeOrder } = r;
      return {
        ...safeOrder,
        shipping_address: safeJsonParse(r.shipping_address, {}),
        payment_proof_signed_url: r.payment_proof_url ? signProofAccess(r.payment_proof_url, 3600) : null,
        items: itemsByOrder.get(r.id) || [],
        events: eventsByOrder.get(r.id) || [],
      };
    });

    res.json({ orders: enriched });
  })
);

// --- 6.2b Pending Payments Verification Queue ---
adminRouter.get(
  '/payments/pending',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const rows = await must<any[]>(
      db
        .from('orders')
        .select('*')
        .neq('payment_method', 'cod')
        .in('payment_status', ['awaiting_verification', 'pending', 'failed'])
        .neq('order_status', 'cancelled')
        .order('created_at', { ascending: false })
    );

    const priority: Record<string, number> = { awaiting_verification: 0, pending: 1, failed: 2 };
    rows.sort((a, b) => (priority[a.payment_status] ?? 3) - (priority[b.payment_status] ?? 3));

    const orderIds = rows.map((r) => r.id);
    const [allItems, allEvents] = orderIds.length
      ? await Promise.all([
          must<any[]>(db.from('order_items').select('*').in('order_id', orderIds)),
          must<any[]>(
            db.from('order_events').select('*').in('order_id', orderIds).order('created_at', { ascending: true }).order('id', { ascending: true })
          ),
        ])
      : [[], []];

    const itemsByOrder = new Map<number, any[]>();
    for (const it of allItems) {
      const arr = itemsByOrder.get(it.order_id) || [];
      arr.push(it);
      itemsByOrder.set(it.order_id, arr);
    }
    const eventsByOrder = new Map<number, any[]>();
    for (const ev of allEvents) {
      const arr = eventsByOrder.get(ev.order_id) || [];
      arr.push(ev);
      eventsByOrder.set(ev.order_id, arr);
    }

    const orders = rows.map((r) => {
      const { payment_token: _pt, gateway_raw_response: _grr, ...safeOrder } = r;
      return {
        ...safeOrder,
        shipping_address: safeJsonParse(r.shipping_address, {}),
        payment_proof_signed_url: r.payment_proof_url ? signProofAccess(r.payment_proof_url, 3600) : null,
        items: itemsByOrder.get(r.id) || [],
        events: eventsByOrder.get(r.id) || [],
      };
    });

    res.json({
      orders,
      counts: {
        awaitingVerification: orders.filter((o) => o.payment_status === 'awaiting_verification').length,
        pending: orders.filter((o) => o.payment_status === 'pending').length,
        failed: orders.filter((o) => o.payment_status === 'failed').length,
      },
    });
  })
);

adminRouter.post(
  '/payments/:orderId/verify',
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.orderId);
    const parsed = z
      .object({
        action: z.enum(['approve', 'reject']),
        reason: z.string().optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid payment verification action.' });
    }

    const db = getDb();
    const order = await mustMaybe<any>(db.from('orders').select('*').eq('id', id).maybeSingle());
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.order_status === 'cancelled') {
      return res.status(400).json({ error: 'Cannot verify payment for a cancelled order.' });
    }
    if (order.payment_status === 'paid') {
      return res.status(400).json({ error: 'Order is already marked as Paid.' });
    }

    const nowIso = new Date().toISOString();

    if (parsed.data.action === 'approve') {
      const nextOrderStatus = order.order_status === 'placed' ? 'confirmed' : order.order_status;
      await mustExec(
        db
          .from('orders')
          .update({
            payment_status: 'paid',
            order_status: nextOrderStatus,
            payment_verified_at: nowIso,
            payment_rejected_reason: null,
            updated_at: nowIso,
          })
          .eq('id', id)
      );
      await mustExec(
        db.from('order_events').insert({
          order_id: id,
          status: 'confirmed',
          note: `Payment verified and marked Paid by ${req.staff?.name || 'Admin'}${
            order.payment_reference ? ` (TID: ${order.payment_reference})` : ''
          }`,
        })
      );
      await mustExec(
        db.from('email_logs').insert({
          recipient: order.email,
          subject: `Payment Verified for Order ${order.order_number} — Outfits By KD`,
          template: 'payment_verified',
          body_preview: `Your payment of Rs. ${Number(order.total).toLocaleString()} for Order ${
            order.order_number
          } has been verified. Your order is now confirmed for dispatch.`,
        })
      );
      await recordAudit(
        req.staff,
        'APPROVE_PAYMENT',
        'order',
        order.order_number,
        `TID=${order.payment_reference || 'N/A'}`
      );
      return res.json({ ok: true, payment_status: 'paid' });
    }

    const reason = parsed.data.reason.trim();
    if (reason.length < 3) {
      return res.status(400).json({ error: 'Please enter a clear rejection reason for the customer.' });
    }

    const siteBase = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const payUrl = `${siteBase}/payment/${encodeURIComponent(order.order_number)}`;

    await mustExec(
      db
        .from('orders')
        .update({
          payment_status: 'failed',
          payment_rejected_reason: reason,
          updated_at: nowIso,
        })
        .eq('id', id)
    );
    await mustExec(
      db.from('order_events').insert({
        order_id: id,
        status: 'payment_rejected',
        note: `Payment rejected by ${req.staff?.name || 'Admin'}: ${reason}`,
      })
    );
    await mustExec(
      db.from('email_logs').insert({
        recipient: order.email,
        subject: `Payment Action Required for Order ${order.order_number} — Outfits By KD`,
        template: 'payment_rejected',
        body_preview: `We could not verify payment for Order ${order.order_number}. Reason: ${reason}. Please resubmit valid payment proof here: ${payUrl}`,
      })
    );
    await recordAudit(req.staff, 'REJECT_PAYMENT', 'order', order.order_number, reason);
    return res.json({ ok: true, payment_status: 'failed' });
  })
);

adminRouter.post(
  '/payments/:orderId/remind',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.orderId);
    const order = await mustMaybe<any>(db.from('orders').select('*').eq('id', id).maybeSingle());
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.payment_status === 'paid' || order.payment_status === 'cod' || order.order_status === 'cancelled') {
      return res.status(400).json({ error: 'Payment reminder is only applicable for unpaid active orders.' });
    }

    const siteBase = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const payUrl = `${siteBase}/payment/${encodeURIComponent(order.order_number)}`;
    const nowIso = new Date().toISOString();

    await mustExec(db.from('orders').update({ reminder_sent_at: nowIso, updated_at: nowIso }).eq('id', id));
    await mustExec(
      db.from('email_logs').insert({
        recipient: order.email,
        subject: `Payment Reminder for Order ${order.order_number} — Outfits By KD`,
        template: 'payment_reminder',
        body_preview: `Reminder: Complete payment of Rs. ${Number(order.total).toLocaleString()} for Order ${
          order.order_number
        } before the 24-hour window closes: ${payUrl}`,
      })
    );
    await recordAudit(req.staff, 'SEND_PAYMENT_REMINDER', 'order', order.order_number);
    res.json({ ok: true });
  })
);

adminRouter.patch(
  '/orders/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = await mustMaybe<any>(db.from('orders').select('*').eq('id', id).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    const { order_status, payment_status, tracking_number, courier, notes, event_note } = req.body;
    const newOrderStatus = order_status || existing.order_status;
    const newPaymentStatus = payment_status || (newOrderStatus === 'delivered' ? 'paid' : existing.payment_status);
    const newFulfillment =
      newOrderStatus === 'delivered'
        ? 'delivered'
        : newOrderStatus === 'shipped'
        ? 'shipped'
        : newOrderStatus === 'packed'
        ? 'packed'
        : existing.fulfillment_status;

    await mustExec(
      db
        .from('orders')
        .update({
          order_status: newOrderStatus,
          payment_status: newPaymentStatus,
          fulfillment_status: newFulfillment,
          tracking_number: tracking_number ?? existing.tracking_number,
          courier: courier ?? existing.courier,
          notes: notes ?? existing.notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
    );

    if (order_status && order_status !== existing.order_status) {
      const noteText =
        event_note ||
        (order_status === 'shipped' && tracking_number
          ? `Dispatched via ${courier || 'Courier'} (${tracking_number})`
          : `Order status updated to ${order_status}`);
      await mustExec(db.from('order_events').insert({ order_id: id, status: order_status, note: noteText }));
      await mustExec(
        db.from('email_logs').insert({
          recipient: existing.email,
          subject: `Order ${existing.order_number} Update: ${order_status.toUpperCase()}`,
          template: `order_${order_status}`,
          body_preview: noteText,
        })
      );
    }

    await recordAudit(
      req.staff,
      'UPDATE_ORDER',
      'order',
      existing.order_number,
      `Status=${newOrderStatus}, Courier=${courier || ''}`
    );
    res.json({ ok: true });
  })
);

adminRouter.post(
  '/orders/bulk',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { ids, order_status } = req.body as { ids: number[]; order_status: string };
    if (!Array.isArray(ids) || !ids.length || !order_status) {
      return res.status(400).json({ error: 'Invalid bulk payload.' });
    }
    const nowIso = new Date().toISOString();
    await mustExec(db.from('orders').update({ order_status, updated_at: nowIso }).in('id', ids));
    await mustExec(
      db.from('order_events').insert(
        ids.map((id) => ({
          order_id: id,
          status: order_status,
          note: `Bulk status update to ${order_status}`,
        }))
      )
    );
    await recordAudit(req.staff, 'BULK_ORDER_STATUS', 'order', ids.join(','), order_status);
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/orders/export/csv',
  asyncHandler(async (_req, res) => {
    const rows = await must<any[]>(getDb().from('orders').select('*').order('created_at', { ascending: false }));
    const header =
      'Order Number,Date,Email,Phone,City,Total (PKR),Payment Method,Payment Status,Order Status,Courier,Tracking\n';
    const body = rows
      .map((r) => {
        const addr = safeJsonParse<any>(r.shipping_address, {});
        return [
          r.order_number,
          r.created_at,
          r.email,
          r.phone,
          addr.city || '',
          r.total,
          r.payment_method,
          r.payment_status,
          r.order_status,
          r.courier || '',
          r.tracking_number || '',
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',');
      })
      .join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="orders-export.csv"');
    res.send(header + body);
  })
);

// --- Helper: Auto-purge soft-deleted products older than 30 days & sync product to showcase_items ---
async function purgeExpiredTrash(): Promise<void> {
  try {
    const db = getDb();
    const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const { data: expired } = await db
      .from('products')
      .select('id')
      .not('deleted_at', 'is', null)
      .lte('deleted_at', cutoff);
    if (!expired || expired.length === 0) return;
    const ids = expired.map((r) => r.id);
    await db.from('back_in_stock_requests').delete().in('product_id', ids);
    await db.from('showcase_items').delete().in('product_id', ids);
    await db.from('products').delete().in('id', ids);
  } catch {
    // non-fatal purge warning
  }
}

async function syncProductToShowcase(productId: number, showInShowcase: boolean): Promise<void> {
  const db = getDb();
  const existingShow = await mustMaybe<{ id: number; key: string; is_active: number }>(
    db.from('showcase_items').select('id, key, is_active').eq('product_id', productId).maybeSingle()
  );

  if (!showInShowcase) {
    if (existingShow) {
      await mustExec(
        db
          .from('showcase_items')
          .update({ is_active: 0, is_center: 0, updated_at: new Date().toISOString() })
          .eq('id', existingShow.id)
      );
    }
    return;
  }

  const prod = (await hydrateProducts([productId], true))[0];
  if (!prod || prod.deleted_at) return;

  const { count: activeCount } = await db
    .from('showcase_items')
    .select('*', { count: 'exact', head: true })
    .eq('is_active', 1);

  if ((!existingShow || existingShow.is_active === 0) && (activeCount || 0) >= 15) {
    throw new Error(
      'Maximum 15 active dresses allowed in Collection Showcase. Turn off an active showcase dress first.'
    );
  }

  const firstVar = prod.variants[0];
  const price = Number(
    firstVar?.compare_at_price && firstVar.compare_at_price > firstVar.price
      ? firstVar.compare_at_price
      : firstVar?.price || 0
  );
  const salePrice =
    firstVar?.compare_at_price && firstVar.compare_at_price > firstVar.price ? Number(firstVar.price) : null;
  const frontImg = prod.images[0]?.url || '';
  const backImg = prod.back_image || prod.images[1]?.url || frontImg;
  const sizeOpt = prod.options.find((o) => o.name.toLowerCase() === 'size');
  const sizes =
    sizeOpt && sizeOpt.values.length > 0
      ? sizeOpt.values
      : Array.from(new Set(prod.variants.map((v) => String(v.option1 || '').trim()).filter(Boolean)));
  const finalSizes = sizes.length > 0 ? sizes : ['S', 'M', 'L'];

  const hasSideCol = await hasShowcaseSideColumn();
  if (existingShow) {
    const patch: Record<string, any> = {
      title: prod.title,
      front_image: frontImg,
      back_image: backImg,
      price,
      sale_price: salePrice,
      fabric: prod.fabric || prod.product_type,
      sizes: JSON.stringify(finalSizes),
      description: prod.description || '',
      is_active: 1,
      updated_at: new Date().toISOString(),
    };
    if (hasSideCol) patch.side_image = frontImg;
    await mustExec(db.from('showcase_items').update(patch).eq('id', existingShow.id));
  } else {
    const latestSort = await mustMaybe<{ sort_order: number }>(
      db.from('showcase_items').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle()
    );
    const maxSort = Number(latestSort?.sort_order || 0);
    const insertRow: Record<string, any> = {
      key: `prod-${prod.id}-${prod.slug.slice(0, 24)}`,
      product_id: prod.id,
      title: prod.title,
      front_image: frontImg,
      back_image: backImg,
      price,
      sale_price: salePrice,
      fabric: prod.fabric || prod.product_type,
      sizes: JSON.stringify(finalSizes),
      description: prod.description || '',
      is_active: 1,
      is_center: 0,
      sort_order: maxSort + 1,
    };
    if (hasSideCol) insertRow.side_image = frontImg;
    await mustExec(db.from('showcase_items').insert(insertRow));
  }
}

// --- 6.3 Products & 6.4 Inventory ---
adminRouter.get(
  '/products',
  asyncHandler(async (req, res) => {
    await purgeExpiredTrash();
    const isTrash = req.query.trash === '1';
    res.json({ products: await hydrateProducts(undefined, true, isTrash) });
  })
);

adminRouter.get(
  '/products/trash',
  asyncHandler(async (_req, res) => {
    await purgeExpiredTrash();
    res.json({ products: await hydrateProducts(undefined, true, true) });
  })
);

adminRouter.post(
  '/products',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const p = req.body;
    if (!p.title || !p.slug) return res.status(400).json({ error: 'Title and slug are required.' });
    const exists = await mustMaybe<{ id: number }>(db.from('products').select('id').eq('slug', p.slug).maybeSingle());
    const finalSlug = exists ? `${p.slug}-${Date.now().toString().slice(-4)}` : p.slug;

    const variants = p.variants?.length
      ? p.variants
      : p.price !== undefined && Number(p.price) > 0
      ? [{ sku: '', price: Number(p.price), compare_at_price: p.compare_at_price ?? null, stock_quantity: 10, weight: 0.5 }]
      : [];

    if (variants.length === 0 || variants.some((v: any) => !Number.isFinite(Number(v.price)) || Number(v.price) <= 0)) {
      return res.status(400).json({ error: 'A valid positive Selling Price is required.' });
    }

    const imageFit = p.image_fit === 'contain' ? 'contain' : 'cover';
    const showInShowcase = p.show_in_showcase ? 1 : 0;

    try {
      const { data: maxOrderRow } = await db
        .from('products')
        .select('sort_order')
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();

      const inserted = await must<{ id: number }>(
        db
          .from('products')
          .insert({
            title: p.title,
            name: p.title,
            slug: finalSlug,
            description: p.description || '',
            vendor: p.vendor || 'Outfits By KD',
            product_type: p.product_type || 'Women',
            category: p.product_type || 'Women',
            tags: JSON.stringify(p.tags || []),
            status: p.status || 'active',
            seo_title: p.seo_title || p.title,
            seo_description: p.seo_description || '',
            is_featured: p.is_featured ? 1 : 0,
            is_new: p.is_new ? 1 : 0,
            sale_ends_at: p.sale_ends_at || null,
            fit_note: String(p.fit_note || ''),
            care_instructions: String(p.care_instructions || ''),
            image_fit: imageFit,
            fabric: String(p.fabric || ''),
            colors: JSON.stringify(Array.isArray(p.colors) ? p.colors : []),
            back_image: String(p.back_image || ''),
            show_in_showcase: showInShowcase,
            sort_order: Number(maxOrderRow?.sort_order ?? 0) + 1,
          })
          .select('id')
          .single()
      );
      const newId = inserted.id;

      if (Array.isArray(p.images) && p.images.length > 0) {
        await mustExec(
          db.from('product_images').insert(
            p.images.map((img: any, idx: number) => ({
              product_id: newId,
              url: img.url,
              alt_text: img.alt_text || p.title,
              position: idx,
              focal_x: Math.max(0, Math.min(100, Math.round(Number(img.focal_x ?? 50)))),
              focal_y: Math.max(0, Math.min(100, Math.round(Number(img.focal_y ?? 0)))),
            }))
          )
        );
      }

      for (let idx = 0; idx < (p.options || []).length; idx++) {
        const opt = p.options[idx];
        const insertedOpt = await must<{ id: number }>(
          db.from('product_options').insert({ product_id: newId, name: opt.name, position: idx }).select('id').single()
        );
        if (Array.isArray(opt.values) && opt.values.length > 0) {
          await mustExec(
            db
              .from('product_option_values')
              .insert(opt.values.map((val: string) => ({ option_id: insertedOpt.id, value: val })))
          );
        }
      }

      await mustExec(
        db.from('product_variants').insert(
          variants.map((v: any, idx: number) => {
            const sellingPrice = Math.round(Number(v.price));
            const rawCompare =
              v.compare_at_price !== null && v.compare_at_price !== undefined && v.compare_at_price !== ''
                ? Math.round(Number(v.compare_at_price))
                : null;
            const compareAt = rawCompare && Number.isFinite(rawCompare) && rawCompare > sellingPrice ? rawCompare : null;
            return {
              product_id: newId,
              sku: v.sku || `KD-${newId}-${idx + 1}`,
              barcode: v.barcode || null,
              price: sellingPrice,
              compare_at_price: compareAt,
              cost: v.cost ? Number(v.cost) : null,
              stock_quantity: Number(v.stock_quantity ?? 0),
              weight: Number(v.weight ?? 0.5),
              option1: v.option1 || null,
              option2: v.option2 || null,
              option3: v.option3 || null,
              allow_backorder: v.allow_backorder ? 1 : 0,
              track_inventory: v.track_inventory === 0 ? 0 : 1,
            };
          })
        )
      );

      await syncProductExplicitColumns(newId);
      if (showInShowcase) {
        await syncProductToShowcase(newId, true);
      }

      await recordAudit(req.staff, 'CREATE_PRODUCT', 'product', newId, p.title);
      res.json({ product: (await hydrateProducts([newId], true))[0] });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to create product.' });
    }
  })
);

adminRouter.put(
  '/products/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const pid = Number(req.params.id);
    const existing = await mustMaybe<any>(db.from('products').select('*').eq('id', pid).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Product not found.' });
    const p = req.body;

    if (
      Array.isArray(p.variants) &&
      (p.variants.length === 0 || p.variants.some((v: any) => !Number.isFinite(Number(v.price)) || Number(v.price) <= 0))
    ) {
      return res.status(400).json({ error: 'Each variant must have a positive Selling Price.' });
    }

    try {
      if (p.slug && p.slug !== existing.slug) {
        await mustExec(
          db.from('redirects').upsert(
            { from_path: `/products/${existing.slug}`, to_path: `/products/${p.slug}` },
            { onConflict: 'from_path' }
          )
        );
      }

      const nextImageFit =
        p.image_fit !== undefined ? (p.image_fit === 'contain' ? 'contain' : 'cover') : existing.image_fit || 'cover';
      const nextShowInShowcase =
        p.show_in_showcase !== undefined ? (p.show_in_showcase ? 1 : 0) : existing.show_in_showcase ? 1 : 0;

      const nextTitle = p.title ?? existing.title;
      const nextType = p.product_type ?? existing.product_type;

      await mustExec(
        db
          .from('products')
          .update({
            title: nextTitle,
            name: nextTitle,
            slug: p.slug ?? existing.slug,
            description: p.description ?? existing.description,
            vendor: p.vendor ?? existing.vendor,
            product_type: nextType,
            category: nextType,
            tags: JSON.stringify(p.tags ?? safeJsonParse(existing.tags, [])),
            status: p.status ?? existing.status,
            seo_title: p.seo_title ?? existing.seo_title,
            seo_description: p.seo_description ?? existing.seo_description,
            is_featured: p.is_featured !== undefined ? (p.is_featured ? 1 : 0) : existing.is_featured,
            is_new: p.is_new !== undefined ? (p.is_new ? 1 : 0) : existing.is_new,
            sale_ends_at: p.sale_ends_at !== undefined ? p.sale_ends_at : existing.sale_ends_at,
            fit_note: p.fit_note !== undefined ? String(p.fit_note) : existing.fit_note || '',
            care_instructions:
              p.care_instructions !== undefined ? String(p.care_instructions) : existing.care_instructions || '',
            image_fit: nextImageFit,
            fabric: p.fabric !== undefined ? String(p.fabric) : existing.fabric || '',
            colors:
              p.colors !== undefined
                ? JSON.stringify(Array.isArray(p.colors) ? p.colors : [])
                : existing.colors || '[]',
            back_image: p.back_image !== undefined ? String(p.back_image) : existing.back_image || '',
            show_in_showcase: nextShowInShowcase,
            updated_at: new Date().toISOString(),
          })
          .eq('id', pid)
      );

      if (Array.isArray(p.images)) {
        await mustExec(db.from('product_images').delete().eq('product_id', pid));
        if (p.images.length > 0) {
          await mustExec(
            db.from('product_images').insert(
              p.images.map((img: any, idx: number) => ({
                product_id: pid,
                url: img.url,
                alt_text: img.alt_text || nextTitle,
                position: idx,
                focal_x: Math.max(0, Math.min(100, Math.round(Number(img.focal_x ?? 50)))),
                focal_y: Math.max(0, Math.min(100, Math.round(Number(img.focal_y ?? 0)))),
              }))
            )
          );
        }
      }

      if (Array.isArray(p.options)) {
        await mustExec(db.from('product_options').delete().eq('product_id', pid));
        for (let idx = 0; idx < p.options.length; idx++) {
          const opt = p.options[idx];
          const insertedOpt = await must<{ id: number }>(
            db.from('product_options').insert({ product_id: pid, name: opt.name, position: idx }).select('id').single()
          );
          if (Array.isArray(opt.values) && opt.values.length > 0) {
            await mustExec(
              db
                .from('product_option_values')
                .insert(opt.values.map((val: string) => ({ option_id: insertedOpt.id, value: val })))
            );
          }
        }
      }

      if (Array.isArray(p.variants)) {
        await mustExec(db.from('product_variants').delete().eq('product_id', pid));
        if (p.variants.length > 0) {
          await mustExec(
            db.from('product_variants').insert(
              p.variants.map((v: any, idx: number) => {
                const sellingPrice = Math.round(Number(v.price));
                const rawCompare =
                  v.compare_at_price !== null && v.compare_at_price !== undefined && v.compare_at_price !== ''
                    ? Math.round(Number(v.compare_at_price))
                    : null;
                const compareAt = rawCompare && Number.isFinite(rawCompare) && rawCompare > sellingPrice ? rawCompare : null;
                return {
                  product_id: pid,
                  sku: v.sku || `KD-${pid}-${idx + 1}`,
                  barcode: v.barcode || null,
                  price: sellingPrice,
                  compare_at_price: compareAt,
                  cost: v.cost ? Number(v.cost) : null,
                  stock_quantity: Number(v.stock_quantity ?? 0),
                  weight: Number(v.weight ?? 0.5),
                  option1: v.option1 || null,
                  option2: v.option2 || null,
                  option3: v.option3 || null,
                  allow_backorder: v.allow_backorder ? 1 : 0,
                  track_inventory: v.track_inventory === 0 ? 0 : 1,
                };
              })
            )
          );
        }
      }

      await syncProductExplicitColumns(pid);
      if (
        p.show_in_showcase !== undefined ||
        p.title !== undefined ||
        p.images !== undefined ||
        p.variants !== undefined
      ) {
        await syncProductToShowcase(pid, Boolean(nextShowInShowcase));
      }

      await recordAudit(req.staff, 'UPDATE_PRODUCT', 'product', pid, nextTitle);
      res.json({ product: (await hydrateProducts([pid], true))[0] });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to update product.' });
    }
  })
);

adminRouter.post(
  '/products/:id/duplicate',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const orig = (await hydrateProducts([Number(req.params.id)], true))[0];
    if (!orig) return res.status(404).json({ error: 'Product not found.' });
    const slug = `${orig.slug}-copy-${Date.now().toString().slice(-4)}`;

    const inserted = await must<{ id: number }>(
      db
        .from('products')
        .insert({
          title: `${orig.title} (Copy)`,
          name: `${orig.title} (Copy)`,
          slug,
          description: orig.description,
          vendor: orig.vendor,
          product_type: orig.product_type,
          category: orig.product_type,
          tags: JSON.stringify(orig.tags),
          status: 'draft',
          seo_title: orig.seo_title,
          seo_description: orig.seo_description,
          is_featured: 0,
          is_new: 0,
          fit_note: orig.fit_note || '',
          care_instructions: orig.care_instructions || '',
          image_fit: orig.image_fit || 'cover',
          fabric: orig.fabric || '',
          colors: JSON.stringify(orig.colors || []),
          back_image: orig.back_image || '',
          show_in_showcase: 0,
        })
        .select('id')
        .single()
    );
    const newId = inserted.id;

    if (orig.images.length > 0) {
      await mustExec(
        db.from('product_images').insert(
          orig.images.map((img, idx) => ({
            product_id: newId,
            url: img.url,
            alt_text: img.alt_text,
            position: idx,
            focal_x: img.focal_x ?? 50,
            focal_y: img.focal_y ?? 0,
          }))
        )
      );
    }

    for (let idx = 0; idx < orig.options.length; idx++) {
      const opt = orig.options[idx];
      const insertedOpt = await must<{ id: number }>(
        db.from('product_options').insert({ product_id: newId, name: opt.name, position: idx }).select('id').single()
      );
      if (opt.values.length > 0) {
        await mustExec(
          db.from('product_option_values').insert(opt.values.map((v) => ({ option_id: insertedOpt.id, value: v })))
        );
      }
    }

    if (orig.variants.length > 0) {
      await mustExec(
        db.from('product_variants').insert(
          orig.variants.map((v, idx) => ({
            product_id: newId,
            sku: `${v.sku}-COPY-${idx}`,
            price: v.price,
            compare_at_price: v.compare_at_price,
            cost: v.cost,
            stock_quantity: v.stock_quantity,
            weight: v.weight,
            option1: v.option1,
            option2: v.option2,
            option3: v.option3,
          }))
        )
      );
    }

    await syncProductExplicitColumns(newId);
    await recordAudit(req.staff, 'DUPLICATE_PRODUCT', 'product', newId, orig.title);
    res.json({ product: (await hydrateProducts([newId], true))[0] });
  })
);

adminRouter.delete(
  '/products/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const pid = Number(req.params.id);
    if (!Number.isInteger(pid) || pid <= 0) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }
    const existing = await mustMaybe<{ id: number; title: string }>(
      db.from('products').select('id, title').eq('id', pid).maybeSingle()
    );
    if (!existing) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const permanent = req.query.permanent === '1';
    const nowIso = new Date().toISOString();
    if (permanent) {
      const imgs = await must<Array<{ url: string }>>(db.from('product_images').select('url').eq('product_id', pid));
      for (const im of imgs) {
        await deleteStorageObject(im.url, STORAGE_BUCKET);
      }
      await mustExec(db.from('back_in_stock_requests').delete().eq('product_id', pid));
      await mustExec(db.from('showcase_items').delete().eq('product_id', pid));
      await mustExec(db.from('products').delete().eq('id', pid));
    } else {
      await mustExec(
        db.from('products').update({ deleted_at: nowIso, show_in_showcase: 0, updated_at: nowIso }).eq('id', pid)
      );
      await mustExec(
        db.from('showcase_items').update({ is_active: 0, is_center: 0, updated_at: nowIso }).eq('product_id', pid)
      );
    }

    await recordAudit(req.staff, permanent ? 'PERMANENT_DELETE_PRODUCT' : 'TRASH_PRODUCT', 'product', pid, existing.title);
    res.json({ ok: true, id: pid, permanent });
  })
);

adminRouter.post(
  '/products/:id/restore',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const pid = Number(req.params.id);
    const existing = await mustMaybe<{ id: number; title: string }>(
      db.from('products').select('id, title').eq('id', pid).maybeSingle()
    );
    if (!existing) return res.status(404).json({ error: 'Product not found.' });
    await mustExec(
      db.from('products').update({ deleted_at: null, updated_at: new Date().toISOString() }).eq('id', pid)
    );
    await recordAudit(req.staff, 'RESTORE_PRODUCT', 'product', pid, existing.title);
    res.json({ ok: true, product: (await hydrateProducts([pid], true))[0] });
  })
);

adminRouter.post(
  '/products/bulk',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { ids, action } = req.body as { ids: number[]; action: 'active' | 'draft' | 'archived' | 'delete' };
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'No products selected.' });
    const nowIso = new Date().toISOString();
    if (action === 'delete') {
      await mustExec(
        db.from('products').update({ deleted_at: nowIso, show_in_showcase: 0, updated_at: nowIso }).in('id', ids)
      );
      await mustExec(
        db.from('showcase_items').update({ is_active: 0, is_center: 0, updated_at: nowIso }).in('product_id', ids)
      );
    } else {
      await mustExec(db.from('products').update({ status: action, updated_at: nowIso }).in('id', ids));
    }
    await recordAudit(req.staff, 'BULK_PRODUCTS', 'product', ids.join(','), action);
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/products/export/csv',
  asyncHandler(async (_req, res) => {
    const products = await hydrateProducts(undefined, true);
    const header = 'ID,Title,Slug,Vendor,Type,Status,Price (PKR),Stock,SKU\n';
    const rows = products
      .map((p) => {
        const v = p.variants[0];
        return [
          p.id,
          p.title,
          p.slug,
          p.vendor,
          p.product_type,
          p.status,
          v?.price || 0,
          v?.stock_quantity || 0,
          v?.sku || '',
        ]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(',');
      })
      .join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="products-export.csv"');
    res.send(header + rows);
  })
);

adminRouter.post(
  '/products/import/csv',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { csv } = req.body as { csv: string };
    if (!csv) return res.status(400).json({ error: 'CSV content is required.' });
    const lines = csv.trim().split(/\r?\n/).slice(1);
    let imported = 0;

    for (const line of lines) {
      if (!line.trim()) continue;
      const cols = line.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
      const title = cols[0];
      if (!title) continue;
      const slug =
        (cols[1] || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')) + '-' + Math.floor(Math.random() * 900 + 100);
      const vendor = cols[2] || 'Outfits By KD';
      const type = cols[3] || 'Apparel';
      const price = Math.max(100, Number(cols[4] || 5000));
      const stock = Math.max(0, Number(cols[5] || 10));

      const ins = await must<{ id: number }>(
        db
          .from('products')
          .insert({
            title,
            name: title,
            slug,
            vendor,
            product_type: type,
            category: type,
            status: 'active',
          })
          .select('id')
          .single()
      );
      await mustExec(
        db.from('product_images').insert({ product_id: ins.id, url: '/src/assets/images/garment_charcoal_tunic_1796932376341.jpg', alt_text: title, position: 0 })
      );
      await mustExec(
        db.from('product_variants').insert({ product_id: ins.id, sku: `IMP-${ins.id}`, price, stock_quantity: stock })
      );
      await syncProductExplicitColumns(ins.id);
      imported++;
    }

    await recordAudit(req.staff, 'IMPORT_PRODUCTS_CSV', 'product', null, `${imported} rows`);
    res.json({ imported });
  })
);

adminRouter.get(
  '/inventory',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [variants, products, rawHistory] = await Promise.all([
      must<any[]>(db.from('product_variants').select('*').order('stock_quantity', { ascending: true })),
      must<any[]>(db.from('products').select('id, title, slug, status, deleted_at').is('deleted_at', null)),
      must<any[]>(db.from('stock_history').select('*').order('created_at', { ascending: false }).limit(30)),
    ]);

    const prodMap = new Map<number, any>(products.map((p) => [p.id, p]));
    const varMap = new Map<number, any>(variants.map((v) => [v.id, v]));

    const items = variants
      .filter((v) => prodMap.has(v.product_id))
      .map((v) => {
        const p = prodMap.get(v.product_id);
        return {
          ...v,
          product_title: p.title,
          product_slug: p.slug,
          product_status: p.status,
        };
      });

    const history = rawHistory.map((h) => ({
      ...h,
      product_title: prodMap.get(h.product_id)?.title || '',
      sku: varMap.get(h.variant_id)?.sku || '',
    }));

    res.json({ items, history });
  })
);

adminRouter.patch(
  '/inventory/:variantId',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const vid = Number(req.params.variantId);
    const { stock_quantity, reason } = req.body;
    const variant = await mustMaybe<any>(db.from('product_variants').select('*').eq('id', vid).maybeSingle());
    if (!variant) return res.status(404).json({ error: 'Variant not found.' });
    const nextQty = Math.max(0, Number(stock_quantity));
    const delta = nextQty - variant.stock_quantity;

    await mustExec(
      db
        .from('product_variants')
        .update({ stock_quantity: nextQty, updated_at: new Date().toISOString() })
        .eq('id', vid)
    );
    await mustExec(
      db.from('stock_history').insert({
        variant_id: vid,
        product_id: variant.product_id,
        delta,
        previous_qty: variant.stock_quantity,
        new_qty: nextQty,
        reason: reason || 'admin_adjustment',
      })
    );
    await syncProductExplicitColumns(variant.product_id);
    await recordAudit(req.staff, 'ADJUST_STOCK', 'variant', vid, `${variant.stock_quantity} -> ${nextQty}`);
    res.json({ ok: true });
  })
);

// --- 6.5 Collections ---
adminRouter.get(
  '/collections',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [cols, links] = await Promise.all([
      must<any[]>(db.from('collections').select('*').order('sort_order', { ascending: true })),
      must<any[]>(db.from('collection_products').select('*').order('position', { ascending: true })),
    ]);

    const byCol = new Map<number, number[]>();
    for (const lk of links) {
      const arr = byCol.get(lk.collection_id) || [];
      arr.push(lk.product_id);
      byCol.set(lk.collection_id, arr);
    }

    res.json({
      collections: cols.map((c) => ({
        ...c,
        rules: safeJsonParse(c.rules, []),
        product_ids: byCol.get(c.id) || [],
      })),
    });
  })
);

adminRouter.post(
  '/collections',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const c = req.body;
    if (!c.title || !c.slug) return res.status(400).json({ error: 'Title and slug required.' });
    const ins = await must<{ id: number }>(
      db
        .from('collections')
        .insert({
          title: c.title,
          slug: c.slug,
          description: c.description || '',
          image: isSafeImagePath(c.image),
          type: c.type || 'manual',
          rules: JSON.stringify(c.rules || []),
          seo_title: c.seo_title || c.title,
          seo_description: c.seo_description || '',
          sort_order: Number(c.sort_order || 0),
        })
        .select('id')
        .single()
    );
    if (c.type !== 'automatic' && Array.isArray(c.product_ids) && c.product_ids.length > 0) {
      await mustExec(
        db
          .from('collection_products')
          .upsert(c.product_ids.map((pid: number, idx: number) => ({ collection_id: ins.id, product_id: pid, position: idx })))
      );
    }
    await recordAudit(req.staff, 'CREATE_COLLECTION', 'collection', ins.id, c.title);
    res.json({ id: ins.id });
  })
);

adminRouter.put(
  '/collections/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const cid = Number(req.params.id);
    const c = req.body;
    await mustExec(
      db
        .from('collections')
        .update({
          title: c.title,
          slug: c.slug,
          description: c.description || '',
          image: isSafeImagePath(c.image),
          type: c.type || 'manual',
          rules: JSON.stringify(c.rules || []),
          seo_title: c.seo_title || c.title,
          seo_description: c.seo_description || '',
          sort_order: Number(c.sort_order || 0),
          updated_at: new Date().toISOString(),
        })
        .eq('id', cid)
    );
    if (c.type !== 'automatic' && Array.isArray(c.product_ids)) {
      await mustExec(db.from('collection_products').delete().eq('collection_id', cid));
      if (c.product_ids.length > 0) {
        await mustExec(
          db
            .from('collection_products')
            .upsert(c.product_ids.map((pid: number, idx: number) => ({ collection_id: cid, product_id: pid, position: idx })))
        );
      }
    }
    await recordAudit(req.staff, 'UPDATE_COLLECTION', 'collection', cid, c.title);
    res.json({ ok: true });
  })
);

adminRouter.delete(
  '/collections/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    await mustExec(getDb().from('collections').delete().eq('id', Number(req.params.id)));
    res.json({ ok: true });
  })
);

// --- 6.6 Customers ---
adminRouter.get(
  '/customers',
  asyncHandler(async (_req, res) => {
    const rows = await must<any[]>(
      getDb()
        .from('customers')
        .select('id, email, name, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at')
        .order('created_at', { ascending: false })
    );
    res.json({
      customers: rows.map((c) => ({ ...c, tags: safeJsonParse(c.tags, []) })),
    });
  })
);

adminRouter.patch(
  '/customers/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { tags } = req.body;
    await mustExec(
      getDb()
        .from('customers')
        .update({ tags: JSON.stringify(tags || []), updated_at: new Date().toISOString() })
        .eq('id', id)
    );
    await recordAudit(req.staff, 'UPDATE_CUSTOMER_TAGS', 'customer', id);
    res.json({ ok: true });
  })
);

// --- 6.7 Discounts & Gift Cards ---
adminRouter.get(
  '/discounts',
  asyncHandler(async (_req, res) => {
    const discounts = await must<any[]>(getDb().from('discounts').select('*').order('created_at', { ascending: false }));
    res.json({ discounts });
  })
);

adminRouter.post(
  '/discounts',
  asyncHandler(async (req: AuthedRequest, res) => {
    const d = req.body;
    const code = String(d.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'Discount code is required.' });
    const ins = await must<{ id: number }>(
      getDb()
        .from('discounts')
        .insert({
          code,
          type: d.type || 'percentage',
          value: Number(d.value || 10),
          min_order: Number(d.min_order || 0),
          usage_limit: d.usage_limit ? Number(d.usage_limit) : null,
          ends_at: d.ends_at || null,
          applies_to: d.applies_to || 'all',
          is_active: d.is_active === 0 ? 0 : 1,
        })
        .select('id')
        .single()
    );
    await recordAudit(req.staff, 'CREATE_DISCOUNT', 'discount', code);
    res.json({ id: ins.id });
  })
);

adminRouter.patch(
  '/discounts/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { is_active } = req.body;
    await mustExec(
      getDb()
        .from('discounts')
        .update({ is_active: is_active ? 1 : 0, updated_at: new Date().toISOString() })
        .eq('id', id)
    );
    res.json({ ok: true });
  })
);

adminRouter.delete(
  '/discounts/:id',
  asyncHandler(async (req, res) => {
    await mustExec(getDb().from('discounts').delete().eq('id', Number(req.params.id)));
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/gift-cards',
  asyncHandler(async (_req, res) => {
    const giftCards = await must<any[]>(getDb().from('gift_cards').select('*').order('created_at', { ascending: false }));
    res.json({ giftCards });
  })
);

adminRouter.post(
  '/gift-cards',
  asyncHandler(async (req: AuthedRequest, res) => {
    const { code, balance } = req.body;
    const cleanCode = String(code || `KD-${Math.random().toString(36).slice(2, 8).toUpperCase()}`).toUpperCase();
    const amt = Math.max(100, Number(balance || 5000));
    await mustExec(
      getDb().from('gift_cards').insert({ code: cleanCode, balance: amt, initial_balance: amt, is_active: 1 })
    );
    await recordAudit(req.staff, 'CREATE_GIFT_CARD', 'gift_card', cleanCode, `Rs. ${amt}`);
    res.json({ code: cleanCode });
  })
);

// --- 6.8 Reviews & 6.2 Returns ---
adminRouter.get(
  '/reviews',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [reviews, products] = await Promise.all([
      must<any[]>(db.from('reviews').select('*').order('created_at', { ascending: false })),
      must<Array<{ id: number; title: string }>>(db.from('products').select('id, title')),
    ]);
    const prodMap = new Map(products.map((p) => [p.id, p.title]));
    res.json({
      reviews: reviews.map((r) => ({
        ...r,
        product_title: prodMap.get(r.product_id) || '',
        photos: safeJsonParse(r.photos, []),
      })),
    });
  })
);

adminRouter.patch(
  '/reviews/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const { status, reply } = req.body;
    const existing = await mustMaybe<any>(db.from('reviews').select('*').eq('id', id).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Review not found.' });
    await mustExec(
      db
        .from('reviews')
        .update({
          status: status || existing.status,
          reply: reply !== undefined ? reply : existing.reply,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
    );
    await recordAudit(req.staff, 'MODERATE_REVIEW', 'review', id, status);
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/returns',
  asyncHandler(async (_req, res) => {
    const rows = await must<any[]>(getDb().from('returns').select('*').order('created_at', { ascending: false }));
    res.json({ returns: rows.map((r) => ({ ...r, items: safeJsonParse(r.items, []) })) });
  })
);

adminRouter.patch(
  '/returns/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const parsed = z
      .object({
        status: z.enum(['requested', 'approved', 'rejected', 'refunded']).optional(),
        refund_amount: z.number().min(0).optional(),
        admin_note: z.string().max(500).optional(),
        refund_to_credit: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid return update payload.' });

    const { status, refund_amount, admin_note, refund_to_credit } = parsed.data;
    const existing = await mustMaybe<any>(db.from('returns').select('*').eq('id', id).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Return request not found.' });

    const nextStatus = status || existing.status;
    const refundVal = Math.max(0, Math.round(refund_amount !== undefined ? refund_amount : existing.refund_amount));
    const nowIso = new Date().toISOString();

    if (nextStatus === 'refunded' && existing.status !== 'refunded' && refund_to_credit) {
      const order = await mustMaybe<{ customer_id: number | null; email: string }>(
        db.from('orders').select('customer_id, email').eq('id', existing.order_id).maybeSingle()
      );
      const targetCust = order?.customer_id
        ? await mustMaybe<any>(db.from('customers').select('id, email, store_credit').eq('id', order.customer_id).maybeSingle())
        : await mustMaybe<any>(
            db.from('customers').select('id, email, store_credit').ilike('email', existing.customer_email).maybeSingle()
          );

      if (!targetCust) {
        return res.status(400).json({
          error: 'Customer does not have a registered Store Credit wallet. Issue a bank/JazzCash refund instead.',
        });
      }

      await mustExec(
        db
          .from('customers')
          .update({ store_credit: Number(targetCust.store_credit || 0) + refundVal, updated_at: nowIso })
          .eq('id', targetCust.id)
      );
      await mustExec(
        db.from('order_events').insert({
          order_id: existing.order_id,
          status: 'refunded',
          note: `Credited Rs. ${refundVal.toLocaleString()} to customer Store Credit wallet`,
        })
      );
    } else if (nextStatus === 'refunded' && existing.status !== 'refunded') {
      await mustExec(
        db.from('orders').update({ payment_status: 'refunded', updated_at: nowIso }).eq('id', existing.order_id)
      );
      await mustExec(
        db.from('order_events').insert({
          order_id: existing.order_id,
          status: 'refunded',
          note: `Return refunded (Rs. ${refundVal.toLocaleString()})`,
        })
      );
    }

    await mustExec(
      db
        .from('returns')
        .update({
          status: nextStatus,
          refund_amount: refundVal,
          admin_note: admin_note ?? existing.admin_note,
          updated_at: nowIso,
        })
        .eq('id', id)
    );

    if (nextStatus === 'refunded' || nextStatus === 'approved') {
      const msg =
        nextStatus === 'refunded' && refund_to_credit
          ? `Your return for ${existing.order_number} has been credited Rs. ${refundVal.toLocaleString()} to your Outfits By KD Store Credit wallet.`
          : `Your return for ${existing.order_number} status is now: ${nextStatus.toUpperCase()}.`;
      await mustExec(
        db.from('email_logs').insert({
          recipient: existing.customer_email,
          subject: `Return Update for ${existing.order_number}`,
          template: 'return_update',
          body_preview: msg,
        })
      );
    }

    await recordAudit(
      req.staff,
      'UPDATE_RETURN',
      'return',
      id,
      `${nextStatus}${refund_to_credit ? ' (store_credit)' : ''}`
    );
    res.json({ ok: true });
  })
);

// --- 6.9 Marketing & Abandoned Carts ---
adminRouter.get(
  '/marketing',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [abandonedRaw, subscribers, emailLogs, bisRaw, contactMessages, products, variants] = await Promise.all([
      must<any[]>(db.from('abandoned_carts').select('*').order('created_at', { ascending: false }).limit(50)),
      must<any[]>(db.from('newsletter_subscribers').select('*').order('subscribed_at', { ascending: false })),
      must<any[]>(db.from('email_logs').select('*').order('created_at', { ascending: false }).limit(40)),
      must<any[]>(db.from('back_in_stock_requests').select('*').order('created_at', { ascending: false })),
      must<any[]>(db.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(40)),
      must<Array<{ id: number; title: string }>>(db.from('products').select('id, title')),
      must<Array<{ id: number; sku: string; option1: string | null; option2: string | null }>>(
        db.from('product_variants').select('id, sku, option1, option2')
      ),
    ]);

    const prodMap = new Map(products.map((p) => [p.id, p.title]));
    const varMap = new Map(variants.map((v) => [v.id, v]));

    res.json({
      abandonedCarts: abandonedRaw.map((c) => ({ ...c, items: safeJsonParse(c.items, []) })),
      subscribers,
      emailLogs,
      backInStock: bisRaw.map((b) => {
        const v = varMap.get(b.variant_id);
        return {
          ...b,
          product_title: prodMap.get(b.product_id) || '',
          sku: v?.sku || '',
          option1: v?.option1 || '',
          option2: v?.option2 || '',
        };
      }),
      contactMessages,
    });
  })
);

adminRouter.post(
  '/marketing/recover/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const cart = await mustMaybe<any>(db.from('abandoned_carts').select('*').eq('id', id).maybeSingle());
    if (!cart) return res.status(404).json({ error: 'Abandoned cart not found.' });
    await mustExec(
      db
        .from('abandoned_carts')
        .update({ reminders_sent: Number(cart.reminders_sent || 0) + 1, updated_at: new Date().toISOString() })
        .eq('id', id)
    );
    await mustExec(
      db.from('email_logs').insert({
        recipient: cart.email || cart.phone || 'customer',
        subject: 'Complete your Outfits By KD order — your pieces are reserved',
        template: 'abandoned_cart_recovery',
        body_preview: `Recovery reminder sent for cart total Rs. ${Number(cart.subtotal || 0).toLocaleString()}. Use WELCOME10 at checkout.`,
      })
    );
    await recordAudit(req.staff, 'SEND_CART_RECOVERY', 'abandoned_cart', id);
    res.json({ ok: true });
  })
);

// --- 6.10 Content & Theme Editor ---
adminRouter.get(
  '/content',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [rawSections, pages, posts, menus, menuItems, rawSettings] = await Promise.all([
      must<any[]>(db.from('homepage_sections').select('*').order('position', { ascending: true })),
      must<any[]>(db.from('pages').select('*').order('id', { ascending: true })),
      must<any[]>(db.from('blog_posts').select('*').order('published_at', { ascending: false })),
      must<any[]>(db.from('menus').select('*')),
      must<any[]>(db.from('menu_items').select('*').order('position', { ascending: true })),
      mustMaybe<any>(
        db.from('site_settings').select('announcement_messages, announcement_config, bg_image').eq('id', 1).maybeSingle()
      ),
    ]);

    res.json({
      sections: rawSections.map((s) => ({ ...s, content: safeJsonParse(s.content, {}) })),
      pages,
      posts,
      menus,
      menuItems,
      announcementMessages: safeJsonParse(rawSettings?.announcement_messages, []),
      announcementConfig: safeJsonParse(rawSettings?.announcement_config, {
        enabled: true,
        bg_color: '#F7F7F8',
        text_color: '#1F2937',
      }),
      bgImage: rawSettings?.bg_image || '',
    });
  })
);

adminRouter.patch(
  '/announcement-bar',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { messages, config } = req.body as {
      messages?: string[];
      config?: { enabled?: boolean; bg_color?: string; text_color?: string };
    };
    const cleanMessages = Array.isArray(messages)
      ? messages.map((m) => String(m || '').trim()).filter(Boolean)
      : undefined;
    const existing = await mustMaybe<any>(
      db.from('site_settings').select('announcement_messages, announcement_config').eq('id', 1).maybeSingle()
    );
    const nextMessages = cleanMessages ?? safeJsonParse(existing?.announcement_messages, []);
    const prevConfig = safeJsonParse(existing?.announcement_config, {
      enabled: true,
      bg_color: '#F7F7F8',
      text_color: '#1F2937',
    });
    const nextConfig = {
      enabled: config?.enabled !== undefined ? Boolean(config.enabled) : prevConfig.enabled,
      bg_color: String(config?.bg_color || prevConfig.bg_color || '#F7F7F8'),
      text_color: String(config?.text_color || prevConfig.text_color || '#1F2937'),
    };
    await mustExec(
      db
        .from('site_settings')
        .update({
          announcement_messages: JSON.stringify(nextMessages),
          announcement_config: JSON.stringify(nextConfig),
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
    );
    await recordAudit(req.staff, 'UPDATE_ANNOUNCEMENT_BAR', 'site_settings', 1);
    res.json({ ok: true, announcementMessages: nextMessages, announcementConfig: nextConfig });
  })
);

function normalizeHeroSectionContentForDb(rawContent: any, heroRow: { title?: string; subtitle?: string }) {
  const content = rawContent && typeof rawContent === 'object' ? { ...rawContent } : {};
  let slides: any[];
  if (Array.isArray(content.slides) && content.slides.length > 0) {
    slides = content.slides.map((sl: any, idx: number) => {
      const desk =
        sl.heroBannerDesktop !== undefined
          ? String(sl.heroBannerDesktop || '')
          : sl.desktopImage !== undefined
          ? String(sl.desktopImage || '')
          : idx === 0 && content.heroBannerDesktop !== undefined
          ? String(content.heroBannerDesktop || '')
          : idx === 0 && content.image !== undefined
          ? String(content.image || '')
          : '';
      let mob = '';
      if (sl.heroBannerMobile !== undefined) {
        mob = String(sl.heroBannerMobile || '');
      } else if (sl.mobileImage !== undefined) {
        const legacyMob = String(sl.mobileImage || '');
        mob = legacyMob && legacyMob !== desk ? legacyMob : '';
      } else if (idx === 0 && content.heroBannerMobile !== undefined) {
        mob = String(content.heroBannerMobile || '');
      }
      const next = { ...sl, heroBannerDesktop: desk, heroBannerMobile: mob };
      delete next.desktopImage;
      delete next.mobileImage;
      return next;
    });
  } else {
    const desk =
      content.heroBannerDesktop !== undefined
        ? String(content.heroBannerDesktop || '')
        : content.image !== undefined
        ? String(content.image || '')
        : '';
    const mob = content.heroBannerMobile !== undefined ? String(content.heroBannerMobile || '') : '';
    slides = [
      {
        id: 'slide-1',
        visible: true,
        heroBannerDesktop: desk,
        heroBannerMobile: mob,
        fit: 'cover',
        focalX: 50,
        focalY: 35,
        overlayColor: '#FFFFFF',
        overlayOpacity: 35,
        eyebrow: content.eyebrow || 'Autumn / Summer Atelier Edit',
        heading: heroRow?.title || 'Crafted for Warm Days & Quiet Evenings',
        subheading: heroRow?.subtitle || '',
        buttonText: content.ctaText || 'Shop Now',
        buttonLink: content.ctaUrl || '/collections/all',
        secondaryText: content.secondaryText || '',
        secondaryLink: content.secondaryUrl || '/collections/new-arrivals',
        textAlign: 'left',
        verticalAlign: 'bottom',
        textColor: '#1F2937',
        fontSize: 'lg',
      },
    ];
  }

  content.slides = slides;
  content.heroBannerDesktop = String(slides[0]?.heroBannerDesktop || '');
  content.heroBannerMobile = String(slides[0]?.heroBannerMobile || '');
  delete content.image;
  return content;
}

adminRouter.put(
  '/homepage-sections',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { sections } = req.body as { sections: any[] };
    if (!Array.isArray(sections)) return res.status(400).json({ error: 'Invalid sections array.' });

    const nowIso = new Date().toISOString();
    for (let idx = 0; idx < sections.length; idx++) {
      const s = sections[idx];
      const nextContent =
        s.type === 'hero'
          ? normalizeHeroSectionContentForDb(s.content || {}, { title: s.title, subtitle: s.subtitle })
          : s.content || {};
      await mustExec(
        db
          .from('homepage_sections')
          .update({
            title: s.title,
            subtitle: s.subtitle || '',
            content: JSON.stringify(nextContent),
            position: idx + 1,
            is_visible: s.is_visible ? 1 : 0,
            updated_at: nowIso,
          })
          .eq('id', s.id)
      );
    }

    await recordAudit(req.staff, 'UPDATE_THEME_SECTIONS', 'homepage_sections', null);
    res.json({ ok: true });
  })
);

adminRouter.post(
  '/hero-banner/:slot',
  asyncHandler(async (req: AuthedRequest, res) => {
    const slot = String(req.params.slot || '').toLowerCase();
    if (slot !== 'desktop' && slot !== 'mobile') {
      return res.status(400).json({ error: 'Banner slot must be desktop or mobile.' });
    }

    const parsed = z
      .object({
        dataUrl: z.string().min(20),
        slideId: z.string().optional(),
        slideIndex: z.number().int().min(0).max(20).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid image data is required.' });
    }

    const match = parsed.data.dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Only JPG, PNG, or WebP images are allowed for hero banners.' });
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ error: 'Hero banner image must be 8 MB or smaller.' });
    }

    const maxWidth = slot === 'desktop' ? 1920 : 1080;
    const maxHeight = slot === 'desktop' ? 900 : 1350;
    let webpBuffer: Buffer;
    try {
      webpBuffer = await compressBufferToWebP(buffer, 200 * 1024, maxWidth, maxHeight);
    } catch {
      return res.status(400).json({ error: 'Unable to process hero banner image.' });
    }

    const db = getDb();
    const heroRow = await mustMaybe<any>(db.from('homepage_sections').select('*').eq('type', 'hero').maybeSingle());
    if (!heroRow) {
      return res.status(404).json({ error: 'Hero section not found.' });
    }

    const content = normalizeHeroSectionContentForDb(safeJsonParse(heroRow.content, {}), heroRow);
    const reqSlideId = String(parsed.data.slideId || '').trim();
    const reqSlideIndex = parsed.data.slideIndex;
    let targetIdx = reqSlideId ? content.slides.findIndex((s: any) => String(s.id) === reqSlideId) : -1;
    if (targetIdx === -1 && typeof reqSlideIndex === 'number') {
      if (reqSlideIndex < content.slides.length) {
        targetIdx = reqSlideIndex;
      } else if (reqSlideIndex === content.slides.length) {
        content.slides.push({
          ...content.slides[0],
          id: reqSlideId || `slide-${Date.now()}`,
          heroBannerDesktop: '',
          heroBannerMobile: '',
          heading: `Slide ${reqSlideIndex + 1}`,
        });
        targetIdx = content.slides.length - 1;
      }
    }
    if (targetIdx < 0) targetIdx = 0;

    const targetSlide = content.slides[targetIdx];
    const safeSlideSuffix = String(targetSlide.id || `slide-${targetIdx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const objectName =
      targetIdx === 0
        ? slot === 'desktop'
          ? 'hero/hero-desktop.webp'
          : 'hero/hero-mobile.webp'
        : slot === 'desktop'
          ? `hero/hero-desktop-${safeSlideSuffix}.webp`
          : `hero/hero-mobile-${safeSlideSuffix}.webp`;

    const url = await uploadBufferToStorage(STORAGE_BUCKET, objectName, webpBuffer, 'image/webp', true);

    // Update ONLY the requested slot field; never touch or overwrite the opposite field
    if (slot === 'desktop') {
      targetSlide.heroBannerDesktop = url;
      if (targetIdx === 0) {
        content.heroBannerDesktop = url;
      }
    } else {
      targetSlide.heroBannerMobile = url;
      if (targetIdx === 0) {
        content.heroBannerMobile = url;
      }
    }

    await mustExec(
      db
        .from('homepage_sections')
        .update({ content: JSON.stringify(content), updated_at: new Date().toISOString() })
        .eq('id', heroRow.id)
    );
    await recordAudit(req.staff, `UPLOAD_HERO_BANNER_${slot.toUpperCase()}`, 'homepage_sections', heroRow.id, url);

    const updated = await must<any>(db.from('homepage_sections').select('*').eq('id', heroRow.id).single());
    res.json({
      ok: true,
      slot,
      url,
      slideId: targetSlide.id,
      slideIndex: targetIdx,
      heroBannerDesktop: String(targetSlide.heroBannerDesktop || ''),
      heroBannerMobile: String(targetSlide.heroBannerMobile || ''),
      section: { ...updated, content: safeJsonParse(updated.content, {}) },
    });
  })
);

adminRouter.delete(
  '/hero-banner/:slot',
  asyncHandler(async (req: AuthedRequest, res) => {
    const slot = String(req.params.slot || '').toLowerCase();
    if (slot !== 'desktop' && slot !== 'mobile') {
      return res.status(400).json({ error: 'Banner slot must be desktop or mobile.' });
    }

    const db = getDb();
    const heroRow = await mustMaybe<any>(db.from('homepage_sections').select('*').eq('type', 'hero').maybeSingle());
    if (!heroRow) {
      return res.status(404).json({ error: 'Hero section not found.' });
    }

    const content = normalizeHeroSectionContentForDb(safeJsonParse(heroRow.content, {}), heroRow);
    const reqSlideId = String(req.query.slideId || req.body?.slideId || '').trim();
    const reqSlideIndexRaw = req.query.slideIndex ?? req.body?.slideIndex;
    const reqSlideIndex = reqSlideIndexRaw !== undefined ? Number(reqSlideIndexRaw) : undefined;

    let targetIdx = reqSlideId ? content.slides.findIndex((s: any) => String(s.id) === reqSlideId) : -1;
    if (
      targetIdx === -1 &&
      reqSlideIndex !== undefined &&
      Number.isInteger(reqSlideIndex) &&
      reqSlideIndex >= 0 &&
      reqSlideIndex < content.slides.length
    ) {
      targetIdx = reqSlideIndex;
    }
    if (targetIdx < 0) targetIdx = 0;

    const targetSlide = content.slides[targetIdx];
    const oldUrl =
      slot === 'desktop' ? String(targetSlide.heroBannerDesktop || '') : String(targetSlide.heroBannerMobile || '');

    // Clear ONLY the deleted slot field; keep the other slot untouched
    if (slot === 'desktop') {
      targetSlide.heroBannerDesktop = '';
      if (targetIdx === 0) {
        content.heroBannerDesktop = '';
      }
    } else {
      targetSlide.heroBannerMobile = '';
      if (targetIdx === 0) {
        content.heroBannerMobile = '';
      }
    }

    await mustExec(
      db
        .from('homepage_sections')
        .update({ content: JSON.stringify(content), updated_at: new Date().toISOString() })
        .eq('id', heroRow.id)
    );

    if (oldUrl) {
      const bareOld = oldUrl.split('?')[0];
      const stillReferenced = content.slides.some((s: any) => {
        const d = String(s.heroBannerDesktop || '').split('?')[0];
        const m = String(s.heroBannerMobile || '').split('?')[0];
        return d === bareOld || m === bareOld;
      });
      if (!stillReferenced) {
        await deleteStorageObject(oldUrl, STORAGE_BUCKET);
      }
    }

    await recordAudit(req.staff, `DELETE_HERO_BANNER_${slot.toUpperCase()}`, 'homepage_sections', heroRow.id);
    const updated = await must<any>(db.from('homepage_sections').select('*').eq('id', heroRow.id).single());
    res.json({
      ok: true,
      slot,
      slideId: targetSlide.id,
      slideIndex: targetIdx,
      heroBannerDesktop: String(targetSlide.heroBannerDesktop || ''),
      heroBannerMobile: String(targetSlide.heroBannerMobile || ''),
      section: { ...updated, content: safeJsonParse(updated.content, {}) },
    });
  })
);

adminRouter.put(
  '/pages/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { title, content } = req.body;
    await mustExec(
      getDb()
        .from('pages')
        .update({ title, content, updated_at: new Date().toISOString() })
        .eq('id', id)
    );
    await recordAudit(req.staff, 'UPDATE_PAGE', 'page', id, title);
    res.json({ ok: true });
  })
);

adminRouter.post(
  '/blog',
  asyncHandler(async (req: AuthedRequest, res) => {
    const b = req.body;
    const slug = b.slug || String(b.title).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const ins = await must<{ id: number }>(
      getDb()
        .from('blog_posts')
        .insert({
          title: b.title,
          slug,
          excerpt: b.excerpt || '',
          content: b.content || '',
          cover_image: isSafeImagePath(b.cover_image),
          author: b.author || req.staff?.name || 'Outfits By KD Editorial',
        })
        .select('id')
        .single()
    );
    await recordAudit(req.staff, 'CREATE_BLOG_POST', 'blog_post', ins.id, b.title);
    res.json({ id: ins.id });
  })
);

adminRouter.delete(
  '/blog/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    await mustExec(getDb().from('blog_posts').delete().eq('id', Number(req.params.id)));
    res.json({ ok: true });
  })
);

adminRouter.put(
  '/menus/:id/items',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const menuId = Number(req.params.id);
    const { items } = req.body as { items: Array<{ label: string; url: string; is_visible?: number | boolean }> };
    if (!Array.isArray(items)) return res.status(400).json({ error: 'Invalid menu items.' });

    await mustExec(db.from('menu_items').delete().eq('menu_id', menuId).is('parent_id', null));
    if (items.length > 0) {
      await mustExec(
        db.from('menu_items').insert(
          items.map((it, idx) => ({
            menu_id: menuId,
            parent_id: null,
            label: String(it.label || '').trim() || 'Link',
            url: String(it.url || '/').trim() || '/',
            position: idx + 1,
            is_visible: it.is_visible === 0 || it.is_visible === false ? 0 : 1,
          }))
        )
      );
    }

    await recordAudit(req.staff, 'UPDATE_MENU', 'menu', menuId);
    res.json({ ok: true });
  })
);

// --- 6.12 Settings, Shipping Zones, Staff Roles & Audit Logs ---
adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [raw, shippingZones, staff, auditLogs] = await Promise.all([
      mustMaybe<any>(db.from('site_settings').select('*').eq('id', 1).maybeSingle()),
      must<any[]>(db.from('shipping_zones').select('*').order('city', { ascending: true })),
      must<any[]>(db.from('staff_users').select('id, name, email, role, permissions, is_active, created_at')),
      must<any[]>(db.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(40)),
    ]);

    res.json({
      settings: {
        ...raw,
        announcement_messages: safeJsonParse(raw?.announcement_messages, []),
        announcement_config: safeJsonParse(raw?.announcement_config, {
          enabled: true,
          bg_color: '#F7F7F8',
          text_color: '#1F2937',
        }),
        social_links: safeJsonParse(raw?.social_links, {}),
        payment_methods: safeJsonParse(raw?.payment_methods, {}),
        bank_details: resolveBankDetails(raw),
        gateway_mode: getEffectiveGatewayMode(raw),
        gateway_status: getGatewayEnvStatus(),
        return_days: Math.max(1, Number(raw?.return_days || 7)),
      },
      shippingZones,
      staff,
      auditLogs,
    });
  })
);

function isSafeImagePath(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.startsWith('svg:')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return s;
  } catch {
    // reject non-HTTP/relative/local paths
  }
  return '';
}

async function compressBufferToWebP(
  inputBuffer: Buffer,
  maxBytes: number,
  maxWidth: number,
  maxHeight: number
): Promise<Buffer> {
  const meta = await sharp(inputBuffer, { failOn: 'none' }).metadata();
  const baseW = Math.min(meta.width || maxWidth, maxWidth);
  const baseH = Math.min(meta.height || maxHeight, maxHeight);
  const qualities = [82, 72, 62, 52, 42, 34];

  for (let pass = 0; pass < 5; pass++) {
    const scale = Math.pow(0.78, pass);
    const targetW = Math.max(240, Math.round(baseW * scale));
    const targetH = Math.max(240, Math.round(baseH * scale));
    const resized = await sharp(inputBuffer, { failOn: 'none' })
      .rotate()
      .resize({ width: targetW, height: targetH, fit: 'inside', withoutEnlargement: true })
      .toBuffer();

    for (const quality of qualities) {
      const candidate = await sharp(resized).webp({ quality, effort: 4 }).toBuffer();
      if (candidate.length <= maxBytes) {
        return candidate;
      }
    }
  }

  return sharp(inputBuffer, { failOn: 'none' })
    .rotate()
    .resize({
      width: Math.max(240, Math.round(baseW * 0.45)),
      height: Math.max(240, Math.round(baseH * 0.45)),
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 30, effort: 4 })
    .toBuffer();
}

adminRouter.post(
  '/upload',
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        dataUrl: z.string().min(20),
        category: z.enum(['product', 'hero', 'general', 'logo']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid image data is required.' });
    }

    const match = parsed.data.dataUrl.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Only JPEG, PNG, WebP, or GIF images are allowed.' });
    }

    const inputType = match[1].toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image must be smaller than 8 MB.' });
    }

    let hasTransparency = false;
    try {
      const meta = await sharp(buffer, { failOn: 'none' }).metadata();
      if (meta.hasAlpha) {
        const stats = await sharp(buffer, { failOn: 'none' }).stats();
        const alphaCh = stats.channels?.[3];
        if (alphaCh && alphaCh.min < 250) {
          hasTransparency = true;
        }
      }
    } catch {
      // ignore metadata check fallback
    }

    const isGif = inputType === 'gif';
    let finalBuffer: Buffer = buffer;
    let finalExt = '.webp';
    let contentType = 'image/webp';
    if (isGif) {
      finalExt = '.gif';
      contentType = 'image/gif';
    } else {
      const isHero = parsed.data.category === 'hero';
      const isLogo = parsed.data.category === 'logo';
      const maxBytes = isHero ? 200 * 1024 : isLogo ? 120 * 1024 : 100 * 1024;
      const maxW = isHero ? 1920 : isLogo ? 640 : 1200;
      const maxH = isHero ? 1080 : isLogo ? 320 : 1600;
      try {
        finalBuffer = await compressBufferToWebP(buffer, maxBytes, maxW, maxH);
      } catch {
        return res.status(400).json({ error: 'Unable to optimize image to WebP.' });
      }
    }

    const folder = parsed.data.category || 'general';
    const filename = `theme_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${finalExt}`;
    const objectPath = `${folder}/${filename}`;
    const url = await uploadBufferToStorage(STORAGE_BUCKET, objectPath, finalBuffer, contentType, true);

    await recordAudit(req.staff, 'UPLOAD_IMAGE', 'media', objectPath);
    res.json({ url, size: finalBuffer.length, format: isGif ? 'gif' : 'webp', hasTransparency });
  })
);

adminRouter.patch(
  '/theme-background',
  asyncHandler(async (req: AuthedRequest, res) => {
    const raw = String(req.body?.bg_image || '').trim();
    const safeUrl = raw === '' ? '' : isSafeImagePath(raw);
    if (raw !== '' && !safeUrl) {
      return res.status(400).json({ error: 'Invalid background image URL.' });
    }
    await mustExec(
      getDb().from('site_settings').update({ bg_image: safeUrl, updated_at: new Date().toISOString() }).eq('id', 1)
    );
    await recordAudit(req.staff, 'UPDATE_THEME_BACKGROUND', 'site_settings', 1, safeUrl || 'default');
    res.json({ ok: true, bg_image: safeUrl });
  })
);

adminRouter.put(
  '/settings',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const s = req.body;
    const safeBgImage = s.bg_image !== undefined ? isSafeImagePath(s.bg_image) : undefined;
    const safeLogoUrl = s.logo_url !== undefined ? isSafeImagePath(s.logo_url) : undefined;
    const currentRow = await mustMaybe<{ return_days?: number; logo_url?: string; bg_image?: string; delivery_estimate?: string; bank_details?: string; gateway_mode?: string }>(
      db
        .from('site_settings')
        .select('return_days, logo_url, bg_image, delivery_estimate, bank_details, gateway_mode')
        .eq('id', 1)
        .maybeSingle()
    );
    const prevReturnDays = Math.max(1, Number(currentRow?.return_days || 7));
    const nextReturnDays = Math.max(1, Math.min(90, Math.round(Number(s.return_days ?? prevReturnDays))));

    const rawMsgs: string[] = Array.isArray(s.announcement_messages) ? s.announcement_messages : [];
    const syncedMsgs =
      nextReturnDays !== prevReturnDays
        ? rawMsgs.map((m) =>
            String(m).replace(new RegExp(`\\b${prevReturnDays}([\\s-]*)days?\\b`, 'gi'), `${nextReturnDays}$1day`)
          )
        : rawMsgs;

    const bankInput = s.bank_details && typeof s.bank_details === 'object' ? s.bank_details : undefined;
    const nextGatewayMode =
      s.gateway_mode && ['coming_soon', 'sandbox', 'live'].includes(String(s.gateway_mode))
        ? String(s.gateway_mode)
        : currentRow?.gateway_mode || 'coming_soon';

    const nowIso = new Date().toISOString();
    await mustExec(
      db
        .from('site_settings')
        .update({
          store_name: s.store_name,
          logo_text: s.logo_text,
          logo_url: safeLogoUrl !== undefined ? safeLogoUrl : currentRow?.logo_url ?? '',
          primary_color: s.primary_color,
          secondary_color: s.secondary_color,
          bg_color: s.bg_color,
          bg_image: safeBgImage !== undefined ? safeBgImage : currentRow?.bg_image ?? '',
          announcement_messages: JSON.stringify(syncedMsgs),
          contact_email: s.contact_email,
          contact_phone: s.contact_phone,
          whatsapp_number: s.whatsapp_number,
          address: s.address,
          tax_percent: Number(s.tax_percent || 0),
          free_shipping_threshold: Number(s.free_shipping_threshold || 5000),
          low_stock_threshold: Number(s.low_stock_threshold || 5),
          return_days: nextReturnDays,
          delivery_estimate:
            s.delivery_estimate !== undefined
              ? String(s.delivery_estimate || '3-5 working days')
              : currentRow?.delivery_estimate || '3-5 working days',
          popup_enabled: s.popup_enabled ? 1 : 0,
          popup_title: s.popup_title || '',
          popup_subtitle: s.popup_subtitle || '',
          popup_discount_code: s.popup_discount_code || '',
          ga4_id: s.ga4_id || '',
          meta_pixel_id: s.meta_pixel_id || '',
          payment_methods: JSON.stringify(s.payment_methods || {}),
          bank_details: bankInput
            ? JSON.stringify({
                bank_name: String(bankInput.bank_name || '').trim(),
                account_title: String(bankInput.account_title || '').trim(),
                account_no: String(bankInput.account_no || '').trim(),
                iban: String(bankInput.iban || '').trim(),
                instructions: String(bankInput.instructions || '').trim(),
              })
            : currentRow?.bank_details || '{}',
          gateway_mode: nextGatewayMode,
          updated_at: nowIso,
        })
        .eq('id', 1)
    );

    if (nextReturnDays !== prevReturnDays) {
      const policyRegex = new RegExp(`\\b${prevReturnDays}([\\s-]*)days?\\b`, 'gi');
      const policySlugs = ['faq', 'return-policy', 'shipping-policy', 'terms'];
      const pages = await must<Array<{ id: number; slug: string; content: string }>>(
        db.from('pages').select('id, slug, content').in('slug', policySlugs)
      );
      for (const page of pages) {
        const updated = page.content.replace(policyRegex, `${nextReturnDays}$1days`);
        await mustExec(db.from('pages').update({ content: updated, updated_at: nowIso }).eq('id', page.id));
      }
    }

    await recordAudit(req.staff, 'UPDATE_SETTINGS', 'site_settings', 1);
    res.json({ ok: true, return_days: nextReturnDays });
  })
);

adminRouter.post(
  '/shipping-zones',
  asyncHandler(async (req: AuthedRequest, res) => {
    const z = req.body;
    const ins = await must<{ id: number }>(
      getDb()
        .from('shipping_zones')
        .insert({
          name: z.name || z.city,
          city: z.city,
          province: z.province || 'Punjab',
          base_rate: Number(z.base_rate || 250),
          rate_per_kg: Number(z.rate_per_kg || 50),
          free_shipping_above: Number(z.free_shipping_above || 5000),
          estimated_days: z.estimated_days || '2-3 business days',
          is_active: 1,
        })
        .select('id')
        .single()
    );
    await recordAudit(req.staff, 'CREATE_SHIPPING_ZONE', 'shipping_zone', ins.id, z.city);
    res.json({ id: ins.id });
  })
);

adminRouter.put(
  '/shipping-zones/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const z = req.body;
    await mustExec(
      getDb()
        .from('shipping_zones')
        .update({
          base_rate: Number(z.base_rate),
          rate_per_kg: Number(z.rate_per_kg || 0),
          free_shipping_above: Number(z.free_shipping_above),
          estimated_days: z.estimated_days,
          is_active: z.is_active ? 1 : 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
    );
    await recordAudit(req.staff, 'UPDATE_SHIPPING_ZONE', 'shipping_zone', id);
    res.json({ ok: true });
  })
);

adminRouter.post(
  '/staff',
  requireStaff(['owner']),
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        email: z.string().email(),
        password: z.string().min(8),
        role: z.enum(['owner', 'manager', 'staff']),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide valid name, email, role, and 8+ char password.' });

    const cleanEmail = parsed.data.email.toLowerCase();
    const ins = await must<{ id: number }>(
      getDb()
        .from('staff_users')
        .insert({
          name: parsed.data.name,
          email: cleanEmail,
          password_hash: hashPassword(parsed.data.password),
          role: parsed.data.role,
          permissions: JSON.stringify([]),
          is_active: 1,
        })
        .select('id')
        .single()
    );
    await syncStaffToSupabaseAuth(cleanEmail, parsed.data.password, parsed.data.name);
    await recordAudit(req.staff, 'CREATE_STAFF', 'staff_user', ins.id, `${parsed.data.email} (${parsed.data.role})`);
    res.json({ id: ins.id });
  })
);

adminRouter.post(
  '/launch-cleanup',
  requireStaff(['owner']),
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const { data: deleted } = await db
      .from('orders')
      .delete()
      .in('order_number', ['#1001', '#1002'])
      .in('email', ['ayesha.khan@example.pk', 'bilal.siddiqui@example.pk'])
      .select('id');

    const count = deleted?.length || 0;
    await recordAudit(req.staff, 'LAUNCH_CLEANUP', 'orders', null, `Removed ${count} sample demo order(s)`);
    res.json({ ok: true, deletedOrders: count });
  })
);

// --- 6.14 Categories Management ---
adminRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [rows, prods] = await Promise.all([
      must<any[]>(db.from('categories').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })),
      must<Array<{ product_type: string }>>(db.from('products').select('product_type').is('deleted_at', null)),
    ]);

    const countMap = new Map<string, number>();
    for (const p of prods) {
      const k = String(p.product_type || '').toLowerCase();
      countMap.set(k, (countMap.get(k) || 0) + 1);
    }

    res.json({
      categories: rows.map((r) => ({
        ...r,
        product_count: countMap.get(String(r.name || '').toLowerCase()) || 0,
      })),
    });
  })
);

adminRouter.post(
  '/categories',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const parsed = z.object({ name: z.string().trim().min(1, 'Category name is required').max(60) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category name.' });
    const name = parsed.data.name;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `cat-${Date.now()}`;

    const { data: existing } = await db
      .from('categories')
      .select('id')
      .or(`name.ilike.${name.replace(/[,()]/g, '')},slug.eq.${slug}`)
      .limit(1)
      .maybeSingle();
    if (existing) return res.status(409).json({ error: 'Category already exists.' });

    const { data: maxRow } = await db
      .from('categories')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle();

    const inserted = await must<any>(
      db
        .from('categories')
        .insert({ name, slug, sort_order: Number(maxRow?.sort_order || 0) + 1, is_default: 0 })
        .select('*')
        .single()
    );
    await recordAudit(req.staff, 'CREATE_CATEGORY', 'category', inserted.id, name);
    res.json({ category: inserted });
  })
);

adminRouter.put(
  '/categories/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = await mustMaybe<any>(db.from('categories').select('*').eq('id', id).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Category not found.' });
    const parsed = z.object({ name: z.string().trim().min(1, 'Category name is required').max(60) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category name.' });
    const newName = parsed.data.name;
    const newSlug = newName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `cat-${id}`;

    const allCats = await must<Array<{ id: number; name: string; slug: string }>>(db.from('categories').select('id, name, slug'));
    const conflict = allCats.find(
      (c) => c.id !== id && (c.name.toLowerCase() === newName.toLowerCase() || c.slug === newSlug)
    );
    if (conflict) return res.status(409).json({ error: 'Another category already uses this name.' });

    const nowIso = new Date().toISOString();
    await mustExec(db.from('categories').update({ name: newName, slug: newSlug, updated_at: nowIso }).eq('id', id));
    if (existing.name !== newName) {
      await mustExec(
        db
          .from('products')
          .update({ product_type: newName, category: newName, updated_at: nowIso })
          .ilike('product_type', existing.name)
      );
    }

    await recordAudit(req.staff, 'RENAME_CATEGORY', 'category', id, `${existing.name} -> ${newName}`);
    const updated = await must<any>(db.from('categories').select('*').eq('id', id).single());
    res.json({ category: updated });
  })
);

adminRouter.delete(
  '/categories/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = await mustMaybe<any>(db.from('categories').select('*').eq('id', id).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Category not found.' });
    await mustExec(db.from('categories').delete().eq('id', id));
    await recordAudit(req.staff, 'DELETE_CATEGORY', 'category', id, existing.name);
    res.json({ ok: true });
  })
);

// --- 6.15 Collection Showcase Manager (max 15 active dresses, order + default center) ---
function serializeShowcaseRow(r: any, sideMap: Record<string, string>) {
  return {
    id: r.id,
    key: r.key,
    product_id: r.product_id || null,
    title: r.title,
    front_image: r.front_image,
    back_image: r.back_image || r.front_image,
    side_image: resolveShowcaseSideImage(r, sideMap),
    price: Number(r.price || 0),
    sale_price: r.sale_price !== null && r.sale_price !== undefined ? Number(r.sale_price) : null,
    fabric: r.fabric || '',
    sizes: safeJsonParse<string[]>(r.sizes, ['S', 'M', 'L']),
    description: r.description || '',
    is_active: r.is_active ? 1 : 0,
    is_center: r.is_center ? 1 : 0,
    sort_order: Number(r.sort_order || 0),
  };
}

async function fetchActiveShowcaseRows(): Promise<any[]> {
  const db = getDb();
  const [rows, deletedProds] = await Promise.all([
    must<any[]>(db.from('showcase_items').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })),
    must<Array<{ id: number }>>(db.from('products').select('id').not('deleted_at', 'is', null)),
  ]);
  const deletedSet = new Set(deletedProds.map((p) => p.id));
  return rows.filter(
    (s) => (!s.product_id || !deletedSet.has(s.product_id)) && !String(s.key || '').startsWith('kd-shoe-')
  );
}

adminRouter.get(
  '/showcase',
  asyncHandler(async (_req, res) => {
    const [rows, sideMap] = await Promise.all([fetchActiveShowcaseRows(), loadShowcaseSideMap()]);
    res.json({
      items: rows.map((r) => serializeShowcaseRow(r, sideMap)),
      maxActive: 15,
    });
  })
);

adminRouter.put(
  '/showcase',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items) return res.status(400).json({ error: 'Showcase items array is required.' });

    const activeCount = items.filter((it: any) => Boolean(it.is_active)).length;
    if (activeCount > 15) {
      return res
        .status(400)
        .json({ error: 'Maximum 15 active dresses are allowed in Collection Showcase.' });
    }

    const hasSideCol = await hasShowcaseSideColumn();
    let centerAssigned = false;
    const nowIso = new Date().toISOString();
    const sideUpdates: Record<string, string> = {};

    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const active = it.is_active ? 1 : 0;
      const isCenter = active && it.is_center && !centerAssigned ? 1 : 0;
      if (isCenter) centerAssigned = true;

      const sizesJson = JSON.stringify(Array.isArray(it.sizes) && it.sizes.length ? it.sizes : ['S', 'M', 'L']);
      const price = Math.max(0, Math.round(Number(it.price || 0)));
      const rawSale =
        it.sale_price !== null && it.sale_price !== undefined && it.sale_price !== ''
          ? Math.round(Number(it.sale_price))
          : null;
      const salePrice = rawSale !== null && rawSale > 0 && rawSale < price ? rawSale : null;
      const frontImg = String(it.front_image || it.side_image || '').trim();
      const sideImg = String(it.side_image || frontImg || '').trim();
      const backImg = String(it.back_image || frontImg || '').trim();

      if (it.id) {
        const keyForMap = String(it.key || `show-${it.id}`);
        sideUpdates[keyForMap] = sideImg;
        const patch: Record<string, any> = {
          title: String(it.title || 'Atelier Piece'),
          front_image: frontImg,
          back_image: backImg,
          price,
          sale_price: salePrice,
          fabric: String(it.fabric || ''),
          sizes: sizesJson,
          description: String(it.description || ''),
          is_active: active,
          is_center: isCenter,
          sort_order: idx,
          updated_at: nowIso,
        };
        if (hasSideCol) patch.side_image = sideImg;

        await mustExec(
          db
            .from('showcase_items')
            .update(patch)
            .eq('id', Number(it.id))
        );
        if (it.product_id) {
          await mustExec(
            db
              .from('products')
              .update({ show_in_showcase: active, updated_at: nowIso })
              .eq('id', Number(it.product_id))
          );
        }
      } else {
        const key = String(it.key || `show-${Date.now()}-${idx}`);
        sideUpdates[key] = sideImg;
        const insertPayload: Record<string, any> = {
          key,
          product_id: it.product_id ? Number(it.product_id) : null,
          title: String(it.title || 'Atelier Piece'),
          front_image: frontImg,
          back_image: backImg,
          price,
          sale_price: salePrice,
          fabric: String(it.fabric || ''),
          sizes: sizesJson,
          description: String(it.description || ''),
          is_active: active,
          is_center: isCenter,
          sort_order: idx,
        };
        if (hasSideCol) insertPayload.side_image = sideImg;
        await mustExec(db.from('showcase_items').insert(insertPayload));
      }
    }

    await saveShowcaseSideMap(sideUpdates);

    const refreshedRows = await fetchActiveShowcaseRows();
    if (!centerAssigned) {
      const firstActive = refreshedRows.find((r) => r.is_active === 1);
      if (firstActive) {
        await mustExec(db.from('showcase_items').update({ is_center: 1 }).eq('id', firstActive.id));
      }
    }

    const [updated, nextSideMap] = await Promise.all([fetchActiveShowcaseRows(), loadShowcaseSideMap()]);
    await recordAudit(req.staff, 'UPDATE_SHOWCASE', 'showcase', null, `${activeCount} active dresses`);
    res.json({
      ok: true,
      items: updated.map((r) => serializeShowcaseRow(r, nextSideMap)),
      maxActive: 15,
    });
  })
);

adminRouter.post(
  '/showcase/add-product',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const pid = Number(req.body?.product_id);
    if (!Number.isInteger(pid) || pid <= 0) return res.status(400).json({ error: 'Valid product_id required.' });
    try {
      await mustExec(
        db.from('products').update({ show_in_showcase: 1, updated_at: new Date().toISOString() }).eq('id', pid)
      );
      await syncProductToShowcase(pid, true);
      const [updated, sideMap] = await Promise.all([fetchActiveShowcaseRows(), loadShowcaseSideMap()]);
      await recordAudit(req.staff, 'ADD_PRODUCT_TO_SHOWCASE', 'showcase', pid);
      res.json({ ok: true, items: updated.map((r) => serializeShowcaseRow(r, sideMap)) });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to add product to showcase.' });
    }
  })
);

adminRouter.delete(
  '/showcase/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = await mustMaybe<any>(db.from('showcase_items').select('*').eq('id', id).maybeSingle());
    if (!existing) return res.status(404).json({ error: 'Showcase item not found.' });
    if (existing.product_id) {
      await mustExec(
        db
          .from('products')
          .update({ show_in_showcase: 0, updated_at: new Date().toISOString() })
          .eq('id', existing.product_id)
      );
    }
    await mustExec(db.from('showcase_items').delete().eq('id', id));
    await recordAudit(req.staff, 'DELETE_SHOWCASE_ITEM', 'showcase', id, existing.title);
    res.json({ ok: true });
  })
);

// --- 6.13 Admin-Only AI Website Editor Routes (Phase 3+) ---
adminRouter.use('/ai', aiRouter);
