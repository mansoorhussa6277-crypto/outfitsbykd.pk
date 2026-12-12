import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb, initDatabase, syncProductExplicitColumns } from './db.ts';
import {
  isSupabaseServerConfigured,
  PROOFS_BUCKET,
  STORAGE_BUCKET,
  uploadBufferToStorage,
} from './supabase.ts';

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.webp') return 'image/webp';
  if (ext === '.png') return 'image/png';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

export async function migrateFromLocalToSupabaseIfNeeded(): Promise<{ migrated: boolean; reason: string }> {
  if (!isSupabaseServerConfigured()) {
    return { migrated: false, reason: 'supabase_not_configured' };
  }

  const db = getDb();
  const { data: doneRow } = await db
    .from('schema_migrations')
    .select('key')
    .eq('key', 'initial_project_migration_v1')
    .maybeSingle();

  if (doneRow) {
    return { migrated: false, reason: 'already_migrated' };
  }

  const uploadedCache = new Map<string, string>();

  async function migrateMediaReference(rawUrl: unknown, folder = 'migrated', bucket = STORAGE_BUCKET): Promise<string> {
    const val = String(rawUrl || '').trim();
    if (!val) return '';
    if (val.startsWith('svg:')) return val;
    if (val.startsWith('http://') || val.startsWith('https://')) {
      return val;
    }

    const cacheKey = `${bucket}:${folder}:${val}`;
    if (uploadedCache.has(cacheKey)) {
      return uploadedCache.get(cacheKey)!;
    }

    const bareUrl = val.split('?')[0];
    let localDiskPath: string | null = null;
    let objectName = '';

    if (bareUrl.startsWith('/uploads/')) {
      const fname = path.basename(bareUrl.replace(/^\/uploads\//, ''));
      const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
      const candidate = path.resolve(uploadsDir, fname);
      if (candidate.startsWith(uploadsDir + path.sep) && fs.existsSync(candidate)) {
        localDiskPath = candidate;
        objectName = `${folder}/${fname}`;
      }
    } else if (bareUrl.startsWith('/src/assets/images/')) {
      const fname = path.basename(bareUrl.replace(/^\/src\/assets\/images\//, ''));
      const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
      const candidate = path.resolve(assetsDir, fname);
      if (candidate.startsWith(assetsDir + path.sep) && fs.existsSync(candidate)) {
        localDiskPath = candidate;
        objectName = `${folder}/${fname}`;
      }
    } else if (bucket === PROOFS_BUCKET && !bareUrl.includes('/')) {
      const proofsDir = path.resolve(process.cwd(), 'data', 'payment-proofs');
      const candidate = path.resolve(proofsDir, bareUrl);
      if (candidate.startsWith(proofsDir + path.sep) && fs.existsSync(candidate)) {
        localDiskPath = candidate;
        objectName = bareUrl;
      }
    }

    if (!localDiskPath || !objectName) {
      return '';
    }

    try {
      const buffer = fs.readFileSync(localDiskPath);
      const uploaded = await uploadBufferToStorage(bucket, objectName, buffer, getMimeType(localDiskPath), true);
      uploadedCache.set(cacheKey, uploaded);
      return uploaded;
    } catch (err) {
      console.warn('[Migration] Failed uploading media', localDiskPath, err instanceof Error ? err.message : err);
      return '';
    }
  }

  const sqliteDbPath = path.resolve(process.cwd(), 'data', 'store.db');
  let migratedFromSqlite = false;

  if (fs.existsSync(sqliteDbPath)) {
    try {
      const { default: initSqlJs } = await import('sql.js');
      const SQL = await initSqlJs();
      const fileBuf = fs.readFileSync(sqliteDbPath);
      const sqldb = new SQL.Database(fileBuf);

      const queryAll = (sql: string): any[] => {
        try {
          const stmt = sqldb.prepare(sql);
          const rows: any[] = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          stmt.free();
          return rows;
        } catch {
          return [];
        }
      };

      const isTableEmpty = async (table: string): Promise<boolean> => {
        const { count } = await db.from(table).select('*', { count: 'exact', head: true });
        return !count || count === 0;
      };

      // 1. Site Settings
      const sqSettings = queryAll('SELECT * FROM site_settings WHERE id = 1')[0];
      if (sqSettings && (await isTableEmpty('site_settings'))) {
        const logoUrl = await migrateMediaReference(sqSettings.logo_url, 'branding');
        const bgImage = await migrateMediaReference(sqSettings.bg_image, 'branding');
        await db.from('site_settings').upsert({
          id: 1,
          store_name: sqSettings.store_name || 'Outfits By KD',
          logo_text: sqSettings.logo_text || 'OUTFITS BY KD',
          logo_url: logoUrl,
          primary_color: sqSettings.primary_color || '#14452F',
          secondary_color: sqSettings.secondary_color || '#18181B',
          bg_color: sqSettings.bg_color || '#FAF9F6',
          bg_image: bgImage,
          announcement_messages: sqSettings.announcement_messages || '[]',
          announcement_config: sqSettings.announcement_config || '{"enabled":true,"bg_color":"#F7F7F8","text_color":"#1F2937"}',
          contact_email: sqSettings.contact_email || 'mansoorbalti112@gmail.com',
          contact_phone: sqSettings.contact_phone || '+923709317114',
          whatsapp_number: sqSettings.whatsapp_number || '923709317114',
          address: sqSettings.address || 'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
          social_links: sqSettings.social_links || '{}',
          currency: sqSettings.currency || 'PKR',
          tax_percent: Number(sqSettings.tax_percent || 0),
          free_shipping_threshold: Number(sqSettings.free_shipping_threshold || 5000),
          low_stock_threshold: Number(sqSettings.low_stock_threshold || 5),
          return_days: Number(sqSettings.return_days || 7),
          delivery_estimate: sqSettings.delivery_estimate || '3-5 working days',
          popup_enabled: Number(sqSettings.popup_enabled ?? 1),
          popup_title: sqSettings.popup_title || '',
          popup_subtitle: sqSettings.popup_subtitle || '',
          popup_discount_code: sqSettings.popup_discount_code || 'WELCOME10',
          ga4_id: sqSettings.ga4_id || '',
          meta_pixel_id: sqSettings.meta_pixel_id || '',
          payment_methods: sqSettings.payment_methods || '{}',
          bank_details: sqSettings.bank_details || '{}',
          gateway_mode: sqSettings.gateway_mode || 'coming_soon',
          updated_at: new Date().toISOString(),
        });
      }

      // 2. Categories
      if (await isTableEmpty('categories')) {
        const cats = queryAll('SELECT * FROM categories ORDER BY sort_order ASC, id ASC');
        for (const c of cats) {
          await db.from('categories').upsert(
            {
              name: c.name,
              slug: c.slug,
              sort_order: Number(c.sort_order || 0),
              is_default: Number(c.is_default || 0),
            },
            { onConflict: 'slug' }
          );
        }
      }

      // 3. Shipping Zones
      if (await isTableEmpty('shipping_zones')) {
        const zones = queryAll('SELECT * FROM shipping_zones ORDER BY id ASC');
        if (zones.length > 0) {
          await db.from('shipping_zones').insert(
            zones.map((z) => ({
              name: z.name,
              city: z.city,
              province: z.province,
              base_rate: Number(z.base_rate || 250),
              rate_per_kg: Number(z.rate_per_kg || 50),
              free_shipping_above: Number(z.free_shipping_above || 5000),
              estimated_days: z.estimated_days || '2-3 business days',
              is_active: Number(z.is_active ?? 1),
            }))
          );
        }
      }

      // 4. Discounts & Gift Cards
      if (await isTableEmpty('discounts')) {
        const discs = queryAll('SELECT * FROM discounts ORDER BY id ASC');
        for (const d of discs) {
          await db.from('discounts').upsert(
            {
              code: d.code,
              type: d.type,
              value: Number(d.value || 0),
              min_order: Number(d.min_order || 0),
              usage_limit: d.usage_limit ?? null,
              used_count: Number(d.used_count || 0),
              per_customer_limit: Number(d.per_customer_limit || 1),
              starts_at: d.starts_at || null,
              ends_at: d.ends_at || null,
              applies_to: d.applies_to || 'all',
              is_active: Number(d.is_active ?? 1),
            },
            { onConflict: 'code' }
          );
        }
      }

      if (await isTableEmpty('gift_cards')) {
        const gcs = queryAll('SELECT * FROM gift_cards ORDER BY id ASC');
        for (const gc of gcs) {
          await db.from('gift_cards').upsert(
            {
              code: gc.code,
              balance: Number(gc.balance || 0),
              initial_balance: Number(gc.initial_balance || 0),
              expires_at: gc.expires_at || null,
              is_active: Number(gc.is_active ?? 1),
            },
            { onConflict: 'code' }
          );
        }
      }

      // 5. Menus & Menu Items
      if (await isTableEmpty('menus')) {
        const sqMenus = queryAll('SELECT * FROM menus ORDER BY id ASC');
        const menuIdMap = new Map<number, number>();
        for (const m of sqMenus) {
          const { data: ins } = await db
            .from('menus')
            .insert({ handle: m.handle, title: m.title })
            .select('id')
            .single();
          if (ins) menuIdMap.set(Number(m.id), ins.id);
        }
        const sqItems = queryAll('SELECT * FROM menu_items ORDER BY parent_id IS NOT NULL ASC, position ASC, id ASC');
        const itemIdMap = new Map<number, number>();
        for (const it of sqItems) {
          const newMenuId = menuIdMap.get(Number(it.menu_id));
          if (!newMenuId) continue;
          const newParentId = it.parent_id ? itemIdMap.get(Number(it.parent_id)) ?? null : null;
          const featuredImage = await migrateMediaReference(it.featured_image, 'menus');
          const { data: insIt } = await db
            .from('menu_items')
            .insert({
              menu_id: newMenuId,
              parent_id: newParentId,
              label: it.label,
              url: it.url,
              position: Number(it.position || 0),
              is_visible: Number(it.is_visible ?? 1),
              featured_image: featuredImage || null,
            })
            .select('id')
            .single();
          if (insIt) itemIdMap.set(Number(it.id), insIt.id);
        }
      }

      // 6. Products, Images, Options, Variants
      const productIdMap = new Map<number, number>();
      const variantIdMap = new Map<number, number>();

      if (await isTableEmpty('products')) {
        const sqProds = queryAll('SELECT * FROM products ORDER BY id ASC');
        for (let idx = 0; idx < sqProds.length; idx++) {
          const p = sqProds[idx];
          const backImg = await migrateMediaReference(p.back_image, 'products');
          const { data: insProd } = await db
            .from('products')
            .insert({
              title: p.title,
              name: p.title,
              slug: p.slug,
              description: p.description || '',
              vendor: p.vendor || 'Outfits By KD',
              product_type: p.product_type || 'Apparel',
              category: p.product_type || 'Apparel',
              tags: p.tags || '[]',
              status: p.status || 'active',
              seo_title: p.seo_title || p.title,
              seo_description: p.seo_description || '',
              is_featured: Number(p.is_featured || 0),
              is_new: Number(p.is_new || 0),
              sale_ends_at: p.sale_ends_at || null,
              fit_note: p.fit_note || '',
              care_instructions: p.care_instructions || '',
              image_fit: p.image_fit === 'contain' ? 'contain' : 'cover',
              fabric: p.fabric || '',
              colors: p.colors || '[]',
              back_image: backImg,
              show_in_showcase: Number(p.show_in_showcase || 0),
              sort_order: idx,
              deleted_at: p.deleted_at || null,
              created_at: p.created_at || new Date().toISOString(),
              updated_at: p.updated_at || new Date().toISOString(),
            })
            .select('id')
            .single();
          if (!insProd) continue;
          const newPid = insProd.id;
          productIdMap.set(Number(p.id), newPid);

          const imgs = queryAll(`SELECT * FROM product_images WHERE product_id = ${Number(p.id)} ORDER BY position ASC, id ASC`);
          for (const img of imgs) {
            const url = await migrateMediaReference(img.url, 'products');
            if (!url) continue;
            await db.from('product_images').insert({
              product_id: newPid,
              url,
              alt_text: img.alt_text || p.title,
              position: Number(img.position || 0),
              focal_x: Number(img.focal_x ?? 50),
              focal_y: Number(img.focal_y ?? 0),
            });
          }

          const opts = queryAll(`SELECT * FROM product_options WHERE product_id = ${Number(p.id)} ORDER BY position ASC, id ASC`);
          for (const opt of opts) {
            const { data: insOpt } = await db
              .from('product_options')
              .insert({
                product_id: newPid,
                name: opt.name,
                position: Number(opt.position || 0),
              })
              .select('id')
              .single();
            if (insOpt) {
              const vals = queryAll(`SELECT * FROM product_option_values WHERE option_id = ${Number(opt.id)} ORDER BY id ASC`);
              for (const v of vals) {
                await db.from('product_option_values').insert({ option_id: insOpt.id, value: v.value });
              }
            }
          }

          const vars = queryAll(`SELECT * FROM product_variants WHERE product_id = ${Number(p.id)} ORDER BY id ASC`);
          for (const v of vars) {
            const { data: insVar } = await db
              .from('product_variants')
              .insert({
                product_id: newPid,
                sku: v.sku || `KD-${newPid}-${crypto.randomBytes(2).toString('hex')}`,
                barcode: v.barcode || null,
                price: Number(v.price || 0),
                compare_at_price: v.compare_at_price ?? null,
                cost: v.cost ?? null,
                stock_quantity: Number(v.stock_quantity || 0),
                weight: Number(v.weight || 0.5),
                option1: v.option1 || null,
                option2: v.option2 || null,
                option3: v.option3 || null,
                allow_backorder: Number(v.allow_backorder || 0),
                track_inventory: v.track_inventory === 0 ? 0 : 1,
              })
              .select('id')
              .single();
            if (insVar) variantIdMap.set(Number(v.id), insVar.id);
          }

          await syncProductExplicitColumns(newPid);
        }
      }

      // 7. Collections & Links
      if (await isTableEmpty('collections')) {
        const cols = queryAll('SELECT * FROM collections ORDER BY sort_order ASC, id ASC');
        for (const c of cols) {
          const img = await migrateMediaReference(c.image, 'collections');
          const { data: insCol } = await db
            .from('collections')
            .insert({
              title: c.title,
              slug: c.slug,
              description: c.description || '',
              image: img,
              type: c.type || 'manual',
              rules: c.rules || '[]',
              seo_title: c.seo_title || c.title,
              seo_description: c.seo_description || '',
              sort_order: Number(c.sort_order || 0),
            })
            .select('id')
            .single();
          if (insCol) {
            const links = queryAll(
              `SELECT * FROM collection_products WHERE collection_id = ${Number(c.id)} ORDER BY position ASC`
            );
            for (const lk of links) {
              const newPid = productIdMap.get(Number(lk.product_id));
              if (newPid) {
                await db.from('collection_products').upsert({
                  collection_id: insCol.id,
                  product_id: newPid,
                  position: Number(lk.position || 0),
                });
              }
            }
          }
        }
      }

      // 8. Homepage Sections (including Hero desktop & mobile banners)
      if (await isTableEmpty('homepage_sections')) {
        const secs = queryAll('SELECT * FROM homepage_sections ORDER BY position ASC, id ASC');
        for (const sec of secs) {
          const parsedContent = safeParseJson<Record<string, any>>(sec.content, {});
          if (sec.type === 'hero') {
            if (Array.isArray(parsedContent.slides)) {
              for (const sl of parsedContent.slides) {
                sl.heroBannerDesktop = await migrateMediaReference(sl.heroBannerDesktop || sl.desktopImage || '', 'hero');
                sl.heroBannerMobile = await migrateMediaReference(sl.heroBannerMobile || sl.mobileImage || '', 'hero');
                delete sl.desktopImage;
                delete sl.mobileImage;
              }
              parsedContent.heroBannerDesktop = parsedContent.slides[0]?.heroBannerDesktop || '';
              parsedContent.heroBannerMobile = parsedContent.slides[0]?.heroBannerMobile || '';
            } else {
              parsedContent.heroBannerDesktop = await migrateMediaReference(
                parsedContent.heroBannerDesktop || parsedContent.image || '',
                'hero'
              );
              parsedContent.heroBannerMobile = await migrateMediaReference(parsedContent.heroBannerMobile || '', 'hero');
              delete parsedContent.image;
            }
          }
          await db.from('homepage_sections').insert({
            type: sec.type,
            title: sec.title || '',
            subtitle: sec.subtitle || '',
            content: JSON.stringify(parsedContent),
            position: Number(sec.position || 0),
            is_visible: Number(sec.is_visible ?? 1),
          });
        }
      }

      // 9. Showcase Items
      if (await isTableEmpty('showcase_items')) {
        const items = queryAll('SELECT * FROM showcase_items ORDER BY sort_order ASC, id ASC');
        for (const it of items) {
          const frontImg = await migrateMediaReference(it.front_image, 'showcase');
          const backImg = await migrateMediaReference(it.back_image || it.front_image, 'showcase');
          const mappedPid = it.product_id ? productIdMap.get(Number(it.product_id)) ?? null : null;
          await db.from('showcase_items').upsert(
            {
              key: it.key || `show-${crypto.randomBytes(4).toString('hex')}`,
              product_id: mappedPid,
              title: it.title,
              front_image: frontImg || '/src/assets/images/garment_champagne_silk_1796932375685.jpg',
              back_image: backImg || frontImg || '/src/assets/images/garment_champagne_silk_1796932375685.jpg',
              price: Number(it.price || 0),
              sale_price: it.sale_price ?? null,
              fabric: it.fabric || '',
              sizes: it.sizes || '["S","M","L"]',
              description: it.description || '',
              is_active: Number(it.is_active ?? 1),
              is_center: Number(it.is_center || 0),
              sort_order: Number(it.sort_order || 0),
            },
            { onConflict: 'key' }
          );
        }
      }

      // 10. Pages & Blog Posts
      if (await isTableEmpty('pages')) {
        const pgs = queryAll('SELECT * FROM pages ORDER BY id ASC');
        for (const pg of pgs) {
          await db.from('pages').upsert(
            {
              title: pg.title,
              slug: pg.slug,
              content: pg.content || '',
            },
            { onConflict: 'slug' }
          );
        }
      }

      if (await isTableEmpty('blog_posts')) {
        const posts = queryAll('SELECT * FROM blog_posts ORDER BY id ASC');
        for (const p of posts) {
          const cover = await migrateMediaReference(p.cover_image, 'blog');
          await db.from('blog_posts').upsert(
            {
              title: p.title,
              slug: p.slug,
              excerpt: p.excerpt || '',
              content: p.content || '',
              cover_image: cover,
              author: p.author || 'Outfits By KD Editorial',
              seo_title: p.seo_title || p.title,
              seo_description: p.seo_description || '',
              published_at: p.published_at || new Date().toISOString(),
            },
            { onConflict: 'slug' }
          );
        }
      }

      // 11. Customers, Addresses, Wishlists
      const customerIdMap = new Map<number, number>();
      if (await isTableEmpty('customers')) {
        const custs = queryAll('SELECT * FROM customers ORDER BY id ASC');
        for (const c of custs) {
          const { data: insC } = await db
            .from('customers')
            .insert({
              email: String(c.email).toLowerCase(),
              password_hash: c.password_hash,
              name: c.name || '',
              phone: c.phone || '',
              accepts_marketing: Number(c.accepts_marketing ?? 1),
              tags: c.tags || '[]',
              total_spent: Number(c.total_spent || 0),
              orders_count: Number(c.orders_count || 0),
              store_credit: Number(c.store_credit || 0),
              created_at: c.created_at || new Date().toISOString(),
            })
            .select('id')
            .single();
          if (insC) customerIdMap.set(Number(c.id), insC.id);
        }

        const addrs = queryAll('SELECT * FROM addresses ORDER BY id ASC');
        for (const a of addrs) {
          const cid = customerIdMap.get(Number(a.customer_id));
          if (!cid) continue;
          await db.from('addresses').insert({
            customer_id: cid,
            name: a.name,
            phone: a.phone,
            address_line: a.address_line,
            city: a.city,
            province: a.province,
            postal_code: a.postal_code || '',
            is_default: Number(a.is_default || 0),
          });
        }

        const wishes = queryAll('SELECT * FROM wishlists ORDER BY id ASC');
        for (const w of wishes) {
          const cid = customerIdMap.get(Number(w.customer_id));
          const pid = productIdMap.get(Number(w.product_id));
          if (cid && pid) {
            await db.from('wishlists').upsert({ customer_id: cid, product_id: pid });
          }
        }
      }

      // 12. Orders, Order Items, Order Events, Returns, Reviews
      const orderIdMap = new Map<number, number>();
      if (await isTableEmpty('orders')) {
        const ords = queryAll('SELECT * FROM orders ORDER BY id ASC');
        for (const o of ords) {
          const proofUrl = o.payment_proof_url
            ? await migrateMediaReference(o.payment_proof_url, '', PROOFS_BUCKET)
            : null;
          const mappedCid = o.customer_id ? customerIdMap.get(Number(o.customer_id)) ?? null : null;
          const { data: insO } = await db
            .from('orders')
            .insert({
              order_number: o.order_number,
              customer_id: mappedCid,
              email: o.email,
              phone: o.phone,
              shipping_address: o.shipping_address || '{}',
              billing_address: o.billing_address || null,
              subtotal: Number(o.subtotal || 0),
              discount_total: Number(o.discount_total || 0),
              shipping_total: Number(o.shipping_total || 0),
              tax_total: Number(o.tax_total || 0),
              credit_used: Number(o.credit_used || 0),
              total: Number(o.total || 0),
              payment_method: o.payment_method || 'bank_transfer',
              payment_status: o.payment_status || 'pending',
              payment_reference: o.payment_reference || null,
              payment_proof_url: proofUrl || null,
              payment_deadline: o.payment_deadline || null,
              payment_submitted_at: o.payment_submitted_at || null,
              payment_verified_at: o.payment_verified_at || null,
              payment_rejected_reason: o.payment_rejected_reason || null,
              reminder_sent_at: o.reminder_sent_at || null,
              payment_token: o.payment_token || null,
              gateway_transaction_id: o.gateway_transaction_id || null,
              gateway_raw_response: o.gateway_raw_response || null,
              idempotency_key: o.idempotency_key || null,
              fulfillment_status: o.fulfillment_status || 'unfulfilled',
              order_status: o.order_status || 'placed',
              notes: o.notes || '',
              tracking_number: o.tracking_number || null,
              courier: o.courier || null,
              discount_code: o.discount_code || null,
              created_at: o.created_at || new Date().toISOString(),
              updated_at: o.updated_at || new Date().toISOString(),
            })
            .select('id')
            .single();
          if (!insO) continue;
          orderIdMap.set(Number(o.id), insO.id);

          const items = queryAll(`SELECT * FROM order_items WHERE order_id = ${Number(o.id)} ORDER BY id ASC`);
          for (const it of items) {
            const img = await migrateMediaReference(it.image, 'products');
            await db.from('order_items').insert({
              order_id: insO.id,
              product_id: productIdMap.get(Number(it.product_id)) ?? null,
              variant_id: variantIdMap.get(Number(it.variant_id)) ?? null,
              title: it.title,
              variant_title: it.variant_title || '',
              sku: it.sku || '',
              price: Number(it.price || 0),
              quantity: Number(it.quantity || 1),
              image: img || '',
            });
          }

          const events = queryAll(`SELECT * FROM order_events WHERE order_id = ${Number(o.id)} ORDER BY id ASC`);
          for (const ev of events) {
            await db.from('order_events').insert({
              order_id: insO.id,
              status: ev.status,
              note: ev.note || '',
              created_at: ev.created_at || new Date().toISOString(),
            });
          }
        }
      }

      if (await isTableEmpty('returns')) {
        const rets = queryAll('SELECT * FROM returns ORDER BY id ASC');
        for (const r of rets) {
          const newOrderId = orderIdMap.get(Number(r.order_id));
          if (!newOrderId) continue;
          await db.from('returns').insert({
            order_id: newOrderId,
            order_number: r.order_number,
            customer_email: r.customer_email,
            items: r.items || '[]',
            reason: r.reason || '',
            photo: r.photo || null,
            status: r.status || 'requested',
            refund_amount: Number(r.refund_amount || 0),
            admin_note: r.admin_note || null,
            created_at: r.created_at || new Date().toISOString(),
          });
        }
      }

      if (await isTableEmpty('reviews')) {
        const revs = queryAll('SELECT * FROM reviews ORDER BY id ASC');
        for (const rv of revs) {
          const pid = productIdMap.get(Number(rv.product_id));
          if (!pid) continue;
          await db.from('reviews').insert({
            product_id: pid,
            customer_id: rv.customer_id ? customerIdMap.get(Number(rv.customer_id)) ?? null : null,
            author_name: rv.author_name,
            rating: Number(rv.rating || 5),
            title: rv.title || '',
            body: rv.body || '',
            photos: rv.photos || '[]',
            status: rv.status || 'pending',
            reply: rv.reply || null,
            verified_purchase: Number(rv.verified_purchase || 0),
            created_at: rv.created_at || new Date().toISOString(),
          });
        }
      }

      // 13. Staff Users & Subscribers
      if (await isTableEmpty('staff_users')) {
        const staff = queryAll('SELECT * FROM staff_users ORDER BY id ASC');
        for (const st of staff) {
          await db.from('staff_users').upsert(
            {
              name: st.name,
              email: String(st.email).toLowerCase(),
              password_hash: st.password_hash,
              role: st.role || 'staff',
              permissions: st.permissions || '[]',
              is_active: Number(st.is_active ?? 1),
            },
            { onConflict: 'email' }
          );
        }
      }

      if (await isTableEmpty('newsletter_subscribers')) {
        const subs = queryAll('SELECT * FROM newsletter_subscribers ORDER BY id ASC');
        for (const s of subs) {
          await db.from('newsletter_subscribers').upsert({ email: String(s.email).toLowerCase() }, { onConflict: 'email' });
        }
      }

      sqldb.close();
      migratedFromSqlite = true;
      console.log('[Migration] Migrated local SQLite store.db data and images into Supabase.');
    } catch (err) {
      console.warn('[Migration] SQLite migration skipped/error:', err instanceof Error ? err.message : err);
    }
  }

  // Also scrub or migrate any leftover legacy /uploads/ or /src/assets/ paths in existing Supabase rows
  const { data: heroRow } = await db.from('homepage_sections').select('id, content').eq('type', 'hero').maybeSingle();
  if (heroRow) {
    const content = safeParseJson<Record<string, any>>(heroRow.content, {});
    let changed = false;
    if (Array.isArray(content.slides)) {
      for (const sl of content.slides) {
        for (const field of ['heroBannerDesktop', 'heroBannerMobile']) {
          const v = String(sl[field] || '');
          if (v.startsWith('/uploads/') || v.startsWith('/src/assets/')) {
            sl[field] = await migrateMediaReference(v, 'hero');
            changed = true;
          }
        }
      }
      if (changed) {
        content.heroBannerDesktop = String(content.slides[0]?.heroBannerDesktop || '');
        content.heroBannerMobile = String(content.slides[0]?.heroBannerMobile || '');
      }
    }
    if (changed) {
      await db
        .from('homepage_sections')
        .update({ content: JSON.stringify(content), updated_at: new Date().toISOString() })
        .eq('id', heroRow.id);
    }
  }

  await db.from('schema_migrations').upsert({ key: 'initial_project_migration_v1' }, { onConflict: 'key' });
  return {
    migrated: migratedFromSqlite,
    reason: migratedFromSqlite ? 'sqlite_migrated' : 'initialized',
  };
}

// Allow standalone script execution: tsx server/firstRunMigration.ts
if (process.argv[1] && process.argv[1].endsWith('firstRunMigration.ts')) {
  initDatabase()
    .then(async ({ configured, schemaReady }) => {
      if (!configured || !schemaReady) {
        console.log('Supabase not ready; check env vars and supabase_setup.sql.');
        process.exit(0);
      }
      const res = await migrateFromLocalToSupabaseIfNeeded();
      console.log('Migration result:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
