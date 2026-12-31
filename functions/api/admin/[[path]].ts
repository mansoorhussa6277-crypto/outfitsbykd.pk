import {
  handleAiCancel,
  handleAiChat,
  handleAiConfirm,
  handleAiRollback,
  isAiConfigured,
} from '../../_lib/aiEditor';
import { hashPassword, recordAudit, requireStaff, signToken, verifyPassword, verifySecretEqual } from '../../_lib/auth';
import {
  extractProductColors,
  extractProductSizes,
  generateShowcaseKey,
  getAllSettings,
  hydrateProducts,
  INTERNAL_SECTION_TYPES,
  loadLinkedShowcaseProducts,
  loadShowcaseConfig,
  loadShowcaseSideMap,
  loadTypographyConfig,
  resolveShowcaseSideImage,
  safeShowcaseBatchInsert,
  safeShowcaseBatchUpsert,
  safeShowcaseInsert,
  safeShowcaseUpdate,
  saveFooterBrandMeta,
  saveShowcaseConfig,
  saveShowcaseSideMap,
  saveTypographyConfig,
  selectShowcaseItems,
} from '../../_lib/catalog';
import { DEFAULT_TYPOGRAPHY, normalizeTypography } from '../../../src/utils/typography';
import { buildClearCookie, buildSetCookie, corsHeaders, errorJson, json, readJsonBody, safeJsonParse, slugify, withErrorHandling } from '../../_lib/http';
import {
  deleteStorageObject,
  getSupabaseAdmin,
  getSupabaseAuthClient,
  isSupabaseConfigured,
  must,
  mustExec,
  mustMaybe,
  resolveSupabaseServiceRoleKey,
  resolveSupabaseUrl,
  STORAGE_BUCKET,
  uploadBytesToStorage,
} from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';
import {
  SEED_COLLECTIONS,
  SEED_HOMEPAGE_SECTIONS,
  SEED_MENUS,
  SEED_PRODUCTS,
  SEED_SETTINGS,
  SEED_SHIPPING_ZONES,
  SEED_SHOWCASE_DRESSES,
} from '../../_lib/seed';

const MAX_UPLOAD_BYTES = 500 * 1024;
const ALLOWED_MIME = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
]);

const ALLOWED_ORDER_STATUSES = new Set([
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
]);
const ALLOWED_FULFILLMENT_STATUSES = new Set(['unfulfilled', 'partial', 'fulfilled', 'returned']);
const ALLOWED_PAYMENT_STATUSES = new Set([
  'pending',
  'awaiting_verification',
  'proof_submitted',
  'paid',
  'cod',
  'failed',
  'rejected',
  'refunded',
]);
const ALLOWED_REVIEW_STATUSES = new Set(['pending', 'approved', 'rejected']);
const ALLOWED_RETURN_STATUSES = new Set(['requested', 'approved', 'rejected', 'refunded']);
const ALLOWED_DISCOUNT_TYPES = new Set(['percentage', 'fixed', 'bogo', 'free_shipping']);
const ALLOWED_STAFF_ROLES = new Set(['owner', 'manager', 'staff']);

const SITE_SETTINGS_SCALAR_KEYS = [
  'store_name',
  'logo_text',
  'logo_url',
  'primary_color',
  'secondary_color',
  'bg_color',
  'bg_image',
  'contact_email',
  'contact_phone',
  'whatsapp_number',
  'address',
  'currency',
  'tax_percent',
  'free_shipping_threshold',
  'low_stock_threshold',
  'return_days',
  'delivery_estimate',
  'popup_enabled',
  'popup_title',
  'popup_subtitle',
  'popup_discount_code',
  'ga4_id',
  'meta_pixel_id',
  'gateway_mode',
] as const;

const SITE_SETTINGS_JSON_KEYS = [
  'announcement_messages',
  'announcement_config',
  'social_links',
  'payment_methods',
  'bank_details',
] as const;

function normalizePath(param: string | string[] | undefined): string[] {
  if (!param) return [];
  return (Array.isArray(param) ? param : [param]).filter(Boolean);
}

function isSameOriginOrRequestedWith(request: Request): boolean {
  if (request.headers.get('x-requested-with')) return true;
  const origin = request.headers.get('origin');
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function safeRows<T = any>(
  promiseLike: PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  try {
    const { data, error } = await promiseLike;
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mime: string; ext: string } | null {
  const raw = String(dataUrl || '').trim();
  const match = raw.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_MIME.get(mime);
  if (!ext) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) return null;
  return { bytes, mime, ext };
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvResponse(filename: string, headers: string[], rows: unknown[][], request: Request): Response {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const respHeaders = new Headers({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
    ...corsHeaders(request),
  });
  return new Response(lines.join('\n'), { status: 200, headers: respHeaders });
}

function buildSiteSettingsPatch(body: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const key of SITE_SETTINGS_SCALAR_KEYS) {
    if (body[key] === undefined) continue;
    if (key === 'popup_enabled') {
      patch[key] = body[key] ? 1 : 0;
    } else if (
      key === 'tax_percent' ||
      key === 'free_shipping_threshold' ||
      key === 'low_stock_threshold' ||
      key === 'return_days'
    ) {
      const n = Number(body[key]);
      if (Number.isFinite(n) && n >= 0) patch[key] = n;
    } else {
      patch[key] = String(body[key] ?? '');
    }
  }
  for (const key of SITE_SETTINGS_JSON_KEYS) {
    if (body[key] === undefined) continue;
    patch[key] = typeof body[key] === 'string' ? body[key] : JSON.stringify(body[key]);
  }
  return patch;
}

async function upsertSiteSettings(db: ReturnType<typeof getSupabaseAdmin>, patch: Record<string, unknown>): Promise<void> {
  const { data: existing } = await db.from('site_settings').select('id').eq('id', 1).maybeSingle();
  if (existing?.id) {
    await mustExec(db.from('site_settings').update(patch).eq('id', 1));
  } else {
    const defaults: Record<string, unknown> = {
      id: 1,
      store_name: SEED_SETTINGS.store_name,
      logo_text: SEED_SETTINGS.logo_text,
      logo_url: SEED_SETTINGS.logo_url || '',
      primary_color: SEED_SETTINGS.primary_color,
      secondary_color: SEED_SETTINGS.secondary_color,
      bg_color: SEED_SETTINGS.bg_color,
      bg_image: SEED_SETTINGS.bg_image || '',
      announcement_messages: JSON.stringify(SEED_SETTINGS.announcement_messages || []),
      announcement_config: JSON.stringify(SEED_SETTINGS.announcement_config || {}),
      contact_email: SEED_SETTINGS.contact_email,
      contact_phone: SEED_SETTINGS.contact_phone,
      whatsapp_number: SEED_SETTINGS.whatsapp_number,
      address: SEED_SETTINGS.address,
      social_links: JSON.stringify(SEED_SETTINGS.social_links || {}),
      currency: SEED_SETTINGS.currency || 'PKR',
      tax_percent: SEED_SETTINGS.tax_percent || 0,
      free_shipping_threshold: SEED_SETTINGS.free_shipping_threshold || 5000,
      low_stock_threshold: SEED_SETTINGS.low_stock_threshold || 5,
      return_days: SEED_SETTINGS.return_days || 7,
      delivery_estimate: SEED_SETTINGS.delivery_estimate || '3-5 working days',
      popup_enabled: SEED_SETTINGS.popup_enabled ? 1 : 0,
      popup_title: SEED_SETTINGS.popup_title,
      popup_subtitle: SEED_SETTINGS.popup_subtitle,
      popup_discount_code: SEED_SETTINGS.popup_discount_code,
      ga4_id: SEED_SETTINGS.ga4_id || '',
      meta_pixel_id: SEED_SETTINGS.meta_pixel_id || '',
      payment_methods: JSON.stringify(SEED_SETTINGS.payment_methods || {}),
      bank_details: JSON.stringify(SEED_SETTINGS.bank_details || {}),
      gateway_mode: SEED_SETTINGS.gateway_mode || 'coming_soon',
      ...patch,
    };
    await mustExec(db.from('site_settings').insert(defaults));
  }
}

async function insertProductOptions(
  db: ReturnType<typeof getSupabaseAdmin>,
  productId: number,
  options: any[]
): Promise<void> {
  if (!Array.isArray(options) || options.length === 0) return;
  const optRows = options.map((op, idx) => ({
    product_id: productId,
    name: String(op?.name || 'Size').trim() || 'Size',
    position: idx,
  }));
  const createdOpts = await must<any[]>(
    db.from('product_options').insert(optRows).select('id, position')
  );
  const idByPos = new Map<number, number>();
  for (const row of createdOpts || []) {
    idByPos.set(Number(row.position), Number(row.id));
  }
  const valueRows: Array<{ option_id: number; value: string }> = [];
  for (let idx = 0; idx < options.length; idx++) {
    const oid = idByPos.get(idx);
    if (!oid) continue;
    const op = options[idx];
    const values = Array.isArray(op?.values)
      ? op.values.map((v: unknown) => String(v || '').trim()).filter(Boolean)
      : [];
    for (const value of values) {
      valueRows.push({ option_id: oid, value });
    }
  }
  if (valueRows.length > 0) {
    await mustExec(db.from('product_option_values').insert(valueRows));
  }
}

const DEMO_ORDER_NUMBERS = [
  '#1001',
  '#1002',
  '1001',
  '1002',
  '#KD-1001',
  '#KD-1002',
  'KD-1001',
  'KD-1002',
  '#kd-1001',
  '#kd-1002',
  'kd-1001',
  'kd-1002',
];

async function findDemoOrders(
  db: ReturnType<typeof getSupabaseAdmin>
): Promise<Array<{ id: number; order_number: string; email: string; total: number; order_status: string; created_at: string }>> {
  const { data: exactRows, error: exactErr } = await db
    .from('orders')
    .select('id, order_number, email, total, order_status, created_at')
    .in('order_number', DEMO_ORDER_NUMBERS)
    .order('id', { ascending: true });
  if (exactErr) {
    throw new Error(exactErr.message || 'Unable to inspect demo orders.');
  }

  const byId = new Map<number, { id: number; order_number: string; email: string; total: number; order_status: string; created_at: string }>();
  for (const row of exactRows || []) {
    byId.set(Number(row.id), row);
  }

  try {
    const { data: keyedRows } = await db
      .from('orders')
      .select('id, order_number, email, total, order_status, created_at')
      .or('idempotency_key.ilike.demo%,idempotency_key.ilike.seed%');
    for (const row of keyedRows || []) {
      byId.set(Number(row.id), row);
    }
  } catch {
    // Older schemas without idempotency_key fall back to exact order_number matching
  }

  return Array.from(byId.values()).sort((a, b) => Number(a.id) - Number(b.id));
}

export const onRequest = withErrorHandling(async (ctx: PagesContext<{ path?: string[] }>) => {
  const parts = normalizePath(ctx.params.path);
  const sub = parts.join('/');
  const method = ctx.request.method.toUpperCase();

  // --- Public Admin Auth Endpoints ---
  if (sub === 'auth/status' && method === 'GET') {
    const databaseUrlReady = Boolean(resolveSupabaseUrl(ctx.env));
    const databaseKeyReady = Boolean(resolveSupabaseServiceRoleKey(ctx.env));
    const supabaseConfigured = databaseUrlReady && databaseKeyReady;
    const envPasscodeSet = Boolean(ctx.env.ADMIN_PASSCODE && ctx.env.ADMIN_PASSCODE.trim());

    let authenticated = false;
    let staff: any = null;
    try {
      staff = await requireStaff(ctx.request, ctx.env);
      authenticated = true;
    } catch {
      staff = null;
      authenticated = false;
    }

    let needsClaim = false;
    if (supabaseConfigured && !authenticated) {
      try {
        const db = getSupabaseAdmin(ctx.env);
        const { count } = await db.from('staff_users').select('id', { count: 'exact', head: true });
        needsClaim = !count;
      } catch {
        needsClaim = false;
      }
    }

    return json(
      {
        authenticated,
        staff,
        needsClaim,
        envPasscodeSet,
        supabaseConfigured,
        databaseUrlReady,
        databaseKeyReady,
      },
      200,
      {},
      ctx.request
    );
  }

  if (sub === 'auth/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': buildClearCookie('zayr_admin_session') }, ctx.request);
  }

  if (sub === 'auth/claim' && method === 'POST') {
    if (!isSameOriginOrRequestedWith(ctx.request)) {
      return errorJson('Invalid request origin.', 403, ctx.request);
    }
    if (!isSupabaseConfigured(ctx.env)) {
      return errorJson(
        'Store database is not configured yet. Please add your database credentials in server environment secrets and redeploy.',
        503,
        ctx.request
      );
    }

    const db = getSupabaseAdmin(ctx.env);
    const { count } = await db.from('staff_users').select('id', { count: 'exact', head: true });
    if (count && count > 0) {
      return errorJson('Owner account has already been set up. Please sign in instead.', 403, ctx.request);
    }

    const body = await readJsonBody<{ name?: string; email?: string; password?: string }>(ctx.request);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!name || !email || !email.includes('@')) {
      return errorJson('Valid owner name and email are required.', 400, ctx.request);
    }
    if (password.length < 8) {
      return errorJson('Password must be at least 8 characters.', 400, ctx.request);
    }

    const passwordHash = await hashPassword(password);
    const created = await must<any>(
      db
        .from('staff_users')
        .insert({
          name,
          email,
          password_hash: passwordHash,
          role: 'owner',
          permissions: JSON.stringify(['*']),
          is_active: 1,
        })
        .select('id, name, email, role, permissions')
        .single()
    );

    const token = await signToken(ctx.env, {
      sub: created.id,
      email: created.email,
      kind: 'staff',
      role: 'owner',
    });
    await recordAudit(
      ctx.env,
      { id: created.id, email: created.email, name: created.name, role: 'owner', permissions: ['*'] },
      'admin_claim',
      'staff',
      created.id
    );
    return json(
      {
        ok: true,
        token,
        staff: {
          id: created.id,
          email: created.email,
          name: created.name,
          role: 'owner',
          permissions: ['*'],
        },
      },
      201,
      { 'Set-Cookie': buildSetCookie('zayr_admin_session', token) },
      ctx.request
    );
  }

  if (sub === 'auth/login' && method === 'POST') {
    const body = await readJsonBody<{ email?: string; password?: string; passcode?: string }>(ctx.request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || body.passcode || '');
    if (!password) return errorJson('Password is required.', 400, ctx.request);

    const configuredPasscode = (ctx.env.ADMIN_PASSCODE || '').trim();
    if (configuredPasscode && verifySecretEqual(password, configuredPasscode)) {
      const ownerEmail = email || 'owner@outfitsbykd.com';
      const token = await signToken(ctx.env, { sub: 0, email: ownerEmail, kind: 'staff', role: 'owner' });
      return json(
        {
          ok: true,
          token,
          staff: { id: 0, email: ownerEmail, name: 'Store Owner', role: 'owner', permissions: ['*'] },
        },
        200,
        { 'Set-Cookie': buildSetCookie('zayr_admin_session', token) },
        ctx.request
      );
    }

    if (!isSupabaseConfigured(ctx.env)) {
      const hasUrl = Boolean(resolveSupabaseUrl(ctx.env));
      const hasKey = Boolean(resolveSupabaseServiceRoleKey(ctx.env));
      const detail = !hasUrl && !hasKey
        ? 'Both the database URL and server secret key are missing.'
        : !hasUrl
          ? 'The database URL is missing from server secrets.'
          : 'The database server secret key is missing from server secrets.';
      return errorJson(
        `Store database is not configured yet. ${detail} Add them in your server environment secrets and redeploy.`,
        503,
        ctx.request
      );
    }
    if (!email) return errorJson('Email and password are required.', 400, ctx.request);

    const db = getSupabaseAdmin(ctx.env);
    const staff = await mustMaybe<any>(
      db.from('staff_users').select('*').ilike('email', email).eq('is_active', 1).maybeSingle()
    );
    if (!staff) return errorJson('Invalid admin credentials.', 401, ctx.request);

    let ok = await verifyPassword(password, String(staff.password_hash || ''));
    if (!ok) {
      try {
        const { data } = await getSupabaseAuthClient(ctx.env).auth.signInWithPassword({ email, password });
        if (data?.session) ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) return errorJson('Invalid admin credentials.', 401, ctx.request);

    const token = await signToken(ctx.env, {
      sub: staff.id,
      email: staff.email,
      kind: 'staff',
      role: staff.role || 'owner',
    });

    await recordAudit(ctx.env, { id: staff.id, email: staff.email, name: staff.name, role: staff.role, permissions: [] }, 'admin_login', 'staff', staff.id);
    return json(
      {
        ok: true,
        token,
        staff: {
          id: staff.id,
          email: staff.email,
          name: staff.name,
          role: staff.role,
          permissions: safeJsonParse<string[]>(staff.permissions, []),
        },
      },
      200,
      { 'Set-Cookie': buildSetCookie('zayr_admin_session', token) },
      ctx.request
    );
  }

  // --- STRICT AUTH GUARD FOR ALL REMAINING ADMIN ROUTES ---
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !ctx.request.headers.get('authorization')?.startsWith('Bearer ')) {
    if (!isSameOriginOrRequestedWith(ctx.request)) {
      return errorJson('Invalid request origin.', 403, ctx.request);
    }
  }
  const staff = await requireStaff(ctx.request, ctx.env);

  if (sub === 'auth/me' && method === 'GET') {
    return json({ staff }, 200, {}, ctx.request);
  }

  if (!isSupabaseConfigured(ctx.env)) {
    return errorJson(
      'Store database is not configured yet. Please add your database credentials in server environment secrets and redeploy.',
      503,
      ctx.request
    );
  }
  const db = getSupabaseAdmin(ctx.env);

  // --- Update Own Admin Profile ---
  if (sub === 'auth/profile' && (method === 'PUT' || method === 'POST')) {
    const body = await readJsonBody<{ name?: string; email?: string; new_password?: string }>(ctx.request);
    const name = String(body.name || staff.name || '').trim();
    const email = String(body.email || staff.email || '').trim().toLowerCase();
    const newPassword = String(body.new_password || '');
    if (!name || !email || !email.includes('@')) {
      return errorJson('Valid name and email are required.', 400, ctx.request);
    }
    if (newPassword && newPassword.length < 8) {
      return errorJson('New password must be at least 8 characters.', 400, ctx.request);
    }
    if (staff.id === 0) {
      const token = await signToken(ctx.env, { sub: 0, email, kind: 'staff', role: 'owner' });
      return json(
        {
          ok: true,
          token,
          staff: { ...staff, name, email },
        },
        200,
        { 'Set-Cookie': buildSetCookie('zayr_admin_session', token) },
        ctx.request
      );
    }
    const patch: Record<string, unknown> = { name, email, updated_at: new Date().toISOString() };
    if (newPassword) patch.password_hash = await hashPassword(newPassword);
    await mustExec(db.from('staff_users').update(patch).eq('id', staff.id));
    const token = await signToken(ctx.env, { sub: staff.id, email, kind: 'staff', role: staff.role });
    await recordAudit(ctx.env, staff, 'update_profile', 'staff', staff.id);
    return json(
      { ok: true, token, staff: { ...staff, name, email } },
      200,
      { 'Set-Cookie': buildSetCookie('zayr_admin_session', token) },
      ctx.request
    );
  }

  // --- Staff Management (owner only) ---
  if (sub === 'staff' && method === 'POST') {
    if (staff.role !== 'owner') {
      return errorJson('Only store owners can add manager or staff accounts.', 403, ctx.request);
    }
    const body = await readJsonBody<{ name?: string; email?: string; password?: string; role?: string }>(ctx.request);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const requestedRole = String(body.role || 'staff').trim().toLowerCase();
    const role = ALLOWED_STAFF_ROLES.has(requestedRole) ? requestedRole : 'staff';
    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return errorJson('Please enter a valid name and email address.', 400, ctx.request);
    }
    if (password.length < 8) {
      return errorJson('Password must be at least 8 characters.', 400, ctx.request);
    }

    const existing = await mustMaybe<{ id: number; email: string; is_active: number }>(
      db.from('staff_users').select('id, email, is_active').ilike('email', email).maybeSingle()
    );
    if (existing) {
      return errorJson(
        existing.is_active
          ? 'A staff or manager account with this email already exists.'
          : 'A deactivated account with this email already exists. Reactivate or delete it first.',
        409,
        ctx.request
      );
    }

    const passwordHash = await hashPassword(password);
    const { data: created, error: insertError } = await db
      .from('staff_users')
      .insert({
        name,
        email,
        password_hash: passwordHash,
        role,
        permissions: JSON.stringify(role === 'owner' ? ['*'] : []),
        is_active: 1,
        updated_at: new Date().toISOString(),
      })
      .select('id, name, email, role, is_active, created_at')
      .single();

    if (insertError) {
      if (insertError.code === '23505' || /duplicate|unique/i.test(insertError.message || '')) {
        return errorJson('A staff or manager account with this email already exists.', 409, ctx.request);
      }
      return errorJson(insertError.message || 'Failed to create staff account.', 500, ctx.request);
    }

    await recordAudit(ctx.env, staff, 'create_staff', 'staff', created.id, `${email} (${role})`);
    return json({ ok: true, staff: created }, 201, {}, ctx.request);
  }

  if (parts[0] === 'staff' && parts[1] && (method === 'PATCH' || method === 'PUT')) {
    if (staff.role !== 'owner') {
      return errorJson('Only store owners can update manager or staff accounts.', 403, ctx.request);
    }
    const targetId = Number(parts[1]);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return errorJson('Invalid staff account id.', 400, ctx.request);
    }
    const existing = await mustMaybe<{ id: number; name: string; email: string; role: string; is_active: number }>(
      db.from('staff_users').select('id, name, email, role, is_active').eq('id', targetId).maybeSingle()
    );
    if (!existing) {
      return errorJson('Staff account not found.', 404, ctx.request);
    }

    const body = await readJsonBody<{ name?: string; role?: string; is_active?: number | boolean; password?: string }>(
      ctx.request
    );
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (body.name !== undefined) {
      const nextName = String(body.name || '').trim();
      if (!nextName) return errorJson('Name cannot be empty.', 400, ctx.request);
      patch.name = nextName;
    }

    const nextRole =
      body.role !== undefined ? String(body.role || '').trim().toLowerCase() : existing.role;
    if (body.role !== undefined) {
      if (!ALLOWED_STAFF_ROLES.has(nextRole)) {
        return errorJson('Invalid role selected. Choose owner, manager, or staff.', 400, ctx.request);
      }
      if (targetId === staff.id && nextRole !== 'owner') {
        return errorJson('You cannot remove your own owner role.', 400, ctx.request);
      }
      patch.role = nextRole;
      patch.permissions = JSON.stringify(nextRole === 'owner' ? ['*'] : []);
    }

    const nextActive =
      body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
    if (body.is_active !== undefined) {
      if (targetId === staff.id && !nextActive) {
        return errorJson('You cannot deactivate your own account.', 400, ctx.request);
      }
      patch.is_active = nextActive;
    }

    if (existing.role === 'owner' && (nextRole !== 'owner' || !nextActive) && staff.id !== 0) {
      const { count: ownerCount } = await db
        .from('staff_users')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'owner')
        .eq('is_active', 1);
      if ((ownerCount || 0) <= 1) {
        return errorJson('At least one active owner account is required.', 400, ctx.request);
      }
    }

    if (body.password !== undefined && String(body.password) !== '') {
      const nextPassword = String(body.password);
      if (nextPassword.length < 8) {
        return errorJson('Password must be at least 8 characters.', 400, ctx.request);
      }
      patch.password_hash = await hashPassword(nextPassword);
    }

    const updated = await must<any>(
      db
        .from('staff_users')
        .update(patch)
        .eq('id', targetId)
        .select('id, name, email, role, is_active, created_at')
        .single()
    );
    await recordAudit(ctx.env, staff, 'update_staff', 'staff', targetId, `${existing.email} -> ${nextRole} active=${nextActive}`);
    return json({ ok: true, staff: updated }, 200, {}, ctx.request);
  }

  if (parts[0] === 'staff' && parts[1] && method === 'DELETE') {
    if (staff.role !== 'owner') {
      return errorJson('Only store owners can delete manager or staff accounts.', 403, ctx.request);
    }
    const targetId = Number(parts[1]);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return errorJson('Invalid staff account id.', 400, ctx.request);
    }
    if (targetId === staff.id) {
      return errorJson('You cannot delete your own currently signed-in account.', 400, ctx.request);
    }
    const existing = await mustMaybe<{ id: number; name: string; email: string; role: string; is_active: number }>(
      db.from('staff_users').select('id, name, email, role, is_active').eq('id', targetId).maybeSingle()
    );
    if (!existing) {
      return errorJson('Staff account not found.', 404, ctx.request);
    }
    if (existing.role === 'owner' && existing.is_active && staff.id !== 0) {
      const { count: ownerCount } = await db
        .from('staff_users')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'owner')
        .eq('is_active', 1);
      if ((ownerCount || 0) <= 1) {
        return errorJson('At least one active owner account is required.', 400, ctx.request);
      }
    }

    // Defensive cleanup if staff_invitations exists without cascade
    try {
      await db.from('staff_invitations').delete().eq('staff_id', targetId);
    } catch {
      // Optional table on older deployments
    }

    const { data: deletedRows, error: delError } = await db
      .from('staff_users')
      .delete()
      .eq('id', targetId)
      .select('id');
    if (delError) {
      return errorJson(delError.message || 'Failed to delete staff account.', 500, ctx.request);
    }
    if (!deletedRows || deletedRows.length === 0) {
      return errorJson('Unable to remove that staff account. Please refresh and try again.', 404, ctx.request);
    }

    await recordAudit(ctx.env, staff, 'delete_staff', 'staff', targetId, `${existing.email} (${existing.role})`);
    return json({ ok: true, deletedId: targetId }, 200, {}, ctx.request);
  }

  // --- Safe Idempotent Seed Endpoint ---
  if (sub === 'seed' && method === 'POST') {
    const inserted: Record<string, number> = {
      collections: 0,
      products: 0,
      showcase_items: 0,
      homepage_sections: 0,
      shipping_zones: 0,
    };

    const [{ count: colCount }, { count: prodCount }, { count: showCount }, { count: secCount }, { count: zoneCount }] =
      await Promise.all([
        db.from('collections').select('id', { count: 'exact', head: true }),
        db.from('products').select('id', { count: 'exact', head: true }),
        db.from('showcase_items').select('id', { count: 'exact', head: true }),
        db.from('homepage_sections').select('id', { count: 'exact', head: true }),
        db.from('shipping_zones').select('id', { count: 'exact', head: true }),
      ]);

    if (!colCount) {
      const colRows = SEED_COLLECTIONS.map((c) => ({
        title: c.title,
        slug: c.slug,
        description: c.description,
        image: c.image,
        type: c.type,
        rules: JSON.stringify(c.rules || []),
        sort_order: c.sort_order,
      }));
      const { data } = await db.from('collections').insert(colRows).select('id');
      inserted.collections = data?.length || 0;
    }

    if (!prodCount && SEED_PRODUCTS.length > 0) {
      const productRows = SEED_PRODUCTS.map((p) => {
        const primaryPrice = p.variants[0]?.compare_at_price || p.variants[0]?.price || 0;
        const salePrice = p.variants[0]?.compare_at_price ? p.variants[0]?.price : null;
        return {
          title: p.title,
          name: p.title,
          slug: p.slug,
          description: p.description,
          vendor: p.vendor,
          product_type: p.product_type,
          category: p.product_type,
          tags: JSON.stringify(p.tags || []),
          status: p.status,
          is_featured: p.is_featured,
          is_new: p.is_new,
          fabric: p.fabric || '',
          colors: JSON.stringify(p.colors || []),
          price: primaryPrice,
          sale_price: salePrice,
          sizes: p.options[0]?.values || [],
          stock: p.variants.reduce((acc, v) => acc + v.stock_quantity, 0),
          front_image: p.images[0]?.url || '',
          back_image: p.back_image || '',
          show_in_showcase: p.show_in_showcase || 0,
          sort_order: p.id,
        };
      });
      const { data: createdProducts } = await db.from('products').insert(productRows).select('id, slug');
      const prodIdBySlug = new Map<string, number>();
      for (const cp of createdProducts || []) {
        prodIdBySlug.set(String((cp as any).slug), Number((cp as any).id));
      }
      inserted.products = prodIdBySlug.size;

      const imgRows: any[] = [];
      const optRows: Array<{ product_id: number; name: string; position: number }> = [];
      const optMeta: Array<{ product_id: number; position: number; values: string[] }> = [];
      const varRows: any[] = [];

      for (const p of SEED_PRODUCTS) {
        const pid = prodIdBySlug.get(p.slug);
        if (!pid) continue;
        p.images.forEach((img, idx) => {
          imgRows.push({
            product_id: pid,
            url: img.url,
            alt_text: img.alt_text || p.title,
            position: idx,
          });
        });
        (p.options || []).forEach((op: any, idx: number) => {
          optRows.push({
            product_id: pid,
            name: String(op?.name || 'Size').trim() || 'Size',
            position: idx,
          });
          optMeta.push({
            product_id: pid,
            position: idx,
            values: Array.isArray(op?.values)
              ? op.values.map((v: unknown) => String(v || '').trim()).filter(Boolean)
              : [],
          });
        });
        p.variants.forEach((v) => {
          varRows.push({
            product_id: pid,
            sku: v.sku,
            price: v.price,
            compare_at_price: v.compare_at_price ?? null,
            stock_quantity: v.stock_quantity,
            weight: v.weight,
            option1: v.option1 ?? null,
            allow_backorder: v.allow_backorder,
            track_inventory: v.track_inventory,
          });
        });
      }

      const [optRes] = await Promise.all([
        optRows.length > 0 ? db.from('product_options').insert(optRows).select('id, product_id, position') : Promise.resolve({ data: [] as any[] }),
        imgRows.length > 0 ? db.from('product_images').insert(imgRows) : Promise.resolve(),
        varRows.length > 0 ? db.from('product_variants').insert(varRows) : Promise.resolve(),
      ]);

      const optIdByKey = new Map<string, number>();
      for (const o of (optRes as any)?.data || []) {
        optIdByKey.set(`${Number(o.product_id)}:${Number(o.position)}`, Number(o.id));
      }
      const optValRows: Array<{ option_id: number; value: string }> = [];
      for (const meta of optMeta) {
        const oid = optIdByKey.get(`${meta.product_id}:${meta.position}`);
        if (!oid) continue;
        for (const value of meta.values) optValRows.push({ option_id: oid, value });
      }
      if (optValRows.length > 0) {
        await db.from('product_option_values').insert(optValRows);
      }
    }

    if (!showCount && SEED_SHOWCASE_DRESSES.length > 0) {
      const seedSides: Record<string, string> = {};
      const showcaseRows = SEED_SHOWCASE_DRESSES.map((d, idx) => {
        const sideUrl = d.sideImage || d.backImage || d.frontImage || '';
        if (d.id && sideUrl) seedSides[d.id] = sideUrl;
        return {
          key: d.id,
          title: d.name,
          front_image: d.frontImage,
          side_image: sideUrl,
          back_image: sideUrl,
          price: d.price,
          sale_price: d.salePrice ?? null,
          fabric: d.fabric,
          sizes: JSON.stringify(d.sizes || ['S', 'M', 'L']),
          description: d.description,
          is_active: 1,
          is_center: d.isDefaultCenter ? 1 : 0,
          sort_order: idx + 1,
        };
      });
      const ins = await safeShowcaseBatchInsert(db, showcaseRows);
      inserted.showcase_items = ins.error ? 0 : ins.data.length;
      if (Object.keys(seedSides).length > 0) await saveShowcaseSideMap(ctx.env, seedSides);
    }

    if (!secCount) {
      const secRows = SEED_HOMEPAGE_SECTIONS.map((s) => ({
        type: s.type,
        title: s.title,
        subtitle: s.subtitle,
        content: JSON.stringify(s.content || {}),
        position: s.position,
        is_visible: s.is_visible,
      }));
      const { data } = await db.from('homepage_sections').insert(secRows).select('id');
      inserted.homepage_sections = data?.length || 0;
    }

    if (!zoneCount) {
      const zoneRows = SEED_SHIPPING_ZONES.map((z) => ({
        name: z.name,
        city: z.city,
        province: z.province,
        base_rate: z.base_rate,
        rate_per_kg: z.rate_per_kg,
        free_shipping_above: z.free_shipping_above,
        estimated_days: z.estimated_days,
        is_active: z.is_active,
      }));
      const { data } = await db.from('shipping_zones').insert(zoneRows).select('id');
      inserted.shipping_zones = data?.length || 0;
    }

    await recordAudit(ctx.env, staff, 'seed_empty_tables', 'catalog', 'seed', JSON.stringify(inserted));
    return json({ ok: true, inserted }, 200, {}, ctx.request);
  }

  // --- Launch Cleanup (owner only) ---
  if (sub === 'launch-cleanup' && method === 'POST') {
    if (staff.role !== 'owner') {
      return errorJson('Only store owners can run launch cleanup.', 403, ctx.request);
    }
    const demoOrders = await findDemoOrders(db);
    const ids = demoOrders.map((o) => Number(o.id)).filter((n) => Number.isFinite(n) && n > 0);
    let deletedOrderNumbers: string[] = [];

    if (ids.length > 0) {
      // Defensively clean up child rows in case older schemas omit ON DELETE CASCADE or optional tables
      await db.from('order_items').delete().in('order_id', ids);
      await db.from('order_events').delete().in('order_id', ids);
      await db.from('returns').delete().in('order_id', ids);

      const { data: deletedRows, error: deleteErr } = await db
        .from('orders')
        .delete()
        .in('id', ids)
        .select('id, order_number');
      if (deleteErr) {
        return errorJson(deleteErr.message || 'Failed to delete sample demo orders.', 500, ctx.request);
      }
      deletedOrderNumbers = (deletedRows || []).map((r: any) => String(r.order_number || r.id));
    }

    const remainingDemoOrders = await findDemoOrders(db);
    if (ids.length > 0 && remainingDemoOrders.length > 0) {
      return errorJson(
        `Some demo orders could not be removed (${remainingDemoOrders.map((o) => o.order_number).join(', ')}).`,
        500,
        ctx.request
      );
    }

    await recordAudit(
      ctx.env,
      staff,
      'launch_cleanup',
      'orders',
      'demo',
      `deleted=${deletedOrderNumbers.length} numbers=${deletedOrderNumbers.join(',')}`
    );
    return json(
      {
        ok: true,
        deletedOrders: deletedOrderNumbers.length,
        deletedOrderNumbers,
        remainingDemoOrders: remainingDemoOrders.length,
        demoOrders: remainingDemoOrders,
      },
      200,
      {},
      ctx.request
    );
  }

  // --- Image / Media Upload (supports BOTH JSON dataUrl AND multipart/form-data) ---
  if (sub === 'upload' && method === 'POST') {
    const contentTypeHeader = (ctx.request.headers.get('content-type') || '').toLowerCase();

    if (contentTypeHeader.includes('multipart/form-data')) {
      const formData = await ctx.request.formData();
      const file = formData.get('file') || formData.get('image');
      const folderRaw = String(formData.get('folder') || formData.get('category') || 'uploads').trim().toLowerCase();
      const folder = folderRaw.replace(/[^a-z0-9/_-]/g, '') || 'uploads';

      if (!(file instanceof File)) return errorJson('No file provided in form data.', 400, ctx.request);
      if (file.size > MAX_UPLOAD_BYTES) return errorJson('Image exceeds 500KB limit. Please compress or upload a smaller file.', 400, ctx.request);

      const ext = ALLOWED_MIME.get(file.type.toLowerCase());
      if (!ext) return errorJson('Only JPG, PNG, WebP, or AVIF images are allowed.', 400, ctx.request);

      const safeBase = slugify((file.name || 'image').replace(/\.[^.]+$/, '')).slice(0, 48);
      const objectPath = `${folder}/${safeBase}-${Date.now()}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const publicUrl = await uploadBytesToStorage(ctx.env, STORAGE_BUCKET, objectPath, bytes, file.type, true);

      await recordAudit(ctx.env, staff, 'upload_media', 'storage', objectPath);
      return json({ ok: true, url: publicUrl, path: objectPath, hasTransparency: ext === 'png' || ext === 'webp' }, 200, {}, ctx.request);
    }

    const body = await readJsonBody<{ dataUrl?: string; category?: string; folder?: string; filename?: string }>(ctx.request);
    if (!body.dataUrl) {
      return errorJson('No image data provided.', 400, ctx.request);
    }
    const decoded = decodeDataUrl(body.dataUrl);
    if (!decoded) {
      return errorJson('Invalid image data or file exceeds 500KB limit (allowed: JPG, PNG, WebP, AVIF).', 400, ctx.request);
    }
    const folderRaw = String(body.folder || body.category || 'uploads').trim().toLowerCase();
    const folder = folderRaw.replace(/[^a-z0-9/_-]/g, '') || 'uploads';
    const base = slugify(String(body.filename || folder)).slice(0, 40);
    const objectPath = `${folder}/${base}-${Date.now()}-${Math.floor(Math.random() * 9999)}.${decoded.ext}`;
    const publicUrl = await uploadBytesToStorage(ctx.env, STORAGE_BUCKET, objectPath, decoded.bytes, decoded.mime, true);

    await recordAudit(ctx.env, staff, 'upload_media', 'storage', objectPath);
    return json({ ok: true, url: publicUrl, path: objectPath, hasTransparency: decoded.ext === 'png' || decoded.ext === 'webp' }, 200, {}, ctx.request);
  }

  // --- Hero Banner Upload / Delete ---
  if (parts[0] === 'hero-banner' && (parts[1] === 'desktop' || parts[1] === 'mobile')) {
    const slot = parts[1] as 'desktop' | 'mobile';
    const fieldKey = slot === 'desktop' ? 'heroBannerDesktop' : 'heroBannerMobile';

    if (method === 'POST') {
      const body = await readJsonBody<{ dataUrl?: string; slideId?: string; slideIndex?: number }>(ctx.request);
      if (!body.dataUrl) return errorJson('No banner image data provided.', 400, ctx.request);
      const decoded = decodeDataUrl(body.dataUrl);
      if (!decoded) return errorJson('Invalid banner image or exceeds 500KB limit.', 400, ctx.request);

      const slideIdx = Math.max(0, Number(body.slideIndex || 0));
      const objectPath = `hero/${slot}-${slideIdx}-${Date.now()}.${decoded.ext}`;
      const publicUrl = await uploadBytesToStorage(ctx.env, STORAGE_BUCKET, objectPath, decoded.bytes, decoded.mime, true);

      const sections = await safeRows<any>(db.from('homepage_sections').select('*').order('position', { ascending: true }));
      const heroSec = sections.find((s) => s.type === 'hero');
      if (heroSec) {
        const content = safeJsonParse<Record<string, any>>(heroSec.content, {});
        const slides = Array.isArray(content.slides) ? [...content.slides] : [];
        if (slides.length === 0) {
          slides.push({ id: body.slideId || `slide-${slideIdx + 1}`, visible: true, [fieldKey]: publicUrl });
        } else {
          const target = slides.findIndex((s: any, i: number) => (body.slideId ? s.id === body.slideId : i === slideIdx));
          const idx = target >= 0 ? target : Math.min(slideIdx, slides.length - 1);
          slides[idx] = { ...slides[idx], [fieldKey]: publicUrl };
        }
        content.slides = slides;
        if (slideIdx === 0) content[fieldKey] = publicUrl;
        await mustExec(
          db.from('homepage_sections').update({ content: JSON.stringify(content), updated_at: new Date().toISOString() }).eq('id', heroSec.id)
        );
      }

      await recordAudit(ctx.env, staff, 'upload_hero_banner', 'hero', `${slot}:${slideIdx}`);
      return json({ ok: true, url: publicUrl, slot }, 200, {}, ctx.request);
    }

    if (method === 'DELETE') {
      const url = new URL(ctx.request.url);
      const slideId = url.searchParams.get('slideId') || '';
      const slideIdx = Math.max(0, Number(url.searchParams.get('slideIndex') || 0));

      const sections = await safeRows<any>(db.from('homepage_sections').select('*').order('position', { ascending: true }));
      const heroSec = sections.find((s) => s.type === 'hero');
      if (heroSec) {
        const content = safeJsonParse<Record<string, any>>(heroSec.content, {});
        const slides = Array.isArray(content.slides) ? [...content.slides] : [];
        let oldUrl = '';
        if (slides.length > 0) {
          const target = slides.findIndex((s: any, i: number) => (slideId ? s.id === slideId : i === slideIdx));
          const idx = target >= 0 ? target : Math.min(slideIdx, slides.length - 1);
          oldUrl = String(slides[idx]?.[fieldKey] || '');
          slides[idx] = { ...slides[idx], [fieldKey]: '' };
          content.slides = slides;
        }
        if (slideIdx === 0) {
          if (!oldUrl) oldUrl = String(content[fieldKey] || '');
          content[fieldKey] = '';
        }
        await mustExec(
          db.from('homepage_sections').update({ content: JSON.stringify(content), updated_at: new Date().toISOString() }).eq('id', heroSec.id)
        );
        if (oldUrl) await deleteStorageObject(ctx.env, oldUrl, STORAGE_BUCKET);
      }

      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Dashboard ---
  if (sub === 'dashboard' && method === 'GET') {
    const url = new URL(ctx.request.url);
    const range = (url.searchParams.get('range') || 'today').toLowerCase();
    const [rawOrders, products, variants, customers, navyThemeRes] = await Promise.all([
      safeRows<any>(db.from('orders').select('*').order('id', { ascending: false }).limit(200)),
      safeRows<any>(db.from('products').select('id, title, status, deleted_at, price, front_image').is('deleted_at', null)),
      safeRows<any>(db.from('product_variants').select('id, product_id, stock_quantity').limit(1000)),
      safeRows<any>(db.from('customers').select('id, email, name').limit(500)),
      db.from('site_settings').select('navy_theme_enabled').eq('id', 1).maybeSingle(),
    ]);
    const navyThemeEnabled = !navyThemeRes.error && Boolean((navyThemeRes.data as any)?.navy_theme_enabled);

    const orderIds = rawOrders.map((o) => Number(o.id)).filter((id) => Number.isFinite(id) && id > 0);
    const itemsByOrder = new Map<number, any[]>();
    const soldByProduct = new Map<number, number>();
    if (orderIds.length > 0) {
      const itemRows = await safeRows<any>(db.from('order_items').select('*').in('order_id', orderIds.slice(0, 150)));
      for (const it of itemRows) {
        const oid = Number(it.order_id);
        if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
        itemsByOrder.get(oid)!.push(it);
        const pid = Number(it.product_id);
        if (pid > 0) soldByProduct.set(pid, (soldByProduct.get(pid) || 0) + Number(it.quantity || 1));
      }
    }

    const hydratedOrders = rawOrders.map((o) => ({
      ...o,
      shipping_address: safeJsonParse<Record<string, any>>(o.shipping_address, {}),
      items: itemsByOrder.get(Number(o.id)) || [],
    }));

    const nowMs = Date.now();
    const todayKey = new Date().toISOString().slice(0, 10);
    const rangeStartMs =
      range === 'today'
        ? Date.parse(`${todayKey}T00:00:00.000Z`)
        : range === '7d'
          ? nowMs - 7 * 86_400_000
          : range === '30d'
            ? nowMs - 30 * 86_400_000
            : 0;

    const scopedOrders = rangeStartMs
      ? hydratedOrders.filter((o) => {
          const ts = Date.parse(String(o.created_at || ''));
          return !Number.isFinite(ts) || ts >= rangeStartMs;
        })
      : hydratedOrders;

    const revenue = scopedOrders.reduce((s, o) => s + Number(o.total || 0), 0);
    const aov = scopedOrders.length > 0 ? Math.round(revenue / scopedOrders.length) : 0;
    const pendingOrders = hydratedOrders.filter((o) => o.fulfillment_status === 'unfulfilled').length;
    const newOrdersToday = hydratedOrders.filter((o) => String(o.created_at || '').slice(0, 10) === todayKey).length;
    const outOfStockCount = variants.filter((v) => Number(v.stock_quantity || 0) <= 0).length;
    const lowStockCount = variants.filter((v) => {
      const q = Number(v.stock_quantity || 0);
      return q > 0 && q <= 5;
    }).length;

    const dayMap = new Map<string, { day: string; revenue: number; orders: number }>();
    const cityMap = new Map<string, { city: string; revenue: number; orders: number }>();
    for (const o of scopedOrders) {
      const day = String(o.created_at || todayKey).slice(0, 10);
      const rev = Number(o.total || 0);
      const dayEntry = dayMap.get(day) || { day, revenue: 0, orders: 0 };
      dayEntry.revenue += rev;
      dayEntry.orders += 1;
      dayMap.set(day, dayEntry);

      const city = String(o.shipping_address?.city || 'Unknown').trim() || 'Unknown';
      const cityEntry = cityMap.get(city) || { city, revenue: 0, orders: 0 };
      cityEntry.revenue += rev;
      cityEntry.orders += 1;
      cityMap.set(city, cityEntry);
    }

    const salesByDay = Array.from(dayMap.values()).sort((a, b) => a.day.localeCompare(b.day));
    const citySales = Array.from(cityMap.values()).sort((a, b) => b.revenue - a.revenue);
    const topProducts = products
      .map((p) => ({ ...p, sales_count: soldByProduct.get(Number(p.id)) || 0 }))
      .sort((a, b) => b.sales_count - a.sales_count || b.id - a.id)
      .slice(0, 5);

    const metrics = {
      totalProducts: products.length,
      totalOrders: scopedOrders.length,
      ordersCount: scopedOrders.length,
      newOrdersToday,
      revenue,
      aov,
      outOfStockCount,
      lowStockCount,
      pendingOrders,
      customersCount: customers.length,
    };

    return json(
      {
        metrics,
        stats: {
          revenue,
          ordersCount: scopedOrders.length,
          productsCount: products.length,
          customersCount: customers.length,
          pendingOrders,
        },
        latestOrders: hydratedOrders.slice(0, 5),
        recentOrders: hydratedOrders.slice(0, 10),
        salesByDay,
        citySales,
        topProducts,
        navy_theme_enabled: navyThemeEnabled,
      },
      200,
      {},
      ctx.request
    );
  }

  // --- Products CRUD, Trash, Duplicate & CSV Export ---
  if (sub === 'products/trash' && method === 'GET') {
    const rows = await safeRows<any>(db.from('products').select('*').not('deleted_at', 'is', null).order('id', { ascending: false }));
    const products = await hydrateProducts(ctx.env, rows);
    return json({ products }, 200, {}, ctx.request);
  }

  if (sub === 'products/export/csv' && method === 'GET') {
    const rows = await safeRows<any>(db.from('products').select('*').is('deleted_at', null).order('id', { ascending: false }));
    const products = await hydrateProducts(ctx.env, rows);
    const headers = ['ID', 'Title', 'Slug', 'Category', 'Status', 'Price', 'Sale Price', 'Stock', 'SKUs', 'Fabric'];
    const csvRows = products.map((p) => [
      p.id,
      p.title,
      p.slug,
      p.product_type,
      p.status,
      p.variants?.[0]?.compare_at_price || p.variants?.[0]?.price || p.price || 0,
      p.variants?.[0]?.compare_at_price ? p.variants?.[0]?.price : p.sale_price ?? '',
      (p.variants || []).reduce((s: number, v: any) => s + Number(v.stock_quantity || 0), 0),
      (p.variants || []).map((v: any) => v.sku).join(' | '),
      p.fabric || '',
    ]);
    return csvResponse(`outfitsbykd-products-${new Date().toISOString().slice(0, 10)}.csv`, headers, csvRows, ctx.request);
  }

  async function ensureUniqueProductSlug(rawBase: string, excludeId?: number): Promise<string> {
    const cleanBase = slugify(rawBase || 'product') || 'product';
    let query = db.from('products').select('slug').ilike('slug', `${cleanBase}%`).limit(200);
    if (excludeId !== undefined && Number.isFinite(excludeId)) {
      query = query.neq('id', excludeId);
    }
    const existingRows = await must<Array<{ slug?: string }>>(query);
    const taken = new Set<string>(
      (existingRows || []).map((r) => String(r?.slug || '').trim().toLowerCase()).filter(Boolean)
    );
    if (!taken.has(cleanBase.toLowerCase())) return cleanBase;
    for (let attempt = 2; attempt <= 200; attempt++) {
      const candidate = `${cleanBase}-${attempt}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return `${cleanBase}-${Date.now().toString(36)}`;
  }

  if (sub === 'products' && method === 'GET') {
    const url = new URL(ctx.request.url);
    const showDeleted = url.searchParams.get('deleted') === '1';
    let q = db.from('products').select('*').order('id', { ascending: false });
    q = showDeleted ? q.not('deleted_at', 'is', null) : q.is('deleted_at', null);
    const rows = await must<any[]>(q);
    const products = await hydrateProducts(ctx.env, rows);
    return json({ products }, 200, {}, ctx.request);
  }

  if (sub === 'products' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const title = String(body.title || '').trim();
    if (!title) return errorJson('Product title is required.', 400, ctx.request);
    const slug = await ensureUniqueProductSlug(String(body.slug || title));

    const variantsArr = Array.isArray(body.variants) ? body.variants : [];
    const imagesArr = Array.isArray(body.images) ? body.images : [];
    const optionsArr = Array.isArray(body.options) ? body.options : [];
    const primaryPrice = Number(variantsArr[0]?.compare_at_price || variantsArr[0]?.price || body.price || 0);
    const salePrice = variantsArr[0]?.compare_at_price
      ? Number(variantsArr[0]?.price || 0)
      : body.sale_price !== undefined && body.sale_price !== null
        ? Number(body.sale_price)
        : null;
    const totalStock = variantsArr.reduce((acc: number, v: any) => acc + Number(v.stock_quantity || 0), 0);
    const sizeOptionObj = optionsArr.find((op: any) => /\b(size|sizing|eu|uk|us)\b/i.test(String(op?.name || '')));
    const sizeValues = Array.isArray(sizeOptionObj?.values)
      ? sizeOptionObj.values
      : Array.isArray(optionsArr[0]?.values) && !/\b(colou?r|shade|tone|finish)\b/i.test(String(optionsArr[0]?.name || ''))
        ? optionsArr[0].values
        : [];
    const status = ['draft', 'active', 'archived'].includes(String(body.status)) ? String(body.status) : 'active';

    const inserted = await must<any[]>(
      db
        .from('products')
        .insert({
          title,
          name: title,
          slug,
          description: String(body.description || ''),
          vendor: String(body.vendor || 'Outfits By KD'),
          product_type: String(body.product_type || 'Apparel'),
          category: String(body.product_type || body.category || 'Apparel'),
          tags: JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
          status,
          is_featured: body.is_featured ? 1 : 0,
          is_new: body.is_new ? 1 : 0,
          fabric: String(body.fabric || ''),
          colors: JSON.stringify(Array.isArray(body.colors) ? body.colors : []),
          price: primaryPrice,
          sale_price: salePrice,
          sizes: sizeValues,
          stock: totalStock,
          front_image: String(imagesArr[0]?.url || imagesArr[0] || body.front_image || '').trim(),
          back_image:
            String(body.side_image || body.back_image || imagesArr[1]?.url || '').trim() ||
            String(imagesArr[0]?.url || imagesArr[0] || body.front_image || '').trim(),
          show_in_showcase: body.show_in_showcase ? 1 : 0,
          fit_note: String(body.fit_note || ''),
          care_instructions: String(body.care_instructions || ''),
          image_fit: body.image_fit === 'cover' ? 'cover' : 'contain',
        })
        .select('*')
    );
    const product = inserted[0];

    if (imagesArr.length > 0) {
      await mustExec(
        db.from('product_images').insert(
          imagesArr.map((im: any, idx: number) => ({
            product_id: product.id,
            url: String(im?.url || im),
            alt_text: String(im?.alt_text || title),
            position: idx,
            focal_x: Number(im?.focal_x ?? 50),
            focal_y: Number(im?.focal_y ?? 15),
          }))
        )
      );
    }
    await insertProductOptions(db, product.id, optionsArr);
    if (variantsArr.length > 0) {
      await mustExec(
        db.from('product_variants').insert(
          variantsArr.map((v: any) => ({
            product_id: product.id,
            sku: String(v.sku || `KD-${product.id}-${Math.floor(Math.random() * 999)}`),
            price: Number(v.price || 0),
            compare_at_price: v.compare_at_price ? Number(v.compare_at_price) : null,
            stock_quantity: Number(v.stock_quantity || 0),
            weight: Number(v.weight || 0.5),
            option1: v.option1 || null,
            option2: v.option2 || null,
            option3: v.option3 || null,
            track_inventory: v.track_inventory ? 1 : 0,
            allow_backorder: v.allow_backorder ? 1 : 0,
          }))
        )
      );
    }

    const [hydrated] = await hydrateProducts(ctx.env, [product]);
    if (body.show_in_showcase) {
      const front = String(product.front_image || imagesArr[0]?.url || imagesArr[0] || '').trim();
      const side = String(body.side_image || body.back_image || product.back_image || imagesArr[1]?.url || front).trim() || front;
      const existingCount = (await selectShowcaseItems(db, { onlyActive: false })).length;
      const newKey = generateShowcaseKey(product.slug || product.title || 'look', false);
      const ins = await safeShowcaseInsert(db, {
        key: newKey,
        product_id: product.id,
        title: product.title,
        front_image: front,
        side_image: side,
        back_image: side,
        price: primaryPrice,
        sale_price: salePrice,
        fabric: String(product.fabric || ''),
        sizes: JSON.stringify(sizeValues.length > 0 ? sizeValues : ['S', 'M', 'L']),
        description: String(product.description || ''),
        is_active: 1,
        is_center: 0,
        sort_order: existingCount,
      });
      if (!ins.error && side) {
        await saveShowcaseSideMap(ctx.env, { [newKey]: side });
      }
    }
    await recordAudit(ctx.env, staff, 'create_product', 'product', product.id, title);
    return json({ ok: true, product: hydrated }, 201, {}, ctx.request);
  }

  if (parts[0] === 'products' && parts[1] && parts[2] === 'duplicate' && method === 'POST') {
    const pid = Number(parts[1]);
    const orig = await mustMaybe<any>(db.from('products').select('*').eq('id', pid).maybeSingle());
    if (!orig) return errorJson('Product not found.', 404, ctx.request);
    const [hydratedOrig] = await hydrateProducts(ctx.env, [orig]);

    const suffix = Date.now().toString().slice(-4);
    const copyTitle = `${orig.title} (Copy)`;
    const copySlug = await ensureUniqueProductSlug(`${slugify(orig.slug || orig.title)}-copy`);
    const inserted = await must<any[]>(
      db
        .from('products')
        .insert({
          title: copyTitle,
          name: copyTitle,
          slug: copySlug,
          description: orig.description || '',
          vendor: orig.vendor || 'Outfits By KD',
          product_type: orig.product_type || 'Apparel',
          category: orig.category || orig.product_type || 'Apparel',
          tags: typeof orig.tags === 'string' ? orig.tags : JSON.stringify(orig.tags || []),
          status: 'draft',
          is_featured: 0,
          is_new: 0,
          fabric: orig.fabric || '',
          colors: typeof orig.colors === 'string' ? orig.colors : JSON.stringify(orig.colors || []),
          price: Number(orig.price || 0),
          sale_price: orig.sale_price ?? null,
          sizes: orig.sizes || [],
          stock: Number(orig.stock || 0),
          front_image: orig.front_image || '',
          back_image: orig.back_image || orig.front_image || '',
          show_in_showcase: 0,
          fit_note: orig.fit_note || '',
          care_instructions: orig.care_instructions || '',
          image_fit: orig.image_fit || 'cover',
        })
        .select('*')
    );
    const created = inserted[0];
    if (hydratedOrig.images?.length) {
      await db.from('product_images').insert(
        hydratedOrig.images.map((im: any, idx: number) => ({
          product_id: created.id,
          url: im.url,
          alt_text: im.alt_text || copyTitle,
          position: idx,
          focal_x: im.focal_x ?? 50,
          focal_y: im.focal_y ?? 15,
        }))
      );
    }
    await insertProductOptions(db, created.id, hydratedOrig.options || []);
    if (hydratedOrig.variants?.length) {
      await db.from('product_variants').insert(
        hydratedOrig.variants.map((v: any) => ({
          product_id: created.id,
          sku: `${v.sku || `KD-${created.id}`}-C${suffix}`,
          price: Number(v.price || 0),
          compare_at_price: v.compare_at_price ?? null,
          stock_quantity: Number(v.stock_quantity || 0),
          weight: Number(v.weight || 0.5),
          option1: v.option1 ?? null,
          option2: v.option2 ?? null,
          option3: v.option3 ?? null,
          track_inventory: v.track_inventory ? 1 : 0,
          allow_backorder: v.allow_backorder ? 1 : 0,
        }))
      );
    }
    await recordAudit(ctx.env, staff, 'duplicate_product', 'product', created.id, copyTitle);
    const [hydrated] = await hydrateProducts(ctx.env, [created]);
    return json({ ok: true, product: hydrated }, 201, {}, ctx.request);
  }

  if (parts[0] === 'products' && parts[1] && parts[2] === 'restore' && method === 'POST') {
    const pid = Number(parts[1]);
    await mustExec(db.from('products').update({ deleted_at: null, updated_at: new Date().toISOString() }).eq('id', pid));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (parts[0] === 'products' && parts[1] && parts.length === 2) {
    const pid = Number(parts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody<any>(ctx.request);
      const existingProduct = await mustMaybe<any>(
        db.from('products').select('id, slug, title, description, fabric, price, sale_price, sizes, front_image, back_image, show_in_showcase').eq('id', pid).maybeSingle()
      );
      if (!existingProduct) return errorJson('Product not found.', 404, ctx.request);

      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const k of ['title', 'description', 'vendor', 'product_type', 'fabric', 'back_image', 'fit_note', 'care_instructions', 'image_fit']) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      // Permanent slug lock: only assign a unique slug if the existing row has none.
      if (!String(existingProduct.slug || '').trim()) {
        const seedTitle = String(body.slug || body.title || existingProduct.title || `product-${pid}`);
        patch.slug = await ensureUniqueProductSlug(seedTitle, pid);
      }
      if (body.title !== undefined) patch.name = body.title;
      if (body.product_type !== undefined) patch.category = body.product_type;
      if (body.status !== undefined && ['draft', 'active', 'archived'].includes(String(body.status))) {
        patch.status = String(body.status);
      }
      if (body.tags !== undefined) patch.tags = JSON.stringify(Array.isArray(body.tags) ? body.tags : []);
      if (body.colors !== undefined) patch.colors = JSON.stringify(Array.isArray(body.colors) ? body.colors : []);
      if (body.is_featured !== undefined) patch.is_featured = body.is_featured ? 1 : 0;
      if (body.is_new !== undefined) patch.is_new = body.is_new ? 1 : 0;
      if (body.show_in_showcase !== undefined) patch.show_in_showcase = body.show_in_showcase ? 1 : 0;

      if (Array.isArray(body.images) && body.images.length > 0) {
        patch.front_image = String(body.images[0]?.url || body.images[0] || '').trim();
      }
      const nextFrontForFallback = String(patch.front_image ?? existingProduct.front_image ?? '').trim();
      if (body.side_image !== undefined || body.back_image !== undefined) {
        const explicitSide = String(body.side_image ?? body.back_image ?? '').trim();
        patch.back_image = explicitSide || nextFrontForFallback;
      } else if (Array.isArray(body.images) && body.images.length > 1 && body.images[1]) {
        patch.back_image = String(body.images[1]?.url || body.images[1] || '').trim() || nextFrontForFallback;
      } else if (Array.isArray(body.images) && body.images.length === 1 && !String(existingProduct.back_image || '').trim()) {
        patch.back_image = nextFrontForFallback;
      }
      if (Array.isArray(body.options)) {
        const sizeOpt = body.options.find((op: any) => /\b(size|sizing|eu|uk|us)\b/i.test(String(op?.name || '')));
        if (sizeOpt && Array.isArray(sizeOpt.values)) {
          patch.sizes = sizeOpt.values;
        } else if (body.options[0]?.values && !/\b(colou?r|shade|tone|finish)\b/i.test(String(body.options[0]?.name || ''))) {
          patch.sizes = Array.isArray(body.options[0].values) ? body.options[0].values : [];
        }
      }
      if (Array.isArray(body.variants) && body.variants.length > 0) {
        const v0 = body.variants[0];
        patch.price = Number(v0.compare_at_price || v0.price || 0);
        patch.sale_price = v0.compare_at_price ? Number(v0.price || 0) : null;
        patch.stock = body.variants.reduce((acc: number, v: any) => acc + Number(v.stock_quantity || 0), 0);
      }

      await mustExec(db.from('products').update(patch).eq('id', pid));

      if (Array.isArray(body.images)) {
        await mustExec(db.from('product_images').delete().eq('product_id', pid));
        if (body.images.length > 0) {
          await mustExec(
            db.from('product_images').insert(
              body.images.map((im: any, idx: number) => ({
                product_id: pid,
                url: String(im?.url || im),
                alt_text: String(im?.alt_text || body.title || ''),
                position: idx,
                focal_x: Number(im?.focal_x ?? 50),
                focal_y: Number(im?.focal_y ?? 15),
              }))
            )
          );
        }
      }
      if (Array.isArray(body.options)) {
        await mustExec(db.from('product_options').delete().eq('product_id', pid));
        await insertProductOptions(db, pid, body.options);
      }
      if (Array.isArray(body.variants)) {
        await mustExec(db.from('product_variants').delete().eq('product_id', pid));
        if (body.variants.length > 0) {
          await mustExec(
            db.from('product_variants').insert(
              body.variants.map((v: any) => ({
                product_id: pid,
                sku: String(v.sku || `KD-${pid}-${Math.floor(Math.random() * 999)}`),
                price: Number(v.price || 0),
                compare_at_price: v.compare_at_price ? Number(v.compare_at_price) : null,
                stock_quantity: Number(v.stock_quantity || 0),
                weight: Number(v.weight || 0.5),
                option1: v.option1 || null,
                option2: v.option2 || null,
                option3: v.option3 || null,
                track_inventory: v.track_inventory ? 1 : 0,
                allow_backorder: v.allow_backorder ? 1 : 0,
              }))
            )
          );
        }
      }
      // Keep linked Showcase entries in sync with Front/Side photos, metadata, and show_in_showcase toggle
      const linkedItems = await selectShowcaseItems(db, { onlyActive: false }).then((rows) =>
        rows.filter((r) => Number(r.product_id || 0) === pid)
      );
      const wantsShowcase =
        body.show_in_showcase !== undefined ? Boolean(body.show_in_showcase) : Boolean(existingProduct.show_in_showcase);
      const effectiveFront = String(patch.front_image ?? existingProduct.front_image ?? '').trim();
      const effectiveSide = String(patch.back_image ?? existingProduct.back_image ?? effectiveFront).trim() || effectiveFront;

      if (body.show_in_showcase !== undefined && !wantsShowcase && linkedItems.length > 0) {
        const delIds = linkedItems.map((si) => Number(si.id)).filter((id) => id > 0);
        if (delIds.length > 0) {
          await db.from('showcase_items').delete().in('id', delIds);
        }
        const sideClears: Record<string, string> = {};
        for (const si of linkedItems) {
          if (si.key) sideClears[String(si.key)] = '';
        }
        if (Object.keys(sideClears).length > 0) {
          await saveShowcaseSideMap(ctx.env, sideClears);
        }
      } else if (body.show_in_showcase !== undefined && wantsShowcase && linkedItems.length === 0) {
        const existingCount = (await selectShowcaseItems(db, { onlyActive: false })).length;
        const nextSizes = Array.isArray(patch.sizes)
          ? patch.sizes
          : Array.isArray(existingProduct.sizes) && existingProduct.sizes.length > 0
            ? existingProduct.sizes
            : ['S', 'M', 'L'];
        const newKey = generateShowcaseKey(existingProduct.slug || String(patch.title || existingProduct.title || 'look'), false);
        const ins = await safeShowcaseInsert(db, {
          key: newKey,
          product_id: pid,
          title: String(patch.title ?? existingProduct.title ?? 'Untitled'),
          front_image: effectiveFront,
          side_image: effectiveSide,
          back_image: effectiveSide,
          price: Number(patch.price ?? existingProduct.price ?? 0),
          sale_price: patch.sale_price !== undefined ? patch.sale_price : existingProduct.sale_price ?? null,
          fabric: String(patch.fabric ?? existingProduct.fabric ?? ''),
          sizes: JSON.stringify(nextSizes),
          description: String(patch.description ?? existingProduct.description ?? ''),
          is_active: 1,
          is_center: 0,
          sort_order: existingCount,
        });
        if (ins.error) {
          return errorJson(ins.error.message, 500, ctx.request);
        }
        if (effectiveSide) {
          await saveShowcaseSideMap(ctx.env, { [newKey]: effectiveSide });
        }
      } else if (linkedItems.length > 0 && (patch.front_image !== undefined || patch.back_image !== undefined || patch.title !== undefined || patch.price !== undefined || patch.sale_price !== undefined || patch.fabric !== undefined || patch.sizes !== undefined || patch.description !== undefined)) {
        const sideUpdates: Record<string, string> = {};
        const nowIso = new Date().toISOString();
        const upsertRows: Record<string, any>[] = linkedItems.map((si) => {
          const nextFront = patch.front_image !== undefined ? String(patch.front_image || '').trim() : String(si.front_image || '').trim();
          const nextSide =
            patch.back_image !== undefined
              ? String(patch.back_image || '').trim() || nextFront
              : String(si.side_image || si.back_image || nextFront).trim() || nextFront;
          if (si.key && nextSide) {
            sideUpdates[String(si.key)] = nextSide;
          }
          return {
            id: Number(si.id),
            key: si.key,
            product_id: si.product_id ?? pid,
            title: patch.title !== undefined ? String(patch.title) : si.title,
            front_image: nextFront,
            side_image: nextSide,
            back_image: nextSide,
            price: patch.price !== undefined ? Number(patch.price) : si.price,
            sale_price: patch.sale_price !== undefined ? patch.sale_price : si.sale_price ?? null,
            fabric: patch.fabric !== undefined ? String(patch.fabric || '') : si.fabric || '',
            sizes:
              patch.sizes !== undefined
                ? JSON.stringify(Array.isArray(patch.sizes) ? patch.sizes : ['S', 'M', 'L'])
                : si.sizes,
            description: patch.description !== undefined ? String(patch.description || '') : si.description || '',
            is_active: si.is_active,
            is_center: si.is_center,
            sort_order: si.sort_order,
            updated_at: nowIso,
          };
        });
        const updRes = await safeShowcaseBatchUpsert(db, upsertRows);
        if (updRes.error) return errorJson(updRes.error.message, 500, ctx.request);
        if (Object.keys(sideUpdates).length > 0) {
          await saveShowcaseSideMap(ctx.env, sideUpdates);
        }
      }
      await recordAudit(ctx.env, staff, 'update_product', 'product', pid);
      return json({ ok: true }, 200, {}, ctx.request);
    }

    if (method === 'DELETE') {
      const permanent = new URL(ctx.request.url).searchParams.get('permanent') === '1';
      if (permanent) {
        await mustExec(db.from('showcase_items').delete().eq('product_id', pid));
        await mustExec(db.from('products').delete().eq('id', pid));
      } else {
        await mustExec(db.from('products').update({ deleted_at: new Date().toISOString() }).eq('id', pid));
      }
      await recordAudit(ctx.env, staff, permanent ? 'delete_product_permanent' : 'archive_product', 'product', pid);
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Showcase Manager ---
  const formatAdminShowcaseRows = async (rows: any[], sideMap: Record<string, string>) => {
    const linkedMap = await loadLinkedShowcaseProducts(ctx.env, rows);
    return rows.map((r) => {
      const side = resolveShowcaseSideImage(r, sideMap);
      const linked = r.product_id ? linkedMap.get(Number(r.product_id)) : undefined;
      const rowSizes = safeJsonParse<string[]>(r.sizes, []);
      const liveSizes = linked ? extractProductSizes(linked) : [];
      const sizes = liveSizes.length > 0 ? liveSizes : rowSizes;
      const colors = linked ? extractProductColors(linked) : [];
      return {
        ...r,
        title: linked?.title ? String(linked.title) : r.title,
        product_type: linked?.product_type ? String(linked.product_type) : '',
        fabric: linked?.fabric ? String(linked.fabric) : r.fabric || '',
        description: linked?.description ? String(linked.description) : r.description || '',
        sizes,
        colors,
        options: Array.isArray(linked?.options) ? linked.options : [],
        variants: Array.isArray(linked?.variants) ? linked.variants : [],
        side_image: side,
        back_image: r.back_image && r.back_image !== r.front_image ? r.back_image : side,
      };
    });
  };

  if (sub === 'showcase' && method === 'GET') {
    const [rows, sideMap, config] = await Promise.all([
      selectShowcaseItems(db, { onlyActive: false }),
      loadShowcaseSideMap(ctx.env),
      loadShowcaseConfig(ctx.env),
    ]);
    const items = await formatAdminShowcaseRows(rows, sideMap);
    return json({ items, config }, 200, { 'Cache-Control': 'no-store' }, ctx.request);
  }

  if (sub === 'showcase/config' && method === 'PUT') {
    const body = await readJsonBody<any>(ctx.request);
    const config = await saveShowcaseConfig(ctx.env, {
      dressEyebrow: body.dressEyebrow,
      dressHeading: body.dressHeading,
      dressSubtitle: body.dressSubtitle,
      shoeEyebrow: body.shoeEyebrow,
      shoeHeading: body.shoeHeading,
      shoeSubtitle: body.shoeSubtitle,
      rotateEyebrow: body.rotateEyebrow,
      rotateHeading: body.rotateHeading,
      rotateSubtitle: body.rotateSubtitle,
      rotateEffectsEnabled:
        typeof body.rotateEffectsEnabled === 'boolean' ? body.rotateEffectsEnabled : undefined,
      showDressShowcase: typeof body.showDressShowcase === 'boolean' ? body.showDressShowcase : undefined,
      showShoeShowcase: typeof body.showShoeShowcase === 'boolean' ? body.showShoeShowcase : undefined,
      showRotateShowcase: typeof body.showRotateShowcase === 'boolean' ? body.showRotateShowcase : undefined,
    });
    await recordAudit(ctx.env, staff, 'update_showcase_config', 'showcase', 'config');
    return json({ ok: true, config }, 200, { 'Cache-Control': 'no-store' }, ctx.request);
  }

  if (sub === 'showcase/add-product' && method === 'POST') {
    const body = await readJsonBody<{ product_id?: number; section?: 'dress' | 'shoe' | 'rotate' }>(ctx.request);
    const pid = Number(body.product_id || 0);
    const section = body.section === 'shoe' ? 'shoe' : body.section === 'rotate' ? 'rotate' : 'dress';
    if (!pid) return errorJson('Product ID is required.', 400, ctx.request);
    const prod = await mustMaybe<any>(db.from('products').select('*').eq('id', pid).maybeSingle());
    if (!prod) return errorJson('Product not found.', 404, ctx.request);
    const [hydrated] = await hydrateProducts(ctx.env, [prod]);
    const front = String(hydrated.images?.[0]?.url || prod.front_image || '').trim();
    const sideCandidate = String(hydrated.side_image || prod.back_image || hydrated.images?.[1]?.url || '').trim();
    const side = sideCandidate || front;
    const price = Number(hydrated.variants?.[0]?.compare_at_price || hydrated.variants?.[0]?.price || prod.price || 0);
    const salePrice = hydrated.variants?.[0]?.compare_at_price ? Number(hydrated.variants[0].price) : prod.sale_price ?? null;
    const extractedSizes = extractProductSizes(hydrated);
    const sizes = extractedSizes.length > 0 ? extractedSizes : [];
    const existingAll = await selectShowcaseItems(db, { onlyActive: false });
    const existingMatch = existingAll.find((r) => {
      if (Number(r.product_id || 0) !== prod.id) return false;
      const rk = String(r.key || '');
      const isRowShoe = rk.startsWith('kd-shoe-');
      const isRowRotate = rk.startsWith('kd-rotate-');
      return section === 'shoe' ? isRowShoe : section === 'rotate' ? isRowRotate : !isRowShoe && !isRowRotate;
    });

    let activeKey = '';
    if (existingMatch) {
      activeKey = String(existingMatch.key || '');
      const upd = await safeShowcaseUpdate(db, Number(existingMatch.id), {
        title: prod.title,
        front_image: front,
        side_image: side,
        back_image: side,
        price,
        sale_price: salePrice,
        fabric: prod.fabric || '',
        sizes: JSON.stringify(sizes),
        description: prod.description || '',
        is_active: 1,
        updated_at: new Date().toISOString(),
      });
      if (upd.error) return errorJson(upd.error.message, 500, ctx.request);
    } else {
      activeKey = generateShowcaseKey(
        prod.slug || prod.title || (section === 'shoe' ? 'shoe' : section === 'rotate' ? 'hoodie' : 'look'),
        section === 'shoe' ? true : section === 'rotate' ? 'rotate' : false
      );
      const ins = await safeShowcaseInsert(db, {
        key: activeKey,
        product_id: prod.id,
        title: prod.title,
        front_image: front,
        side_image: side,
        back_image: side,
        price,
        sale_price: salePrice,
        fabric: prod.fabric || '',
        sizes: JSON.stringify(sizes),
        description: prod.description || '',
        is_active: 1,
        is_center: 0,
        sort_order: existingAll.length,
      });
      if (ins.error) return errorJson(ins.error.message, 500, ctx.request);
    }

    if (activeKey && side) {
      await saveShowcaseSideMap(ctx.env, { [activeKey]: side });
    }
    await db.from('products').update({ show_in_showcase: 1 }).eq('id', prod.id);
    const [rows, sideMap, config] = await Promise.all([
      selectShowcaseItems(db, { onlyActive: false }),
      loadShowcaseSideMap(ctx.env),
      loadShowcaseConfig(ctx.env),
    ]);
    const formattedItems = await formatAdminShowcaseRows(rows, sideMap);
    return json({ ok: true, items: formattedItems, config }, 201, {}, ctx.request);
  }

  if (sub === 'showcase' && method === 'PUT') {
    const body = await readJsonBody<{ items?: any[]; config?: any }>(ctx.request);
    const items = Array.isArray(body.items) ? body.items : [];
    const [existingRows, existingSideMap, loadedConfig] = await Promise.all([
      selectShowcaseItems(db, { onlyActive: false }),
      loadShowcaseSideMap(ctx.env),
      loadShowcaseConfig(ctx.env),
    ]);
    const existingById = new Map<number, any>();
    for (const er of existingRows) existingById.set(Number(er.id), er);
    const sideUpdates: Record<string, string> = {};
    const usedKeys = new Set<string>(existingRows.map((r) => String(r.key || '')).filter(Boolean));
    const updateRows: Record<string, any>[] = [];
    const insertRows: Record<string, any>[] = [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const existingRow = it.id && Number(it.id) > 0 ? existingById.get(Number(it.id)) : null;
      const requestedKey = String(it.key || '').trim();
      const isShoeItemKey = requestedKey.startsWith('kd-shoe-');
      const isRotateItemKey = requestedKey.startsWith('kd-rotate-');
      let itemKey = existingRow?.key ? String(existingRow.key) : requestedKey;
      if (!itemKey || (!existingRow && usedKeys.has(itemKey))) {
        itemKey = generateShowcaseKey(
          it.title || (isShoeItemKey ? 'shoe' : isRotateItemKey ? 'hoodie' : 'look'),
          isShoeItemKey ? true : isRotateItemKey ? 'rotate' : false
        );
      }
      usedKeys.add(itemKey);

      const frontImg = String(it.front_image ?? existingRow?.front_image ?? '').trim();
      const incomingSide = typeof it.side_image === 'string' ? it.side_image.trim() : '';
      const incomingBack = typeof it.back_image === 'string' ? it.back_image.trim() : '';
      const prevDistinctSide = existingRow ? resolveShowcaseSideImage(existingRow, existingSideMap) : '';
      const sideImg =
        incomingSide && incomingSide !== frontImg
          ? incomingSide
          : incomingBack && incomingBack !== frontImg
            ? incomingBack
            : prevDistinctSide && prevDistinctSide !== frontImg && it.side_image === undefined
              ? prevDistinctSide
              : incomingSide || incomingBack || prevDistinctSide || frontImg;

      sideUpdates[itemKey] = sideImg;
      const payload = {
        title: String(it.title || 'Untitled'),
        front_image: frontImg,
        side_image: sideImg,
        back_image: sideImg,
        price: Number(it.price || 0),
        sale_price: it.sale_price !== null && it.sale_price !== undefined && it.sale_price !== '' ? Number(it.sale_price) : null,
        fabric: String(it.fabric || ''),
        sizes: JSON.stringify(Array.isArray(it.sizes) ? it.sizes : ['S', 'M', 'L']),
        description: String(it.description || ''),
        sort_order: i,
        is_active: it.is_active ? 1 : 0,
        is_center: it.is_center ? 1 : 0,
        updated_at: nowIso,
      };
      if (existingRow) {
        updateRows.push({
          ...payload,
          id: Number(existingRow.id),
          key: itemKey,
          product_id: existingRow.product_id ?? (it.product_id ? Number(it.product_id) : null),
        });
      } else {
        insertRows.push({
          ...payload,
          key: itemKey,
          product_id: it.product_id ? Number(it.product_id) : null,
        });
      }
    }

    const [updRes, insRes] = await Promise.all([
      safeShowcaseBatchUpsert(db, updateRows),
      safeShowcaseBatchInsert(db, insertRows),
    ]);
    if (updRes.error) return errorJson(updRes.error.message, 500, ctx.request);
    if (insRes.error) return errorJson(insRes.error.message, 500, ctx.request);

    const sideMapPromise =
      Object.keys(sideUpdates).length > 0
        ? saveShowcaseSideMap(ctx.env, sideUpdates, existingSideMap)
        : Promise.resolve(existingSideMap);
    const configPromise =
      body.config && typeof body.config === 'object'
        ? saveShowcaseConfig(ctx.env, body.config, loadedConfig)
        : Promise.resolve(loadedConfig);

    const [finalSideMap, config] = await Promise.all([
      sideMapPromise,
      configPromise,
      recordAudit(ctx.env, staff, 'update_showcase', 'showcase', 'bulk'),
    ]);

    const updated = [...updRes.data, ...insRes.data];
    const untouchedRows = existingRows.filter((r) => !updateRows.some((u) => Number(u.id) === Number(r.id)));
    const combinedSorted = [...untouchedRows, ...updated].sort((a, b) => {
      const sa = Number(a.sort_order ?? 0);
      const sb = Number(b.sort_order ?? 0);
      if (sa !== sb) return sa - sb;
      return Number(a.id ?? 0) - Number(b.id ?? 0);
    });
    const formattedUpdated = await formatAdminShowcaseRows(combinedSorted, finalSideMap);
    return json({ ok: true, items: formattedUpdated, config }, 200, {}, ctx.request);
  }

  if (parts[0] === 'showcase' && parts[1] && method === 'DELETE') {
    const id = Number(parts[1]);
    const existing = await mustMaybe<any>(db.from('showcase_items').select('id, key, product_id').eq('id', id).maybeSingle());
    await mustExec(db.from('showcase_items').delete().eq('id', id));
    if (existing?.key) {
      await saveShowcaseSideMap(ctx.env, { [String(existing.key)]: '' });
    }
    if (existing?.product_id) {
      const remaining = await safeRows<any>(db.from('showcase_items').select('id').eq('product_id', existing.product_id));
      if (remaining.length === 0) {
        await db.from('products').update({ show_in_showcase: 0 }).eq('id', existing.product_id);
      }
    }
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Collections ---
  if (sub === 'collections' && method === 'GET') {
    const [cols, links] = await Promise.all([
      safeRows<any>(db.from('collections').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })),
      safeRows<any>(db.from('collection_products').select('collection_id, product_id')),
    ]);
    const byCol = new Map<number, number[]>();
    for (const lk of links) {
      const arr = byCol.get(lk.collection_id) || [];
      arr.push(lk.product_id);
      byCol.set(lk.collection_id, arr);
    }
    return json(
      {
        collections: cols.map((c) => ({
          ...c,
          rules: safeJsonParse<any[]>(c.rules, []),
          product_ids: byCol.get(c.id) || [],
        })),
      },
      200,
      {},
      ctx.request
    );
  }

  if (sub === 'collections' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const title = String(body.title || '').trim();
    if (!title) return errorJson('Collection title is required.', 400, ctx.request);
    const inserted = await must<any[]>(
      db
        .from('collections')
        .insert({
          title,
          slug: slugify(body.slug || title),
          description: String(body.description || ''),
          image: String(body.image || ''),
          type: body.type === 'automatic' ? 'automatic' : 'manual',
          rules: JSON.stringify(Array.isArray(body.rules) ? body.rules : []),
          sort_order: Number(body.sort_order || 0),
        })
        .select('*')
    );
    const col = inserted[0];
    if (Array.isArray(body.product_ids) && body.product_ids.length > 0 && col?.id) {
      await db.from('collection_products').insert(
        body.product_ids.map((pid: number, idx: number) => ({ collection_id: col.id, product_id: Number(pid), position: idx }))
      );
    }
    return json({ ok: true, collection: { ...col, rules: safeJsonParse(col.rules, []), product_ids: body.product_ids || [] } }, 201, {}, ctx.request);
  }

  if (parts[0] === 'collections' && parts[1]) {
    const cid = Number(parts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody<any>(ctx.request);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.title !== undefined) patch.title = String(body.title);
      if (body.slug !== undefined) patch.slug = slugify(body.slug);
      if (body.description !== undefined) patch.description = String(body.description);
      if (body.image !== undefined) patch.image = String(body.image);
      if (body.type === 'manual' || body.type === 'automatic') patch.type = body.type;
      if (body.rules !== undefined) patch.rules = JSON.stringify(Array.isArray(body.rules) ? body.rules : []);
      if (body.sort_order !== undefined) patch.sort_order = Number(body.sort_order || 0);
      const updatedRows = await must<any[]>(db.from('collections').update(patch).eq('id', cid).select('*'));
      if (!updatedRows.length) {
        return errorJson('Collection not found or could not be updated.', 404, ctx.request);
      }
      if (Array.isArray(body.product_ids)) {
        await mustExec(db.from('collection_products').delete().eq('collection_id', cid));
        if (body.product_ids.length > 0) {
          await mustExec(
            db.from('collection_products').insert(
              body.product_ids.map((pid: number, idx: number) => ({ collection_id: cid, product_id: Number(pid), position: idx }))
            )
          );
        }
      }
      const savedCol = updatedRows[0];
      return json(
        {
          ok: true,
          collection: {
            ...savedCol,
            rules: safeJsonParse(savedCol.rules, []),
            product_ids: Array.isArray(body.product_ids) ? body.product_ids : undefined,
          },
        },
        200,
        {},
        ctx.request
      );
    }
    if (method === 'DELETE') {
      if (!Number.isFinite(cid) || cid <= 0) {
        return errorJson('Invalid collection ID.', 400, ctx.request);
      }
      const existing = await mustMaybe<any>(db.from('collections').select('id, title').eq('id', cid).maybeSingle());
      if (!existing) {
        return errorJson('Collection not found.', 404, ctx.request);
      }
      await db.from('collection_products').delete().eq('collection_id', cid);
      await mustExec(db.from('collections').delete().eq('id', cid));
      await recordAudit(ctx.env, staff, 'delete_collection', 'collection', cid, existing.title || '');
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Categories ---
  if (sub === 'categories' && method === 'GET') {
    const [rows, prods] = await Promise.all([
      safeRows<any>(db.from('categories').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })),
      safeRows<any>(db.from('products').select('product_type').is('deleted_at', null)),
    ]);
    const counts = new Map<string, number>();
    for (const p of prods) {
      const k = String(p.product_type || '').toLowerCase();
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    return json(
      {
        categories: rows.map((c) => ({
          ...c,
          product_count: counts.get(String(c.name || '').toLowerCase()) || 0,
        })),
      },
      200,
      {},
      ctx.request
    );
  }
  if (sub === 'categories' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const name = String(body.name || '').trim();
    if (!name) return errorJson('Category name is required.', 400, ctx.request);
    const ins = await must<any[]>(db.from('categories').insert({ name, slug: slugify(body.slug || name) }).select('*'));
    return json({ ok: true, category: ins[0] }, 201, {}, ctx.request);
  }
  if (parts[0] === 'categories' && parts[1]) {
    const id = Number(parts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody<any>(ctx.request);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) patch.name = String(body.name).trim();
      if (body.slug !== undefined) patch.slug = slugify(body.slug);
      else if (body.name !== undefined) patch.slug = slugify(body.name);
      await mustExec(db.from('categories').update(patch).eq('id', id));
      return json({ ok: true }, 200, {}, ctx.request);
    }
    if (method === 'DELETE') {
      await mustExec(db.from('categories').delete().eq('id', id));
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Orders, Export, Bulk, Returns, Customers & Payments ---
  if (sub === 'orders/export/csv' && method === 'GET') {
    const rawOrders = await safeRows<any>(db.from('orders').select('*').order('id', { ascending: false }).limit(500));
    const headers = ['Order Number', 'Date', 'Customer', 'Email', 'Phone', 'City', 'Total', 'Payment Method', 'Payment Status', 'Order Status', 'Tracking'];
    const csvRows = rawOrders.map((o) => {
      const addr = safeJsonParse<Record<string, any>>(o.shipping_address, {});
      return [
        o.order_number,
        o.created_at,
        addr.name || '',
        o.email,
        o.phone,
        addr.city || '',
        o.total,
        o.payment_method,
        o.payment_status,
        o.order_status,
        o.tracking_number || '',
      ];
    });
    return csvResponse(`outfits-by-kd-orders-${new Date().toISOString().slice(0, 10)}.csv`, headers, csvRows, ctx.request);
  }

  if (sub === 'orders/bulk' && method === 'POST') {
    const body = await readJsonBody<{ ids?: number[]; order_status?: string }>(ctx.request);
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
    const nextStatus = String(body.order_status || '').toLowerCase();
    if (ids.length === 0 || !ALLOWED_ORDER_STATUSES.has(nextStatus)) {
      return errorJson('Valid order IDs and order status are required.', 400, ctx.request);
    }
    await mustExec(
      db.from('orders').update({ order_status: nextStatus, updated_at: new Date().toISOString() }).in('id', ids)
    );
    await recordAudit(ctx.env, staff, 'bulk_update_orders', 'orders', ids.join(','), nextStatus);
    return json({ ok: true, updated: ids.length }, 200, {}, ctx.request);
  }

  if (sub === 'orders' && method === 'GET') {
    const url = new URL(ctx.request.url);
    const search = (url.searchParams.get('q') || '').trim().toLowerCase();
    const statusFilter = (url.searchParams.get('status') || '').trim().toLowerCase();
    const rawOrders = await safeRows<any>(db.from('orders').select('*').order('id', { ascending: false }).limit(200));
    const orderIds = rawOrders.map((o) => Number(o.id)).filter((id) => Number.isFinite(id) && id > 0);
    const itemsByOrder = new Map<number, any[]>();
    if (orderIds.length > 0) {
      const itemRows = await safeRows<any>(db.from('order_items').select('*').in('order_id', orderIds));
      for (const it of itemRows) {
        const oid = Number(it.order_id);
        if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
        itemsByOrder.get(oid)!.push(it);
      }
    }
    let orders = rawOrders.map((o) => ({
      ...o,
      shipping_address: safeJsonParse<Record<string, any>>(o.shipping_address, {}),
      items: itemsByOrder.get(Number(o.id)) || [],
    }));
    if (statusFilter) {
      orders = orders.filter((o) => String(o.order_status || '').toLowerCase() === statusFilter);
    }
    if (search) {
      orders = orders.filter(
        (o) =>
          String(o.order_number || '').toLowerCase().includes(search) ||
          String(o.email || '').toLowerCase().includes(search) ||
          String(o.phone || '').toLowerCase().includes(search) ||
          String(o.shipping_address?.name || '').toLowerCase().includes(search)
      );
    }
    return json({ orders }, 200, {}, ctx.request);
  }

  if (parts[0] === 'orders' && parts[1] && (method === 'PATCH' || method === 'PUT')) {
    const oid = Number(parts[1]);
    const body = await readJsonBody<Record<string, unknown>>(ctx.request);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.order_status !== undefined && ALLOWED_ORDER_STATUSES.has(String(body.order_status))) {
      patch.order_status = String(body.order_status);
    }
    if (body.fulfillment_status !== undefined && ALLOWED_FULFILLMENT_STATUSES.has(String(body.fulfillment_status))) {
      patch.fulfillment_status = String(body.fulfillment_status);
    }
    if (body.payment_status !== undefined && ALLOWED_PAYMENT_STATUSES.has(String(body.payment_status))) {
      patch.payment_status = String(body.payment_status);
    }
    if (body.tracking_number !== undefined) patch.tracking_number = String(body.tracking_number || '');
    if (body.courier !== undefined) patch.courier = String(body.courier || '');
    if (body.notes !== undefined) patch.notes = String(body.notes || '');
    const existingOrder = await mustMaybe<any>(
      db.from('orders').select('id, order_status, payment_status, tracking_number, courier').eq('id', oid).maybeSingle()
    );
    await mustExec(db.from('orders').update(patch).eq('id', oid));
    const eventNotes: string[] = [];
    if (patch.order_status && patch.order_status !== existingOrder?.order_status) {
      eventNotes.push(`Order status updated to ${String(patch.order_status).toUpperCase()}`);
    }
    if (patch.payment_status && patch.payment_status !== existingOrder?.payment_status) {
      eventNotes.push(`Payment status updated to ${String(patch.payment_status).replace('_', ' ').toUpperCase()}`);
    }
    if (patch.tracking_number && patch.tracking_number !== existingOrder?.tracking_number) {
      eventNotes.push(
        `Tracking number updated: ${patch.tracking_number}${patch.courier ? ` (${patch.courier})` : existingOrder?.courier ? ` (${existingOrder.courier})` : ''}`
      );
    }
    if (eventNotes.length > 0 || body.notes) {
      await db.from('order_events').insert({
        order_id: oid,
        status: String(patch.order_status || existingOrder?.order_status || 'updated'),
        note: eventNotes.join(' · ') || String(body.notes || 'Updated from Admin'),
      });
    }
    const freshOrder = await mustMaybe<any>(db.from('orders').select('*').eq('id', oid).maybeSingle());
    await recordAudit(ctx.env, staff, 'update_order', 'order', oid, JSON.stringify(patch));
    return json({ ok: true, order: freshOrder }, 200, {}, ctx.request);
  }

  if (parts[0] === 'orders' && parts[1] && method === 'DELETE') {
    const oid = Number(parts[1]);
    if (!Number.isFinite(oid) || oid <= 0) {
      return errorJson('Invalid order id.', 400, ctx.request);
    }
    const existingOrder = await mustMaybe<any>(
      db.from('orders').select('id, order_number').eq('id', oid).maybeSingle()
    );
    if (!existingOrder) {
      return errorJson('Order not found.', 404, ctx.request);
    }
    // Clean up child rows defensively in case foreign key cascades are absent in an older schema
    await db.from('order_items').delete().eq('order_id', oid);
    await db.from('order_events').delete().eq('order_id', oid);
    await db.from('returns').delete().eq('order_id', oid);
    await mustExec(db.from('orders').delete().eq('id', oid));
    await recordAudit(ctx.env, staff, 'delete_order', 'order', oid, String(existingOrder.order_number || oid));
    return json({ ok: true, deletedId: oid }, 200, {}, ctx.request);
  }

  if (sub === 'returns' && method === 'GET') {
    const rows = await safeRows<any>(db.from('returns').select('*').order('id', { ascending: false }).limit(100));
    return json({ returns: rows.map((r) => ({ ...r, items: safeJsonParse<any[]>(r.items, []) })) }, 200, {}, ctx.request);
  }

  if (parts[0] === 'returns' && parts[1] && (method === 'PATCH' || method === 'PUT')) {
    const rid = Number(parts[1]);
    const body = await readJsonBody<{ status?: string; admin_note?: string; refund_to_credit?: boolean }>(ctx.request);
    const nextStatus = String(body.status || '').toLowerCase();
    if (!ALLOWED_RETURN_STATUSES.has(nextStatus)) {
      return errorJson('Invalid return status.', 400, ctx.request);
    }
    const ret = await mustMaybe<any>(db.from('returns').select('*').eq('id', rid).maybeSingle());
    if (!ret) return errorJson('Return request not found.', 404, ctx.request);

    const patch: Record<string, unknown> = { status: nextStatus, updated_at: new Date().toISOString() };
    if (body.admin_note !== undefined) patch.admin_note = String(body.admin_note || '');
    await mustExec(db.from('returns').update(patch).eq('id', rid));

    if (body.refund_to_credit && nextStatus === 'refunded' && Number(ret.refund_amount || 0) > 0 && ret.customer_email) {
      const cust = await mustMaybe<any>(
        db.from('customers').select('id, store_credit').ilike('email', String(ret.customer_email)).maybeSingle()
      );
      if (cust?.id) {
        await db
          .from('customers')
          .update({ store_credit: Number(cust.store_credit || 0) + Number(ret.refund_amount || 0) })
          .eq('id', cust.id);
      }
    }
    await recordAudit(ctx.env, staff, 'update_return', 'return', rid, nextStatus);
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'payments/pending' && method === 'GET') {
    const rawOrders = await safeRows<any>(db.from('orders').select('*').order('id', { ascending: false }).limit(200));
    const orders = rawOrders
      .filter((o) => ['awaiting_verification', 'proof_submitted', 'pending', 'failed'].includes(String(o.payment_status || '').toLowerCase()) && o.payment_method !== 'cod')
      .map((o) => ({
        ...o,
        shipping_address: safeJsonParse<Record<string, any>>(o.shipping_address, {}),
      }));
    const counts = {
      awaitingVerification: orders.filter((o) => ['awaiting_verification', 'proof_submitted'].includes(String(o.payment_status || '').toLowerCase())).length,
      pending: orders.filter((o) => String(o.payment_status || '').toLowerCase() === 'pending').length,
      failed: orders.filter((o) => String(o.payment_status || '').toLowerCase() === 'failed').length,
    };
    return json({ orders, counts }, 200, {}, ctx.request);
  }

  if (parts[0] === 'payments' && parts[1] && parts[2] === 'verify' && method === 'POST') {
    const oid = Number(parts[1]);
    const body = await readJsonBody<{ action?: string; status?: string; approved?: boolean; reason?: string }>(ctx.request);
    const rejected = body.action === 'reject' || body.status === 'rejected' || body.approved === false;
    const patch: Record<string, unknown> = {
      payment_status: rejected ? 'failed' : 'paid',
      updated_at: new Date().toISOString(),
    };
    if (rejected) {
      patch.payment_rejected_reason = String(body.reason || 'Payment could not be verified.');
    } else {
      patch.payment_verified_at = new Date().toISOString();
      patch.payment_rejected_reason = null;
    }
    await mustExec(db.from('orders').update(patch).eq('id', oid));
    await db.from('order_events').insert({
      order_id: oid,
      status: rejected ? 'payment_failed' : 'payment_paid',
      note: rejected
        ? `Payment rejected: ${String(body.reason || 'Payment could not be verified.')}`
        : 'Payment verified and confirmed as Paid.',
    });
    await recordAudit(ctx.env, staff, rejected ? 'reject_payment' : 'verify_payment', 'order', oid);
    return json({ ok: true, payment_status: patch.payment_status }, 200, {}, ctx.request);
  }

  if (parts[0] === 'payments' && parts[1] && parts[2] === 'remind' && method === 'POST') {
    const oid = Number(parts[1]);
    const ord = await mustMaybe<any>(db.from('orders').select('id, order_number, email, total').eq('id', oid).maybeSingle());
    if (!ord) return errorJson('Order not found.', 404, ctx.request);
    await mustExec(db.from('orders').update({ reminder_sent_at: new Date().toISOString() }).eq('id', oid));
    await db.from('email_logs').insert({
      recipient: ord.email || 'customer',
      subject: `Payment Reminder — Order ${ord.order_number}`,
      template: 'payment_reminder',
      body_preview: `Friendly reminder to submit payment receipt for Rs. ${ord.total}.`,
    });
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'customers' && method === 'GET') {
    const [rows, recentOrders] = await Promise.all([
      safeRows<any>(
        db
          .from('customers')
          .select('id, name, email, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at')
          .order('id', { ascending: false })
          .limit(500)
      ),
      safeRows<any>(
        db
          .from('orders')
          .select('id, order_number, customer_id, email, phone, total, shipping_address, created_at')
          .order('id', { ascending: false })
          .limit(500)
      ),
    ]);

    const customers = rows.map((c) => ({ ...c, tags: safeJsonParse<string[]>(c.tags, []) }));
    const seenEmails = new Set(customers.map((c) => String(c.email || '').trim().toLowerCase()).filter(Boolean));
    const seenPhoneTails = new Set(
      customers
        .map((c) => String(c.phone || '').replace(/\D/g, '').slice(-7))
        .filter((t) => t.length === 7)
    );

    // Ensure historical orders placed before customer auto-sync also appear cleanly in Customers
    const virtualByKey = new Map<string, any>();
    for (const o of recentOrders) {
      const addr = safeJsonParse<Record<string, any>>(o.shipping_address, {});
      const em = String(o.email || '').trim().toLowerCase();
      const ph = String(o.phone || addr.phone || '').trim();
      const tail = ph.replace(/\D/g, '').slice(-7);
      if ((em && seenEmails.has(em)) || (tail.length === 7 && seenPhoneTails.has(tail))) {
        continue;
      }
      const key = em && em !== 'guest@outfitsbykd.com' ? `e:${em}` : tail.length === 7 ? `p:${tail}` : `o:${o.id}`;
      const existing = virtualByKey.get(key);
      if (existing) {
        existing.orders_count += 1;
        existing.total_spent += Number(o.total || 0);
      } else {
        virtualByKey.set(key, {
          id: `order-${o.id}`,
          name: String(addr.name || 'Guest Customer'),
          email: em || '—',
          phone: ph || '—',
          accepts_marketing: 0,
          tags: ['order-customer'],
          total_spent: Number(o.total || 0),
          orders_count: 1,
          store_credit: 0,
          created_at: o.created_at,
        });
      }
    }

    return json(
      {
        customers: [...customers, ...Array.from(virtualByKey.values())],
      },
      200,
      {},
      ctx.request
    );
  }

  if (sub === 'gift-cards' && method === 'GET') {
    const giftCards = await safeRows<any>(db.from('gift_cards').select('*').order('id', { ascending: false }).limit(200));
    return json({ giftCards }, 200, {}, ctx.request);
  }

  if (sub === 'gift-cards' && method === 'POST') {
    const body = await readJsonBody<{ balance?: number; code?: string; expires_at?: string }>(ctx.request);
    const balance = Math.max(0, Math.round(Number(body.balance || 0)));
    if (balance <= 0) return errorJson('Gift card balance must be greater than zero.', 400, ctx.request);
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    const rand2 = Math.random().toString(36).slice(2, 6).toUpperCase();
    const code = String(body.code || `KD-${rand}-${rand2}`).trim().toUpperCase();
    const created = await must<any>(
      db
        .from('gift_cards')
        .insert({
          code,
          balance,
          initial_balance: balance,
          expires_at: body.expires_at ? String(body.expires_at) : null,
          is_active: 1,
        })
        .select('*')
        .single()
    );
    await recordAudit(ctx.env, staff, 'issue_gift_card', 'gift_card', created.id, `${code}:${balance}`);
    return json({ ok: true, giftCard: created }, 201, {}, ctx.request);
  }

  if (parts[0] === 'gift-cards' && parts[1] && method === 'DELETE') {
    const gid = Number(parts[1]);
    if (!Number.isFinite(gid) || gid <= 0) {
      return errorJson('Invalid gift card id.', 400, ctx.request);
    }
    const existingCard = await mustMaybe<any>(
      db.from('gift_cards').select('id, code').eq('id', gid).maybeSingle()
    );
    if (!existingCard) {
      return errorJson('Gift card not found.', 404, ctx.request);
    }
    await mustExec(db.from('gift_cards').delete().eq('id', gid));
    await recordAudit(ctx.env, staff, 'delete_gift_card', 'gift_card', gid, String(existingCard.code || gid));
    return json({ ok: true, deletedId: gid }, 200, {}, ctx.request);
  }

  // --- Homepage Sections / Announcement / Theme / Menus / Content ---
  if (sub === 'homepage-sections' && method === 'PUT') {
    const body = await readJsonBody<{ sections?: any[] }>(ctx.request);
    const incoming = Array.isArray(body.sections) ? body.sections : [];
    const now = new Date().toISOString();

    const existingRows = await safeRows<any>(
      db.from('homepage_sections').select('id, type').order('position', { ascending: true }).order('id', { ascending: true })
    );
    const existingPublic = existingRows.filter((r) => !INTERNAL_SECTION_TYPES.has(String(r.type || '')));

    const keptIds = new Set<number>();
    const updateRows: Record<string, any>[] = [];
    const insertRows: Record<string, any>[] = [];
    for (let i = 0; i < incoming.length; i++) {
      const s = incoming[i];
      if (!s || typeof s !== 'object') continue;
      const sectionType = String(s.type || '').trim();
      if (!sectionType || INTERNAL_SECTION_TYPES.has(sectionType)) continue;

      const contentObj = typeof s.content === 'string' ? safeJsonParse<Record<string, any>>(s.content, {}) : (s.content || {});
      const serializedContent = JSON.stringify(contentObj);
      const payload = {
        type: sectionType,
        title: String(s.title ?? ''),
        subtitle: String(s.subtitle ?? ''),
        content: serializedContent,
        position: i,
        is_visible: s.is_visible ? 1 : 0,
        updated_at: now,
      };

      let targetId: number | null = null;
      const rawId = Number(s.id);
      if (Number.isFinite(rawId) && rawId > 0 && !keptIds.has(rawId) && existingPublic.some((r) => Number(r.id) === rawId)) {
        targetId = rawId;
      } else {
        const byType = existingPublic.find((r) => String(r.type || '') === sectionType && !keptIds.has(Number(r.id)));
        if (byType?.id) targetId = Number(byType.id);
      }

      if (targetId !== null) {
        keptIds.add(targetId);
        updateRows.push({ id: targetId, ...payload });
      } else {
        insertRows.push(payload);
      }
    }

    const [updatedRows, insertedRows] = await Promise.all([
      updateRows.length > 0
        ? must<any[]>(db.from('homepage_sections').upsert(updateRows, { onConflict: 'id' }).select('*'))
        : Promise.resolve([]),
      insertRows.length > 0
        ? must<any[]>(db.from('homepage_sections').insert(insertRows).select('*'))
        : Promise.resolve([]),
    ]);

    for (const r of insertedRows) {
      if (r?.id) keptIds.add(Number(r.id));
    }

    // Remove obsolete duplicate public rows so old saved sections can never override new theme changes
    const obsoleteIds = keptIds.size > 0
      ? existingPublic
          .map((r) => Number(r.id))
          .filter((id) => Number.isFinite(id) && id > 0 && !keptIds.has(id))
      : [];

    await Promise.all([
      obsoleteIds.length > 0 ? db.from('homepage_sections').delete().in('id', obsoleteIds) : Promise.resolve(),
      recordAudit(ctx.env, staff, 'update_homepage_sections', 'homepage', 'all'),
    ]);

    const savedSections = [...updatedRows, ...insertedRows]
      .filter((r: any) => !INTERNAL_SECTION_TYPES.has(String(r.type || '')))
      .sort((a: any, b: any) => {
        const pa = Number(a.position ?? 0);
        const pb = Number(b.position ?? 0);
        if (pa !== pb) return pa - pb;
        return Number(a.id ?? 0) - Number(b.id ?? 0);
      })
      .map((s: any) => ({
        ...s,
        content: safeJsonParse<Record<string, any>>(s.content, {}),
      }));

    return json({ ok: true, sections: savedSections }, 200, {}, ctx.request);
  }

  if (sub === 'announcement-bar' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody<{ messages?: string[]; config?: Record<string, unknown> }>(ctx.request);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (Array.isArray(body.messages)) {
      patch.announcement_messages = JSON.stringify(body.messages.map((m) => String(m || '').trim()).filter(Boolean));
    }
    if (body.config && typeof body.config === 'object') {
      patch.announcement_config = JSON.stringify(body.config);
    }
    await upsertSiteSettings(db, patch);
    const latest = await getAllSettings(ctx.env);
    await recordAudit(ctx.env, staff, 'update_announcement_bar', 'site_settings', '1');
    return json(
      {
        ok: true,
        announcementMessages: Array.isArray(latest.announcement_messages)
          ? latest.announcement_messages
          : SEED_SETTINGS.announcement_messages,
        announcementConfig: latest.announcement_config || SEED_SETTINGS.announcement_config,
      },
      200,
      {},
      ctx.request
    );
  }

  if (sub === 'theme-background' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody<Record<string, unknown>>(ctx.request);
    const allowed: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const k of ['bg_image', 'bg_color', 'primary_color', 'secondary_color']) {
      if (body[k] !== undefined) allowed[k] = String(body[k] ?? '');
    }
    await upsertSiteSettings(db, allowed);
    await recordAudit(ctx.env, staff, 'update_theme_background', 'site_settings', '1');
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'navy-theme' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody<{ enabled?: unknown; navy_theme_enabled?: unknown }>(ctx.request);
    const rawVal = body.enabled !== undefined ? body.enabled : body.navy_theme_enabled;
    if (typeof rawVal !== 'boolean') {
      return errorJson('Expected a boolean value for enabled.', 400, ctx.request);
    }
    const { error: upsertErr } = await db
      .from('site_settings')
      .upsert(
        {
          id: 1,
          navy_theme_enabled: rawVal,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    if (upsertErr) {
      const msg = String(upsertErr.message || '');
      if (/navy_theme_enabled/i.test(msg) && /(column|schema cache|does not exist)/i.test(msg)) {
        return errorJson(
          'Database column navy_theme_enabled is missing. Run supabase_navy_theme_migration.sql in Supabase SQL Editor first.',
          400,
          ctx.request
        );
      }
      return errorJson(msg || 'Failed to save Navy Premium Design setting.', 500, ctx.request);
    }
    await recordAudit(ctx.env, staff, 'update_navy_theme', 'site_settings', '1');
    return json({ ok: true, navy_theme_enabled: rawVal }, 200, {}, ctx.request);
  }

  if (sub === 'typography' && method === 'GET') {
    const typography = await loadTypographyConfig(ctx.env);
    return json({ ok: true, typography }, 200, {}, ctx.request);
  }

  if (sub === 'typography' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody<Record<string, unknown>>(ctx.request);
    const payload = body?.typography && typeof body.typography === 'object' ? body.typography : body;
    const typography = await saveTypographyConfig(ctx.env, payload);
    await recordAudit(ctx.env, staff, 'update_typography', 'site_settings', 'typography_config');
    return json({ ok: true, typography }, 200, {}, ctx.request);
  }

  if (parts[0] === 'menus' && parts[1] && parts[2] === 'items' && method === 'PUT') {
    const menuId = Number(parts[1]);
    if (!Number.isFinite(menuId) || menuId <= 0) {
      return errorJson('Invalid menu ID.', 400, ctx.request);
    }
    const body = await readJsonBody<{ items?: any[] }>(ctx.request);
    const items = Array.isArray(body.items) ? body.items : [];
    await mustExec(db.from('menu_items').delete().eq('menu_id', menuId));
    let insertedItems: any[] = [];
    if (items.length > 0) {
      insertedItems = await must<any[]>(
        db
          .from('menu_items')
          .insert(
            items.map((it: any, idx: number) => ({
              menu_id: menuId,
              label: String(it.label || 'Link'),
              url: String(it.url || '/'),
              position: idx,
              is_visible: it.is_visible === 0 ? 0 : 1,
            }))
          )
          .select('*')
      );
    }
    return json({ ok: true, menuId, items: insertedItems }, 200, {}, ctx.request);
  }

  if (sub === 'content' && method === 'GET') {
    let [sections, siteSettingRows, blogPosts, menus, menuItems, pages] = await Promise.all([
      safeRows<any>(db.from('homepage_sections').select('*').order('position', { ascending: true }).order('id', { ascending: true })),
      safeRows<any>(db.from('site_settings').select('*').eq('id', 1).limit(1)),
      safeRows<any>(db.from('blog_posts').select('*').order('id', { ascending: false })),
      safeRows<any>(db.from('menus').select('*').order('id', { ascending: true })),
      safeRows<any>(db.from('menu_items').select('*').order('position', { ascending: true }).order('id', { ascending: true })),
      safeRows<any>(db.from('pages').select('*').order('id', { ascending: true })),
    ]);

    const rawSite = siteSettingRows[0] || {};
    let typoRaw: Record<string, any> | null = null;
    let typoBestId = -1;
    for (const row of sections) {
      if (String(row?.type || '') !== 'typography_config') continue;
      if (Number(row?.id || 0) > typoBestId) {
        typoBestId = Number(row.id || 0);
        typoRaw = safeJsonParse<Record<string, any>>(row.content, {});
      }
    }
    const siteRow: Record<string, any> = {
      ...rawSite,
      announcement_messages: safeJsonParse<string[]>(rawSite.announcement_messages, []),
      announcement_config: safeJsonParse<Record<string, any>>(rawSite.announcement_config, {
        enabled: true,
        bg_color: '#18181B',
        text_color: '#FAF9F6',
      }),
      typography: typoRaw
        ? normalizeTypography(typoRaw)
        : {
            ...DEFAULT_TYPOGRAPHY,
            heading: { ...DEFAULT_TYPOGRAPHY.heading },
            subheading: { ...DEFAULT_TYPOGRAPHY.subheading },
            primary: { ...DEFAULT_TYPOGRAPHY.primary },
          },
    };

    // Ensure footer_shop and footer_help menus exist so Footer Links editor always saves to PostgreSQL
    const ensureMenu = async (
      canonicalHandle: string,
      aliases: string[],
      title: string,
      seedItems: Array<{ label: string; url: string }>
    ) => {
      const aliasSet = new Set(aliases.map((a) => a.toLowerCase()));
      const existing = menus.find((m: any) => aliasSet.has(String(m.handle || '').toLowerCase()));
      if (existing) return;
      try {
        const created = await must<any[]>(
          db.from('menus').insert({ handle: canonicalHandle, title }).select('*')
        );
        const menuRow = created[0];
        if (menuRow?.id) {
          menus = [...menus, menuRow];
          if (seedItems.length > 0) {
            const insItems = await must<any[]>(
              db
                .from('menu_items')
                .insert(
                  seedItems.map((it, idx) => ({
                    menu_id: menuRow.id,
                    label: it.label,
                    url: it.url,
                    position: idx,
                    is_visible: 1,
                  }))
                )
                .select('*')
            );
            menuItems = [...menuItems, ...insItems];
          }
        }
      } catch {
        // Non-fatal menu bootstrap fallback
      }
    };

    await ensureMenu('footer_shop', ['footer_shop', 'footer-shop'], 'Footer Shop Links', SEED_MENUS.footerShop);
    await ensureMenu('footer_help', ['footer_help', 'footer-help'], 'Footer Help Links', SEED_MENUS.footerHelp);

    const publicSections = sections.filter((s: any) => !INTERNAL_SECTION_TYPES.has(String(s.type || '')));
    const formattedSections = (publicSections.length > 0 ? publicSections : SEED_HOMEPAGE_SECTIONS).map((s: any) => ({
      ...s,
      content: safeJsonParse<Record<string, any>>(s.content, {}),
    }));
    const announcementMessages = Array.isArray(siteRow.announcement_messages)
      ? siteRow.announcement_messages
      : SEED_SETTINGS.announcement_messages;
    const announcementConfig = siteRow.announcement_config || SEED_SETTINGS.announcement_config;
    return json(
      {
        sections: formattedSections,
        homepageSections: formattedSections,
        announcementMessages,
        announcementConfig,
        announcementBar: { messages: announcementMessages, config: announcementConfig },
        bgImage: siteRow.bg_image || '',
        typography: siteRow.typography || SEED_SETTINGS.typography,
        blogPosts,
        menus,
        menuItems,
        pages,
      },
      200,
      {},
      ctx.request
    );
  }

  // --- Settings (site_settings + shippingZones + safe staff + auditLogs + demoOrders) ---
  if (sub === 'settings' && method === 'GET') {
    const [settingsRow, shippingZones, staffRows, auditLogs, customerRows, demoOrders] = await Promise.all([
      getAllSettings(ctx.env),
      safeRows<any>(db.from('shipping_zones').select('*').order('id', { ascending: true })),
      safeRows<any>(db.from('staff_users').select('id, name, email, role, is_active, created_at').order('id', { ascending: true })),
      safeRows<any>(db.from('audit_logs').select('*').order('id', { ascending: false }).limit(80)),
      safeRows<any>(
        db
          .from('customers')
          .select('id, name, email, phone, orders_count, total_spent, tags, created_at, updated_at')
          .order('updated_at', { ascending: false })
          .limit(100)
      ),
      findDemoOrders(db).catch(() => []),
    ]);
    const customerLoginLogs = auditLogs
      .filter((l: any) => l.entity_type === 'customer_login')
      .slice(0, 40)
      .map((l: any) => {
        const meta = safeJsonParse<Record<string, any>>(l.details, {});
        return {
          id: l.id,
          action: l.action,
          email: meta.email || l.staff_email,
          name: meta.name || '',
          method: meta.method || 'Email',
          created_at: l.created_at,
        };
      });
    const customerAccounts = customerRows.filter(
      (c: any) => c.email && !String(c.email).endsWith('@outfitsbykd.local')
    );
    return json(
      {
        settings: { ...SEED_SETTINGS, ...settingsRow },
        shippingZones,
        staff: staffRows,
        auditLogs: auditLogs.filter((l: any) => l.entity_type !== 'visitor').slice(0, 50),
        customerAccounts,
        customerLoginLogs,
        demoOrders,
        demoOrdersCount: demoOrders.length,
      },
      200,
      {},
      ctx.request
    );
  }

  if (sub === 'settings' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody<Record<string, unknown>>(ctx.request);
    const patch = buildSiteSettingsPatch(body);
    await upsertSiteSettings(db, patch);
    if (body.footer_logo_url !== undefined || body.footer_logo_text !== undefined) {
      await saveFooterBrandMeta(ctx.env, {
        footer_logo_url: body.footer_logo_url !== undefined ? String(body.footer_logo_url ?? '') : undefined,
        footer_logo_text: body.footer_logo_text !== undefined ? String(body.footer_logo_text ?? '') : undefined,
      });
    }
    if (body.typography && typeof body.typography === 'object') {
      await saveTypographyConfig(ctx.env, body.typography);
    }
    const freshSettings = await getAllSettings(ctx.env);
    await recordAudit(ctx.env, staff, 'update_settings', 'site_settings', '1');
    return json({ ok: true, settings: { ...SEED_SETTINGS, ...freshSettings } }, 200, {}, ctx.request);
  }

  // --- Blog ---
  if (sub === 'blog' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const title = String(body.title || '').trim();
    if (!title) return errorJson('Article title is required.', 400, ctx.request);
    const ins = await must<any[]>(
      db
        .from('blog_posts')
        .insert({
          title,
          slug: `${slugify(body.slug || title)}-${Date.now().toString().slice(-3)}`,
          excerpt: String(body.excerpt || ''),
          content: String(body.content || ''),
          cover_image: String(body.cover_image || ''),
          author: String(body.author || staff.name || 'Outfits By KD Editorial'),
          published_at: new Date().toISOString(),
        })
        .select('*')
    );
    return json({ ok: true, post: ins[0] }, 201, {}, ctx.request);
  }

  // --- Discounts ---
  if (sub === 'discounts' && method === 'GET') {
    const rows = await safeRows<any>(db.from('discounts').select('*').order('id', { ascending: false }));
    return json({ discounts: rows }, 200, {}, ctx.request);
  }
  if (sub === 'discounts' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const code = String(body.code || '').trim().toUpperCase();
    const type = ALLOWED_DISCOUNT_TYPES.has(String(body.type || '')) ? String(body.type) : 'percentage';
    if (!code) return errorJson('Discount code is required.', 400, ctx.request);
    const existing = await mustMaybe<any>(db.from('discounts').select('id').ilike('code', code).maybeSingle());
    if (existing?.id) return errorJson(`Discount code "${code}" already exists.`, 409, ctx.request);
    const usageLimit =
      body.usage_limit !== undefined && body.usage_limit !== '' && body.usage_limit !== null
        ? Math.max(1, Math.round(Number(body.usage_limit)))
        : 1;
    const ins = await must<any[]>(
      db
        .from('discounts')
        .insert({
          code,
          type,
          value: Math.max(0, Math.round(Number(body.value || 0))),
          min_order: Math.max(0, Math.round(Number(body.min_order || 0))),
          usage_limit: usageLimit,
          per_customer_limit: 1,
          applies_to: String(body.applies_to || 'all'),
          is_active: body.is_active === false || body.is_active === 0 ? 0 : 1,
        })
        .select('*')
    );
    return json({ ok: true, discount: ins[0] }, 201, {}, ctx.request);
  }
  if (parts[0] === 'discounts' && parts[1]) {
    const did = Number(parts[1]);
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBody<any>(ctx.request);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.is_active !== undefined) patch.is_active = body.is_active ? 1 : 0;
      if (body.value !== undefined) patch.value = Math.max(0, Math.round(Number(body.value || 0)));
      if (body.min_order !== undefined) patch.min_order = Math.max(0, Math.round(Number(body.min_order || 0)));
      if (body.usage_limit !== undefined) patch.usage_limit = body.usage_limit ? Number(body.usage_limit) : null;
      await mustExec(db.from('discounts').update(patch).eq('id', did));
      return json({ ok: true }, 200, {}, ctx.request);
    }
    if (method === 'DELETE') {
      await mustExec(db.from('discounts').delete().eq('id', did));
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Reviews ---
  if (sub === 'reviews' && method === 'GET') {
    const [rows, prods] = await Promise.all([
      safeRows<any>(db.from('reviews').select('*').order('id', { ascending: false })),
      safeRows<any>(db.from('products').select('id, title')),
    ]);
    const titleById = new Map<number, string>(prods.map((p: any) => [Number(p.id), String(p.title || '')]));
    return json(
      {
        reviews: rows.map((r) => ({
          ...r,
          photos: safeJsonParse<string[]>(r.photos, []),
          product_title: titleById.get(Number(r.product_id)) || `Product #${r.product_id}`,
        })),
      },
      200,
      {},
      ctx.request
    );
  }
  if (parts[0] === 'reviews' && parts[1] && method === 'PATCH') {
    const rid = Number(parts[1]);
    const body = await readJsonBody<{ status?: string; reply?: string }>(ctx.request);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.status !== undefined && ALLOWED_REVIEW_STATUSES.has(String(body.status))) {
      patch.status = String(body.status);
    }
    if (body.reply !== undefined) patch.reply = String(body.reply || '');
    await mustExec(db.from('reviews').update(patch).eq('id', rid));
    return json({ ok: true }, 200, {}, ctx.request);
  }
  if (parts[0] === 'reviews' && parts[1] && method === 'DELETE') {
    const rid = Number(parts[1]);
    await mustExec(db.from('reviews').delete().eq('id', rid));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Marketing ---
  if (sub === 'marketing' && method === 'GET') {
    const [abandonedRaw, subscribers, emailLogs, backInStock, recentOrders, visitLogs] = await Promise.all([
      safeRows<any>(db.from('abandoned_carts').select('*').order('id', { ascending: false }).limit(60)),
      safeRows<any>(db.from('newsletter_subscribers').select('*').order('id', { ascending: false }).limit(100)),
      safeRows<any>(db.from('email_logs').select('*').order('id', { ascending: false }).limit(60)),
      safeRows<any>(db.from('back_in_stock_requests').select('*').order('id', { ascending: false }).limit(60)),
      safeRows<any>(db.from('orders').select('*').order('id', { ascending: false }).limit(150)),
      safeRows<any>(db.from('audit_logs').select('*').eq('entity_type', 'visitor').order('id', { ascending: false }).limit(80)),
    ]);

    const abandonedCarts = abandonedRaw.map((c: any) => {
      const items = safeJsonParse<any[]>(c.items, []);
      const computedSub = items.reduce(
        (sum, it) => sum + Math.max(0, Number(it?.price || 0)) * Math.max(1, Number(it?.quantity || 1)),
        0
      );
      return {
        ...c,
        items,
        subtotal: Math.max(Number(c.subtotal || 0), Math.round(computedSub)),
      };
    });

    const unpaidOrders = recentOrders
      .filter((o: any) => {
        const orderSt = String(o.order_status || '').toLowerCase();
        const paySt = String(o.payment_status || 'pending').toLowerCase();
        const method = String(o.payment_method || '').toLowerCase();
        if (orderSt === 'cancelled' || orderSt === 'refunded') return false;
        if (paySt === 'paid' || paySt === 'refunded') return false;
        if (method === 'cod' && orderSt === 'delivered') return false;
        return paySt === 'pending' || paySt === 'awaiting_verification' || paySt === 'failed' || !paySt;
      })
      .map((o: any) => {
        const addr = safeJsonParse<Record<string, any>>(o.shipping_address, {});
        const cleanEmail =
          o.email && !String(o.email).endsWith('@outfitsbykd.local') ? String(o.email) : '';
        return {
          id: o.id,
          order_number: o.order_number,
          name: addr.name || o.customer_name || 'Customer',
          phone: o.phone || addr.phone || '',
          email: cleanEmail,
          city: addr.city || '',
          address: addr.address_line || addr.address || '',
          total: Number(o.total || 0),
          payment_method: o.payment_method || '',
          payment_status: o.payment_status || 'pending',
          order_status: o.order_status || 'placed',
          created_at: o.created_at,
        };
      });

    const visitors = visitLogs.map((v: any) => {
      const meta = safeJsonParse<Record<string, any>>(v.details, {});
      return {
        id: v.id,
        path: meta.path || v.entity_id || '/',
        device: meta.device || 'Web',
        referrer: meta.referrer || '',
        name: meta.name || 'Guest Visitor',
        email: meta.email || (v.staff_email !== 'visitor' ? v.staff_email : ''),
        visited_at: v.created_at,
      };
    });

    return json(
      {
        unpaidOrders,
        abandonedCarts,
        abandonedCheckouts: abandonedCarts,
        visitors,
        subscribers,
        emailLogs,
        backInStock,
      },
      200,
      {},
      ctx.request
    );
  }

  if (parts[0] === 'marketing' && parts[1] === 'recover' && parts[2] && method === 'POST') {
    const cid = Number(parts[2]);
    const cart = await mustMaybe<any>(db.from('abandoned_carts').select('*').eq('id', cid).maybeSingle());
    if (!cart) return errorJson('Abandoned cart not found.', 404, ctx.request);
    await mustExec(
      db
        .from('abandoned_carts')
        .update({ reminders_sent: Number(cart.reminders_sent || 0) + 1, updated_at: new Date().toISOString() })
        .eq('id', cid)
    );
    await db.from('email_logs').insert({
      recipient: cart.email || cart.phone || 'guest',
      subject: 'Your Outfits By KD bag is still waiting',
      template: 'abandoned_cart_recovery',
      body_preview: `Cart subtotal Rs. ${cart.subtotal || 0}`,
    });
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Shipping Zones ---
  if (sub === 'shipping-zones' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const city = String(body.city || body.name || '').trim();
    if (!city) return errorJson('City name is required.', 400, ctx.request);
    const ins = await must<any[]>(
      db
        .from('shipping_zones')
        .insert({
          name: String(body.name || city),
          city,
          province: String(body.province || 'Punjab'),
          base_rate: Math.max(0, Math.round(Number(body.base_rate ?? body.flat_rate ?? 250))),
          rate_per_kg: Math.max(0, Math.round(Number(body.rate_per_kg || 0))),
          free_shipping_above: Math.max(0, Math.round(Number(body.free_shipping_above ?? body.free_above ?? 5000))),
          estimated_days: String(body.estimated_days || '2-4 business days'),
          is_active: 1,
        })
        .select('*')
    );
    return json({ ok: true, zone: ins[0] }, 201, {}, ctx.request);
  }

  if (parts[0] === 'shipping-zones' && parts[1] && method === 'DELETE') {
    const zid = Number(parts[1]);
    await mustExec(db.from('shipping_zones').delete().eq('id', zid));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Inventory (ONLY real, non-deleted uploaded products) ---
  if (sub === 'inventory/cleanup-orphans' && method === 'DELETE') {
    const [variants, activeProds] = await Promise.all([
      safeRows<any>(db.from('product_variants').select('id, product_id')),
      safeRows<any>(db.from('products').select('id').is('deleted_at', null)),
    ]);
    const validIds = new Set<number>(activeProds.map((p: any) => Number(p.id)));
    const orphanVariantIds = variants
      .filter((v: any) => !validIds.has(Number(v.product_id)))
      .map((v: any) => Number(v.id))
      .filter((id: number) => id > 0);
    if (orphanVariantIds.length > 0) {
      await db.from('product_variants').delete().in('id', orphanVariantIds);
      await db.from('stock_history').delete().in('variant_id', orphanVariantIds);
    }
    return json({ ok: true, removed: orphanVariantIds.length }, 200, {}, ctx.request);
  }

  if (sub === 'inventory' && method === 'GET') {
    const [variants, prods, histRows] = await Promise.all([
      safeRows<any>(db.from('product_variants').select('*').order('id', { ascending: true }).limit(500)),
      safeRows<any>(db.from('products').select('id, title, status, deleted_at').is('deleted_at', null)),
      safeRows<any>(db.from('stock_history').select('*').order('id', { ascending: false }).limit(80)),
    ]);
    const titleById = new Map<number, string>(prods.map((p: any) => [Number(p.id), String(p.title || '')]));
    const realVariants = variants.filter((v: any) => titleById.has(Number(v.product_id)));
    const orphanCount = variants.length - realVariants.length;
    const skuByVar = new Map<number, string>(realVariants.map((v: any) => [Number(v.id), String(v.sku || '')]));
    const realHistory = histRows.filter((h: any) => titleById.has(Number(h.product_id)));
    return json(
      {
        items: realVariants.map((v) => ({
          ...v,
          product_title: titleById.get(Number(v.product_id)) || `Product #${v.product_id}`,
        })),
        history: realHistory.map((h) => ({
          ...h,
          product_title: titleById.get(Number(h.product_id)) || `Product #${h.product_id}`,
          sku: skuByVar.get(Number(h.variant_id)) || `#${h.variant_id}`,
        })),
        orphanCount,
      },
      200,
      {},
      ctx.request
    );
  }
  if (parts[0] === 'inventory' && parts[1] && method === 'PATCH') {
    const vid = Number(parts[1]);
    if (!Number.isFinite(vid) || vid <= 0) {
      return errorJson('Invalid inventory variant ID.', 400, ctx.request);
    }
    const body = await readJsonBody<{ stock_quantity?: number; reason?: string }>(ctx.request);
    const nextQty = Math.max(0, Math.round(Number(body.stock_quantity ?? 0)));
    const existing = await mustMaybe<any>(
      db.from('product_variants').select('id, product_id, stock_quantity').eq('id', vid).maybeSingle()
    );
    if (!existing?.id) {
      return errorJson('Variant not found.', 404, ctx.request);
    }
    await mustExec(
      db.from('product_variants').update({ stock_quantity: nextQty, updated_at: new Date().toISOString() }).eq('id', vid)
    );
    // Sync parent products.stock so storefront displays exact updated total stock
    let productStock = nextQty;
    if (Number(existing.product_id) > 0) {
      const siblingVars = await safeRows<any>(
        db.from('product_variants').select('stock_quantity').eq('product_id', existing.product_id)
      );
      productStock = siblingVars.reduce((sum, v) => sum + Math.max(0, Number(v.stock_quantity || 0)), 0);
      await db
        .from('products')
        .update({ stock: productStock, updated_at: new Date().toISOString() })
        .eq('id', existing.product_id);
    }
    await db.from('stock_history').insert({
      variant_id: vid,
      product_id: existing.product_id,
      delta: nextQty - Number(existing.stock_quantity || 0),
      previous_qty: Number(existing.stock_quantity || 0),
      new_qty: nextQty,
      reason: String(body.reason || 'manual_adjustment'),
    });
    return json({ ok: true, id: vid, stock_quantity: nextQty, product_stock: productStock }, 200, {}, ctx.request);
  }

  // --- AI Website Editor Live Routes ---
  if (sub === 'ai/status' && method === 'GET') {
    const configured = isAiConfigured(ctx.env);
    return json(
      {
        ok: true,
        aiConfigured: configured,
        admin: { name: staff.name, email: staff.email, role: staff.role },
        message: configured
          ? 'AI Website Editor is active and ready.'
          : 'Add MY_GEMINI_KEY in Settings > Secrets (or Cloudflare Worker Variables & Secrets) to enable AI Website Editor.',
      },
      200,
      {},
      ctx.request
    );
  }
  if (sub === 'ai/usage' && method === 'GET') {
    const monthKey = new Date().toISOString().slice(0, 7);
    const [aiSettings, logs] = await Promise.all([
      safeRows<any>(db.from('ai_settings').select('*').eq('id', 1).limit(1)),
      safeRows<any>(db.from('ai_usage_logs').select('*').eq('month_key', monthKey)),
    ]);
    const monthlyBudgetUsd = Number(aiSettings[0]?.monthly_budget_usd ?? 5.0);
    const inputTokens = logs.reduce((s, l) => s + Number(l.input_tokens || 0), 0);
    const outputTokens = logs.reduce((s, l) => s + Number(l.output_tokens || 0), 0);
    const spentUsd = logs.reduce((s, l) => s + Number(l.estimated_cost_usd || 0), 0);
    return json(
      {
        month: monthKey,
        requestsCount: logs.length,
        inputTokens,
        outputTokens,
        spentUsd,
        monthlyBudgetUsd,
      },
      200,
      {},
      ctx.request
    );
  }
  if (sub === 'ai/usage/budget' && method === 'POST') {
    if (staff.role !== 'owner' && staff.role !== 'manager') {
      return errorJson('Only owners or managers can update the AI budget.', 403, ctx.request);
    }
    const body = await readJsonBody<{ monthlyBudgetUsd?: number }>(ctx.request);
    const budget = Math.max(0.5, Number(body.monthlyBudgetUsd || 5.0));
    await mustExec(
      db.from('ai_settings').upsert({ id: 1, monthly_budget_usd: budget, updated_by: staff.email, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    );
    return json({ ok: true, monthlyBudgetUsd: budget }, 200, {}, ctx.request);
  }
  if (sub === 'ai/chat' && method === 'POST') {
    const body = await readJsonBody<{ message?: string; recentTurns?: Array<{ role: string; content: string }> }>(ctx.request);
    const result = await handleAiChat(ctx.env, db, staff, body);
    return json(result, 200, {}, ctx.request);
  }
  if (sub === 'ai/confirm' && method === 'POST') {
    const body = await readJsonBody<{ proposalToken?: string; commandText?: string; language?: string; confirmDangerous?: boolean }>(ctx.request);
    const result = await handleAiConfirm(ctx.env, db, staff, body);
    return json(result, 200, {}, ctx.request);
  }
  if (sub === 'ai/cancel' && method === 'POST') {
    const body = await readJsonBody<{ proposalToken?: string; language?: string }>(ctx.request);
    const result = await handleAiCancel(ctx.env, staff, body);
    return json(result, 200, {}, ctx.request);
  }
  if ((sub === 'ai/undo' || (parts[0] === 'ai' && parts[1] === 'rollback')) && method === 'POST') {
    const body = await readJsonBody<{ rollbackToken?: string; language?: string }>(ctx.request);
    const result = await handleAiRollback(ctx.env, db, staff, body);
    return json(result, 200, {}, ctx.request);
  }

  return errorJson(`Admin route not found: ${method} /api/admin/${sub}`, 404, ctx.request);
});
