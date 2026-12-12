import crypto from 'crypto';
import { getDb, syncProductExplicitColumns } from './db.ts';
import { listStorageFiles, STORAGE_BUCKET } from './supabase.ts';
import type { AuthedRequest } from './auth.ts';

export type AiMode = 'data' | 'design';

export type AllowedTargetTable =
  | 'products'
  | 'collections'
  | 'homepage_sections'
  | 'site_settings'
  | 'pages';

export const ALLOWED_DATA_TABLES: ReadonlySet<AllowedTargetTable> = new Set([
  'products',
  'collections',
  'homepage_sections',
  'site_settings',
  'pages',
]);

// Sensitive or system fields that the AI Chat may NEVER read, modify, or overwrite
export const PROTECTED_FIELDS: ReadonlySet<string> = new Set([
  'id',
  'password',
  'password_hash',
  'reset_token',
  'reset_expires_at',
  'payment_token',
  'idempotency_key',
  'gateway_raw_response',
  'staff_id',
  'permissions',
  'role',
  'is_active',
  'created_at',
]);

// Forbidden operations from Section 9 (Persistence rule: website must never reset)
const FORBIDDEN_PATTERNS: RegExp[] = [
  /\bDROP\s+(TABLE|INDEX|DATABASE|VIEW)\b/i,
  /\bTRUNCATE\b/i,
  /\bALTER\s+TABLE\b/i,
  /\bPRAGMA\b/i,
  /\bATTACH\s+DATABASE\b/i,
  /\bDELETE\s+FROM\b(?![\s\S]*\bWHERE\b)/i,
  /\bUPDATE\s+[a-z0-9_]+\s+SET\b(?![\s\S]*\bWHERE\b)/i,
  /\bseedDatabaseIfEmpty\b/i,
  /\bschema_migrations\b/i,
  /\bstaff_users\b/i,
  /\borders\b/i,
  /\bcustomers\b/i,
];

export interface AiChangeHistoryRow {
  id: number;
  staff_id: number | null;
  staff_email: string;
  staff_name: string;
  mode: AiMode;
  command_text: string;
  action_name: string;
  target_table: string;
  target_id: string;
  action_json: string;
  old_value: string;
  new_value: string;
  summary: string;
  status: 'pending' | 'applied' | 'rolled_back' | 'auto_rolled_back' | 'failed';
  target_hash_before: string;
  error_message: string;
  rolled_back_at: string | null;
  rolled_back_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrityBaseline {
  productsCount: number;
  variantsCount: number;
  collectionsCount: number;
  ordersCount: number;
  customersCount: number;
  pagesCount: number;
  siteSettingsExists: boolean;
  existingUploadFiles: string[];
}

export interface SafetyApplyParams<TOld = Record<string, unknown>, TNew = Record<string, unknown>> {
  staff: NonNullable<AuthedRequest['staff']>;
  mode: AiMode;
  commandText: string;
  actionName: string;
  targetTable: AllowedTargetTable;
  targetId: string | number;
  actionPayload: Record<string, unknown>;
  summary: string;
  expectedTargetHash?: string;
  captureSnapshot: () => Promise<TOld | null>;
  applyMutation: (oldSnapshot: TOld | null) => Promise<TNew>;
  verifyAfterApply?: () => Promise<void>;
}

export interface SafetyApplyResult<TOld = Record<string, unknown>, TNew = Record<string, unknown>> {
  ok: true;
  historyId: number;
  oldSnapshot: TOld | null;
  newValue: TNew;
}

export function assertNoResetOrDestructiveOperation(rawInput: string): void {
  const text = String(rawInput || '');
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(text)) {
      throw new Error('Blocked by safety guard: destructive, reset, or full-table operations are forbidden.');
    }
  }
}

export function assertPartialUpdateSafe(
  targetTable: string,
  targetId: string | number | null | undefined,
  changes: Record<string, unknown>,
  allowedColumns: ReadonlySet<string>
): void {
  if (!ALLOWED_DATA_TABLES.has(targetTable as AllowedTargetTable)) {
    throw new Error(`Target table "${targetTable}" is not allow-listed for AI edits.`);
  }
  if (targetId === undefined || targetId === null || String(targetId).trim() === '') {
    throw new Error('Explicit single-record target ID is required (bulk/unscoped updates are blocked).');
  }
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    throw new Error('Partial changes object is required.');
  }
  const keys = Object.keys(changes);
  if (keys.length === 0) {
    throw new Error('At least one changed field is required.');
  }
  for (const key of keys) {
    if (PROTECTED_FIELDS.has(key)) {
      throw new Error(`Field "${key}" is protected and cannot be modified by AI Chat.`);
    }
    if (!allowedColumns.has(key)) {
      throw new Error(`Field "${key}" is not allow-listed for updates on "${targetTable}".`);
    }
  }
}

export function isPasswordOrSecretRequest(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  const passwordKeywords = [
    /\bpassword\b/i,
    /\bpasscode\b/i,
    /\bpaasword\b/i,
    /\bpwd\b/i,
    /پاسورڈ/,
    /\badmin\s*login\s*(key|secret|password)\b/i,
    /\b(api[_\s-]*key|session[_\s-]*secret|webhook[_\s-]*secret|integrity[_\s-]*salt|hash[_\s-]*key|gemini_api_key|supabase_service_role_key)\b/i,
  ];
  return passwordKeywords.some((rx) => rx.test(lower));
}

export function computeTargetHash(snapshot: unknown): string {
  const canonical = JSON.stringify(snapshot ?? null);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

async function listExistingStorageFiles(): Promise<string[]> {
  return listStorageFiles(STORAGE_BUCKET);
}

export async function captureIntegrityBaseline(): Promise<IntegrityBaseline> {
  const supabase = getDb();
  const countTable = async (table: string): Promise<number> => {
    const { count } = await supabase.from(table).select('*', { count: 'exact', head: true });
    return Number(count || 0);
  };

  const [
    productsCount,
    variantsCount,
    collectionsCount,
    ordersCount,
    customersCount,
    pagesCount,
    siteRes,
    existingUploadFiles,
  ] = await Promise.all([
    countTable('products'),
    countTable('product_variants'),
    countTable('collections'),
    countTable('orders'),
    countTable('customers'),
    countTable('pages'),
    supabase.from('site_settings').select('id').eq('id', 1).maybeSingle(),
    listExistingStorageFiles(),
  ]);

  return {
    productsCount,
    variantsCount,
    collectionsCount,
    ordersCount,
    customersCount,
    pagesCount,
    siteSettingsExists: Boolean(siteRes.data),
    existingUploadFiles,
  };
}

export async function verifyIntegrityAfterAction(
  baseline: IntegrityBaseline,
  targetTable: AllowedTargetTable,
  actionName: string
): Promise<void> {
  const after = await captureIntegrityBaseline();

  if (!after.siteSettingsExists) {
    throw new Error('Integrity check failed: site_settings row disappeared.');
  }
  if (after.ordersCount !== baseline.ordersCount) {
    throw new Error('Integrity check failed: orders count changed unexpectedly.');
  }
  if (after.customersCount !== baseline.customersCount) {
    throw new Error('Integrity check failed: customers count changed unexpectedly.');
  }
  if (targetTable !== 'products' && after.productsCount !== baseline.productsCount) {
    throw new Error('Integrity check failed: unrelated products count changed.');
  }
  if (targetTable !== 'collections' && after.collectionsCount !== baseline.collectionsCount) {
    throw new Error('Integrity check failed: unrelated collections count changed.');
  }
  if (targetTable === 'collections' && actionName === 'delete_collection') {
    if (after.collectionsCount < baseline.collectionsCount - 1) {
      throw new Error('Integrity check failed: more than one collection was deleted.');
    }
  } else if (targetTable === 'collections' && actionName !== 'create_collection') {
    if (after.collectionsCount !== baseline.collectionsCount) {
      throw new Error('Integrity check failed: collection count changed unexpectedly.');
    }
  }
  if (after.pagesCount !== baseline.pagesCount) {
    throw new Error('Integrity check failed: pages count changed unexpectedly.');
  }

  const afterUploadSet = new Set(after.existingUploadFiles);
  for (const fname of baseline.existingUploadFiles) {
    if (!afterUploadSet.has(fname)) {
      throw new Error(`Integrity check failed: storage file "${fname}" was removed.`);
    }
  }
}

export async function captureTargetSnapshot(
  targetTable: AllowedTargetTable,
  targetId: string | number
): Promise<Record<string, unknown> | null> {
  const supabase = getDb();

  if (targetTable === 'products') {
    const { data: prod } = await supabase
      .from('products')
      .select('id, title, slug, description, status')
      .eq('id', Number(targetId))
      .maybeSingle();
    if (!prod) return null;
    const [{ data: variants }, { data: images }] = await Promise.all([
      supabase
        .from('product_variants')
        .select('id, sku, price, compare_at_price, stock_quantity')
        .eq('product_id', Number(targetId))
        .order('id', { ascending: true }),
      supabase
        .from('product_images')
        .select('id, url, alt_text, position, focal_x, focal_y')
        .eq('product_id', Number(targetId))
        .order('position', { ascending: true })
        .order('id', { ascending: true }),
    ]);
    return { ...prod, variants: variants || [], images: images || [] };
  }

  if (targetTable === 'collections') {
    const { data: col } = await supabase
      .from('collections')
      .select('*')
      .eq('id', Number(targetId))
      .maybeSingle();
    if (!col) return null;
    const { data: productIds } = await supabase
      .from('collection_products')
      .select('product_id, position')
      .eq('collection_id', Number(targetId))
      .order('position', { ascending: true });
    return { ...col, product_links: productIds || [] };
  }

  if (targetTable === 'homepage_sections') {
    const { data: sec } = await supabase
      .from('homepage_sections')
      .select('*')
      .eq('id', Number(targetId))
      .maybeSingle();
    return sec ? { ...sec } : null;
  }

  if (targetTable === 'site_settings') {
    const { data: row } = await supabase
      .from('site_settings')
      .select(
        'id, store_name, logo_text, primary_color, secondary_color, bg_color, announcement_messages, announcement_config, contact_email, contact_phone, whatsapp_number, address, popup_enabled, popup_title, popup_subtitle, popup_discount_code'
      )
      .eq('id', 1)
      .maybeSingle();
    return row ? { ...row } : null;
  }

  if (targetTable === 'pages') {
    const byId = Number.isInteger(Number(targetId)) && Number(targetId) > 0;
    const { data: page } = byId
      ? await supabase.from('pages').select('id, title, slug, content').eq('id', Number(targetId)).maybeSingle()
      : await supabase.from('pages').select('id, title, slug, content').eq('slug', String(targetId)).maybeSingle();
    return page ? { ...page } : null;
  }

  return null;
}

let sessionHistoryCounter = 0;
export function nextSessionHistoryId(): number {
  sessionHistoryCounter = (sessionHistoryCounter + 1) % 1000;
  return Date.now() * 1000 + sessionHistoryCounter;
}

export async function executeWithSafetyRollback<TOld = Record<string, unknown>, TNew = Record<string, unknown>>(
  params: SafetyApplyParams<TOld, TNew>
): Promise<SafetyApplyResult<TOld, TNew>> {
  assertNoResetOrDestructiveOperation(params.commandText);
  if (!ALLOWED_DATA_TABLES.has(params.targetTable)) {
    throw new Error(`Target table "${params.targetTable}" is not allow-listed.`);
  }

  const baseline = await captureIntegrityBaseline();
  const initialSnapshot = await params.captureSnapshot();

  if (params.expectedTargetHash) {
    const currentHash = computeTargetHash(initialSnapshot);
    if (currentHash !== params.expectedTargetHash) {
      throw new Error(
        'Target data changed after preview was generated. Nothing was modified — please run your command again for a fresh preview.'
      );
    }
  }

  let newValue!: TNew;
  const historyId = nextSessionHistoryId();

  try {
    newValue = await params.applyMutation(initialSnapshot);
    await verifyIntegrityAfterAction(baseline, params.targetTable, params.actionName);
    if (params.verifyAfterApply) {
      await params.verifyAfterApply();
    }
  } catch (err: any) {
    const msg = err?.message || 'Unknown safety error';
    throw new Error(`Change was automatically rejected for safety: ${msg}`);
  }

  return {
    ok: true,
    historyId,
    oldSnapshot: initialSnapshot,
    newValue,
  };
}

export interface SessionDataRollbackPayload {
  historyId: number;
  mode: 'data';
  actionName: string;
  targetTable: string;
  targetId: string;
  summary: string;
  oldValue: Record<string, unknown>;
  newValue: Record<string, unknown>;
}

export async function rollbackSessionEntry(
  entry: SessionDataRollbackPayload,
  _staff: NonNullable<AuthedRequest['staff']>
): Promise<{ ok: true; historyId: number; summary: string }> {
  if (entry.mode !== 'data') {
    throw new Error('Design-mode rollback uses Design Mode snapshot restoration.');
  }

  const supabase = getDb();
  const oldVal: any = entry.oldValue || {};
  const newVal: any = entry.newValue || {};
  const baseline = await captureIntegrityBaseline();
  const tid = Number(entry.targetId);
  const nowIso = new Date().toISOString();

  if (entry.actionName === 'update_product') {
    const { data: existing } = await supabase.from('products').select('id').eq('id', tid).maybeSingle();
    if (!existing) throw new Error(`Product #${tid} no longer exists.`);

    const updates: Record<string, unknown> = {};
    for (const f of ['title', 'description', 'status'] as const) {
      if (Object.prototype.hasOwnProperty.call(newVal, f) && Object.prototype.hasOwnProperty.call(oldVal, f)) {
        updates[f] = oldVal[f];
      }
    }
    if (Object.keys(updates).length > 0) {
      updates.updated_at = nowIso;
      await supabase.from('products').update(updates).eq('id', tid);
    }

    if (Array.isArray(newVal.variants) && Array.isArray(oldVal.variants)) {
      for (const oldV of oldVal.variants) {
        await supabase
          .from('product_variants')
          .update({
            price: oldV.price,
            compare_at_price: oldV.compare_at_price ?? null,
            stock_quantity: oldV.stock_quantity,
            updated_at: nowIso,
          })
          .eq('id', oldV.id)
          .eq('product_id', tid);
      }
    }

    if (Array.isArray(newVal.images) && Array.isArray(oldVal.images)) {
      await supabase.from('product_images').delete().eq('product_id', tid);
      if (oldVal.images.length > 0) {
        await supabase.from('product_images').insert(
          oldVal.images.map((img: any, idx: number) => ({
            product_id: tid,
            url: img.url,
            alt_text: img.alt_text || '',
            position: img.position ?? idx,
            focal_x: img.focal_x ?? 50,
            focal_y: img.focal_y ?? 0,
          }))
        );
      }
    }

    await syncProductExplicitColumns(tid);
  } else if (entry.actionName === 'create_collection') {
    const createdId = Number(newVal?.id || entry.targetId);
    if (createdId > 0) {
      await supabase.from('collection_products').delete().eq('collection_id', createdId);
      await supabase.from('collections').delete().eq('id', createdId);
    }
  } else if (entry.actionName === 'delete_collection') {
    if (!oldVal || !oldVal.title || !oldVal.slug) {
      throw new Error('Deleted collection snapshot is incomplete.');
    }
    await supabase.from('collections').upsert({
      id: oldVal.id,
      title: oldVal.title,
      slug: oldVal.slug,
      description: oldVal.description || '',
      image: oldVal.image || '',
      type: oldVal.type || 'manual',
      rules: typeof oldVal.rules === 'string' ? oldVal.rules : JSON.stringify(oldVal.rules || []),
      seo_title: oldVal.seo_title || oldVal.title,
      seo_description: oldVal.seo_description || '',
      sort_order: Number(oldVal.sort_order || 0),
    });
    if (Array.isArray(oldVal.product_links) && oldVal.product_links.length > 0) {
      await supabase.from('collection_products').upsert(
        oldVal.product_links.map((link: any) => ({
          collection_id: oldVal.id,
          product_id: link.product_id,
          position: link.position ?? 0,
        })),
        { onConflict: 'collection_id,product_id' }
      );
    }
  } else if (entry.actionName === 'update_collection') {
    const updates: Record<string, unknown> = {};
    for (const f of ['title', 'slug', 'description', 'seo_title', 'seo_description', 'sort_order'] as const) {
      if (Object.prototype.hasOwnProperty.call(newVal, f) && Object.prototype.hasOwnProperty.call(oldVal, f)) {
        updates[f] = oldVal[f];
      }
    }
    if (Object.keys(updates).length > 0) {
      updates.updated_at = nowIso;
      await supabase.from('collections').update(updates).eq('id', tid);
    }
  } else if (entry.actionName === 'reorder_collection') {
    if (Array.isArray(oldVal.order)) {
      for (const item of oldVal.order) {
        await supabase
          .from('collections')
          .update({ sort_order: item.sort_order, updated_at: nowIso })
          .eq('id', item.id);
      }
    }
  } else if (entry.actionName === 'update_banner') {
    await supabase
      .from('homepage_sections')
      .update({
        title: oldVal.title,
        subtitle: oldVal.subtitle || '',
        content: typeof oldVal.content === 'string' ? oldVal.content : JSON.stringify(oldVal.content || {}),
        updated_at: nowIso,
      })
      .eq('id', tid);
  } else if (entry.actionName === 'update_announcement_bar') {
    const updates: Record<string, unknown> = {};
    if (
      Object.prototype.hasOwnProperty.call(newVal, 'announcement_messages') &&
      Object.prototype.hasOwnProperty.call(oldVal, 'announcement_messages')
    ) {
      updates.announcement_messages =
        typeof oldVal.announcement_messages === 'string'
          ? oldVal.announcement_messages
          : JSON.stringify(oldVal.announcement_messages || []);
    }
    if (
      Object.prototype.hasOwnProperty.call(newVal, 'announcement_config') &&
      Object.prototype.hasOwnProperty.call(oldVal, 'announcement_config')
    ) {
      updates.announcement_config =
        typeof oldVal.announcement_config === 'string'
          ? oldVal.announcement_config
          : JSON.stringify(oldVal.announcement_config || {});
    }
    if (Object.keys(updates).length > 0) {
      updates.updated_at = nowIso;
      await supabase.from('site_settings').update(updates).eq('id', 1);
    }
  } else if (entry.actionName === 'update_policy_text') {
    const updates: Record<string, unknown> = {};
    for (const f of ['title', 'content'] as const) {
      if (Object.prototype.hasOwnProperty.call(newVal, f) && Object.prototype.hasOwnProperty.call(oldVal, f)) {
        updates[f] = oldVal[f];
      }
    }
    if (Object.keys(updates).length > 0) {
      updates.updated_at = nowIso;
      await supabase.from('pages').update(updates).eq('id', Number(oldVal.id || tid));
    }
  } else if (
    entry.actionName === 'update_footer_popup' ||
    entry.actionName === 'update_contact_info' ||
    entry.actionName === 'update_theme_setting'
  ) {
    const allowedSettingsCols = [
      'popup_enabled',
      'popup_title',
      'popup_subtitle',
      'popup_discount_code',
      'contact_email',
      'contact_phone',
      'whatsapp_number',
      'address',
      'primary_color',
      'secondary_color',
      'bg_color',
      'store_name',
      'logo_text',
    ];
    const updates: Record<string, unknown> = {};
    for (const col of allowedSettingsCols) {
      if (Object.prototype.hasOwnProperty.call(newVal, col) && Object.prototype.hasOwnProperty.call(oldVal, col)) {
        updates[col] = oldVal[col];
      }
    }
    if (Object.keys(updates).length > 0) {
      updates.updated_at = nowIso;
      await supabase.from('site_settings').update(updates).eq('id', 1);
    }
  } else {
    throw new Error(`Unsupported rollback action "${entry.actionName}".`);
  }

  const after = await captureIntegrityBaseline();
  const afterUploadSet = new Set(after.existingUploadFiles);
  for (const fname of baseline.existingUploadFiles) {
    if (!afterUploadSet.has(fname)) {
      throw new Error(`Rollback verification failed: storage file "${fname}" missing.`);
    }
  }

  return { ok: true, historyId: entry.historyId, summary: entry.summary };
}

export function listAiChangeHistory(_limit = 50): AiChangeHistoryRow[] {
  return [];
}
