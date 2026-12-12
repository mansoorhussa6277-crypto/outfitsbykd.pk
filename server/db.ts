import {
  getSupabaseAdmin,
  isSupabaseServerConfigured,
  PROOFS_BUCKET,
  STORAGE_BUCKET,
  SupabaseConfigError,
} from './supabase.ts';

export function getDb() {
  return getSupabaseAdmin();
}

export async function must<T>(
  queryPromise: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>
): Promise<T> {
  const { data, error } = await queryPromise;
  if (error) {
    throw new Error(error.message || 'Supabase database query failed');
  }
  if (data === null || data === undefined) {
    throw new Error('Expected data from Supabase query, got null');
  }
  return data;
}

export async function mustMaybe<T>(
  queryPromise: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>
): Promise<T | null> {
  const { data, error } = await queryPromise;
  if (error) {
    throw new Error(error.message || 'Supabase database query failed');
  }
  return data ?? null;
}

export async function mustExec(
  queryPromise: PromiseLike<{ error: { message: string; code?: string } | null }>
): Promise<void> {
  const { error } = await queryPromise;
  if (error) {
    throw new Error(error.message || 'Supabase database mutation failed');
  }
}

export async function initDatabase(): Promise<{ configured: boolean; schemaReady: boolean }> {
  if (!isSupabaseServerConfigured()) {
    console.warn(
      '[Startup] Supabase env vars not set yet (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY). Server will boot in setup mode.'
    );
    return { configured: false, schemaReady: false };
  }

  const supabase = getSupabaseAdmin();

  // Verify core tables exist (created via supabase_setup.sql)
  const { error: schemaError } = await supabase.from('site_settings').select('id').limit(1);
  if (schemaError) {
    console.warn(
      `[Startup] Supabase connected, but tables are not ready (${schemaError.message}). Run supabase_setup.sql in Supabase SQL Editor.`
    );
    return { configured: true, schemaReady: false };
  }

  // Ensure Storage buckets exist (non-fatal if bucket already created via SQL)
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const names = new Set((buckets || []).map((b) => b.name));
    if (!names.has(STORAGE_BUCKET)) {
      await supabase.storage.createBucket(STORAGE_BUCKET, {
        public: true,
        fileSizeLimit: 10 * 1024 * 1024,
        allowedMimeTypes: ['image/webp', 'image/jpeg', 'image/png', 'image/gif'],
      });
    }
    if (!names.has(PROOFS_BUCKET)) {
      await supabase.storage.createBucket(PROOFS_BUCKET, {
        public: false,
        fileSizeLimit: 5 * 1024 * 1024,
        allowedMimeTypes: ['image/webp', 'image/jpeg', 'image/png'],
      });
    }
  } catch (err) {
    console.warn('[Startup] Storage bucket verification skipped:', err instanceof Error ? err.message : err);
  }

  // Keep AI session history ephemeral across restarts
  try {
    await supabase.from('ai_chat_messages').delete().neq('id', -1);
    await supabase.from('ai_change_history').delete().neq('id', -1);
  } catch {
    // Non-fatal cleanup
  }

  return { configured: true, schemaReady: true };
}

/**
 * Keeps denormalized explicit product columns (name, price, sale_price, sizes, stock,
 * category, front_image, back_image, sort_order) in sync whenever products, variants,
 * images, options, or showcase items are updated.
 */
export async function syncProductExplicitColumns(productId: number): Promise<void> {
  if (!isSupabaseServerConfigured()) return;
  const supabase = getSupabaseAdmin();

  const { data: prod } = await supabase
    .from('products')
    .select('id, title, product_type, back_image, sort_order, show_in_showcase')
    .eq('id', productId)
    .maybeSingle();
  if (!prod) return;

  const [{ data: images }, { data: variants }, { data: options }] = await Promise.all([
    supabase
      .from('product_images')
      .select('url, position')
      .eq('product_id', productId)
      .order('position', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('product_variants')
      .select('price, compare_at_price, stock_quantity, option1')
      .eq('product_id', productId)
      .order('id', { ascending: true }),
    supabase
      .from('product_options')
      .select('id, name')
      .eq('product_id', productId)
      .order('position', { ascending: true }),
  ]);

  const firstVar = variants?.[0];
  let sellingPrice = 0;
  let originalPrice: number | null = null;
  let salePrice: number | null = null;

  if (firstVar) {
    const vPrice = Number(firstVar.price || 0);
    const vComp =
      firstVar.compare_at_price !== null && firstVar.compare_at_price !== undefined
        ? Number(firstVar.compare_at_price)
        : null;
    if (vComp && vComp > vPrice) {
      originalPrice = vComp;
      salePrice = vPrice;
      sellingPrice = vComp;
    } else {
      originalPrice = vPrice;
      sellingPrice = vPrice;
      salePrice = null;
    }
  }
  void originalPrice;

  const totalStock = (variants || []).reduce((sum, v) => sum + Number(v.stock_quantity || 0), 0);

  let sizes: string[] = [];
  const sizeOpt = (options || []).find((o) => String(o.name || '').toLowerCase() === 'size');
  if (sizeOpt) {
    const { data: optVals } = await supabase
      .from('product_option_values')
      .select('value')
      .eq('option_id', sizeOpt.id)
      .order('id', { ascending: true });
    sizes = (optVals || []).map((ov) => String(ov.value)).filter(Boolean);
  }
  if (sizes.length === 0 && variants && variants.length > 0) {
    sizes = Array.from(new Set(variants.map((v) => String(v.option1 || '').trim()).filter(Boolean)));
  }

  const frontImage = images?.[0]?.url || '';
  const backImage = prod.back_image || images?.[1]?.url || '';

  await supabase
    .from('products')
    .update({
      name: prod.title || '',
      category: prod.product_type || 'Apparel',
      price: sellingPrice,
      sale_price: salePrice,
      sizes,
      stock: totalStock,
      front_image: frontImage,
      back_image: backImage,
      updated_at: new Date().toISOString(),
    })
    .eq('id', productId);
}

export { SupabaseConfigError };
