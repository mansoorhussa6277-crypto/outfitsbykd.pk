import { getDb, must, mustMaybe } from './db.ts';
import type { CollectionRule, Product, ProductImage, ProductOption, ProductVariant } from '../src/types/store.ts';

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function hydrateProducts(
  productIds?: number[],
  includeNonActive = false,
  onlyDeleted = false
): Promise<Product[]> {
  if (productIds && productIds.length === 0) return [];

  const supabase = getDb();
  let query = supabase.from('products').select('*');

  if (productIds) {
    query = query.in('id', productIds);
  }
  if (onlyDeleted) {
    query = query.not('deleted_at', 'is', null);
  } else {
    query = query.is('deleted_at', null);
  }
  if (!includeNonActive) {
    query = query.eq('status', 'active');
  }
  if (!productIds) {
    query = query.order('created_at', { ascending: false });
  }

  const baseRows = await must<any[]>(query);
  if (baseRows.length === 0) return [];

  const ids = baseRows.map((r) => Number(r.id));

  const [images, options, variants, approvedReviews, orderItems] = await Promise.all([
    must<ProductImage[]>(
      supabase
        .from('product_images')
        .select('*')
        .in('product_id', ids)
        .order('position', { ascending: true })
        .order('id', { ascending: true })
    ),
    must<any[]>(
      supabase
        .from('product_options')
        .select('*')
        .in('product_id', ids)
        .order('position', { ascending: true })
        .order('id', { ascending: true })
    ),
    must<ProductVariant[]>(
      supabase
        .from('product_variants')
        .select('*')
        .in('product_id', ids)
        .order('id', { ascending: true })
    ),
    must<Array<{ product_id: number; rating: number }>>(
      supabase
        .from('reviews')
        .select('product_id, rating')
        .in('product_id', ids)
        .eq('status', 'approved')
    ),
    must<Array<{ product_id: number; quantity: number; order_id: number }>>(
      supabase
        .from('order_items')
        .select('product_id, quantity, order_id')
        .in('product_id', ids)
    ),
  ]);

  const optIds = options.map((o) => Number(o.id));
  const optionValues = optIds.length
    ? await must<any[]>(
        supabase
          .from('product_option_values')
          .select('*')
          .in('option_id', optIds)
          .order('id', { ascending: true })
      )
    : [];

  // Filter out cancelled orders from sales_count
  const orderIds = Array.from(new Set(orderItems.map((oi) => Number(oi.order_id))));
  const nonCancelledOrders = new Set<number>();
  if (orderIds.length > 0) {
    const ordersRows = await must<Array<{ id: number; order_status: string }>>(
      supabase.from('orders').select('id, order_status').in('id', orderIds)
    );
    for (const o of ordersRows) {
      if (o.order_status !== 'cancelled') nonCancelledOrders.add(Number(o.id));
    }
  }

  const imagesMap = new Map<number, ProductImage[]>();
  images.forEach((img) => {
    const pid = Number(img.product_id);
    const list = imagesMap.get(pid) || [];
    list.push({
      ...img,
      focal_x: img.focal_x ?? 50,
      focal_y: img.focal_y ?? 0,
    });
    imagesMap.set(pid, list);
  });

  const optValMap = new Map<number, string[]>();
  optionValues.forEach((v) => {
    const oid = Number(v.option_id);
    const list = optValMap.get(oid) || [];
    list.push(v.value);
    optValMap.set(oid, list);
  });

  const optionsMap = new Map<number, ProductOption[]>();
  options.forEach((o) => {
    const pid = Number(o.product_id);
    const list = optionsMap.get(pid) || [];
    list.push({
      id: Number(o.id),
      product_id: pid,
      name: o.name,
      position: o.position,
      values: optValMap.get(Number(o.id)) || [],
    });
    optionsMap.set(pid, list);
  });

  const variantsMap = new Map<number, ProductVariant[]>();
  variants.forEach((v) => {
    const pid = Number(v.product_id);
    const list = variantsMap.get(pid) || [];
    list.push(v);
    variantsMap.set(pid, list);
  });

  const reviewAgg = new Map<number, { sum: number; count: number }>();
  for (const r of approvedReviews) {
    const pid = Number(r.product_id);
    const cur = reviewAgg.get(pid) || { sum: 0, count: 0 };
    cur.sum += Number(r.rating || 0);
    cur.count += 1;
    reviewAgg.set(pid, cur);
  }

  const salesMap = new Map<number, number>();
  for (const oi of orderItems) {
    if (!nonCancelledOrders.has(Number(oi.order_id))) continue;
    const pid = Number(oi.product_id);
    salesMap.set(pid, (salesMap.get(pid) || 0) + Number(oi.quantity || 0));
  }

  return baseRows.map((row) => {
    const pid = Number(row.id);
    const rev = reviewAgg.get(pid);
    return {
      id: pid,
      title: row.title,
      slug: row.slug,
      description: row.description || '',
      vendor: row.vendor || 'Outfits By KD',
      product_type: row.product_type || 'Apparel',
      tags: safeJsonParse(row.tags, []),
      status: row.status,
      seo_title: row.seo_title,
      seo_description: row.seo_description,
      is_featured: Number(row.is_featured || 0),
      is_new: Number(row.is_new || 0),
      sale_ends_at: row.sale_ends_at,
      fit_note: row.fit_note || '',
      care_instructions: row.care_instructions || '',
      image_fit: row.image_fit === 'contain' ? 'contain' : 'cover',
      fabric: row.fabric || '',
      colors: safeJsonParse(row.colors, []),
      back_image: row.back_image || '',
      show_in_showcase: row.show_in_showcase ? 1 : 0,
      deleted_at: row.deleted_at || null,
      created_at: String(row.created_at || new Date().toISOString()),
      updated_at: String(row.updated_at || new Date().toISOString()),
      images: imagesMap.get(pid) || [],
      options: optionsMap.get(pid) || [],
      variants: variantsMap.get(pid) || [],
      avg_rating: rev && rev.count > 0 ? Number((rev.sum / rev.count).toFixed(1)) : 0,
      review_count: rev?.count ?? 0,
      sales_count: salesMap.get(pid) ?? 0,
    };
  });
}

export function matchesCollectionRules(product: Product, rules: CollectionRule[]): boolean {
  if (!rules || rules.length === 0) return true;
  const minPrice = product.variants.length ? Math.min(...product.variants.map((v) => v.price)) : 0;
  return rules.every((rule) => {
    const val = rule.value;
    switch (rule.field) {
      case 'price': {
        const num = Number(val);
        if (rule.operator === 'lt') return minPrice < num;
        if (rule.operator === 'gt') return minPrice > num;
        return minPrice === num;
      }
      case 'tag': {
        const needle = String(val).toLowerCase();
        return product.tags.some((t) => t.toLowerCase().includes(needle));
      }
      case 'vendor': {
        return product.vendor.toLowerCase() === String(val).toLowerCase();
      }
      case 'product_type': {
        return product.product_type.toLowerCase() === String(val).toLowerCase();
      }
      case 'is_featured': {
        return product.is_featured === Number(val);
      }
      case 'is_new': {
        return product.is_new === Number(val);
      }
      default:
        return true;
    }
  });
}

export async function getCollectionProducts(
  collectionSlug: string
): Promise<{ collection: any; products: Product[] } | null> {
  const supabase = getDb();
  const col = await mustMaybe<any>(supabase.from('collections').select('*').eq('slug', collectionSlug).maybeSingle());
  if (!col) return null;

  let products: Product[] = [];
  if (col.type === 'automatic') {
    const allActive = await hydrateProducts();
    const rules = safeJsonParse<CollectionRule[]>(col.rules, []);
    products = allActive.filter((p) => matchesCollectionRules(p, rules));
  } else {
    const rows = await must<Array<{ product_id: number }>>(
      supabase
        .from('collection_products')
        .select('product_id')
        .eq('collection_id', col.id)
        .order('position', { ascending: true })
    );
    const ids = rows.map((r) => Number(r.product_id));
    const hydrated = await hydrateProducts(ids);
    const orderMap = new Map(ids.map((id, idx) => [id, idx]));
    products = hydrated.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
  }

  return {
    collection: {
      ...col,
      rules: safeJsonParse<CollectionRule[]>(col.rules, []),
    },
    products,
  };
}

export function calculateDiscountAmount(
  discountRow: any,
  subtotal: number,
  items: Array<{ price: number; quantity: number }>,
  shippingTotal: number
): { valid: boolean; discountAmount: number; freeShipping: boolean; message?: string } {
  if (!discountRow || !discountRow.is_active) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount code is inactive.' };
  }
  const now = Date.now();
  if (discountRow.starts_at && new Date(discountRow.starts_at).getTime() > now) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount code is not active yet.' };
  }
  if (discountRow.ends_at && new Date(discountRow.ends_at).getTime() < now) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount code has expired.' };
  }
  if (discountRow.usage_limit && discountRow.used_count >= discountRow.usage_limit) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount usage limit reached.' };
  }
  if (subtotal < (discountRow.min_order || 0)) {
    return {
      valid: false,
      discountAmount: 0,
      freeShipping: false,
      message: `Minimum order of Rs. ${Number(discountRow.min_order).toLocaleString()} required.`,
    };
  }

  if (discountRow.type === 'percentage') {
    const amount = Math.round((subtotal * discountRow.value) / 100);
    return { valid: true, discountAmount: Math.min(amount, subtotal), freeShipping: false };
  }
  if (discountRow.type === 'fixed') {
    return { valid: true, discountAmount: Math.min(discountRow.value, subtotal), freeShipping: false };
  }
  if (discountRow.type === 'free_shipping') {
    return { valid: true, discountAmount: shippingTotal, freeShipping: true };
  }
  if (discountRow.type === 'bogo') {
    const totalQty = items.reduce((sum, i) => sum + i.quantity, 0);
    if (totalQty < 2) {
      return { valid: false, discountAmount: 0, freeShipping: false, message: 'Add at least 2 items for BOGO offer.' };
    }
    const unitPrices: number[] = [];
    items.forEach((i) => {
      for (let q = 0; q < i.quantity; q++) unitPrices.push(i.price);
    });
    unitPrices.sort((a, b) => a - b);
    const freeItemPrice = unitPrices[0] || 0;
    const discountPct = Math.min(100, Math.max(0, discountRow.value || 100));
    const amount = Math.round((freeItemPrice * discountPct) / 100);
    return { valid: true, discountAmount: amount, freeShipping: false };
  }
  return { valid: false, discountAmount: 0, freeShipping: false, message: 'Unsupported discount type.' };
}
