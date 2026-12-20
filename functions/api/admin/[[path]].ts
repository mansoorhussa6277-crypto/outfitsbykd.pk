import { hashPassword, recordAudit, requireStaff, signToken, verifyPassword, verifySecretEqual } from '../../_lib/auth';
import { getAllSettings, hydrateProducts, loadShowcaseSideMap, resolveShowcaseSideImage, saveShowcaseSideMap } from '../../_lib/catalog';
import { buildClearCookie, buildSetCookie, errorJson, json, readJsonBody, safeJsonParse, slugify, withErrorHandling } from '../../_lib/http';
import {
  getSupabaseAdmin,
  getSupabaseAuthClient,
  isSupabaseConfigured,
  must,
  mustExec,
  mustMaybe,
  STORAGE_BUCKET,
  uploadBytesToStorage,
} from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';
import {
  SEED_COLLECTIONS,
  SEED_HOMEPAGE_SECTIONS,
  SEED_PRODUCTS,
  SEED_SHIPPING_ZONES,
  SEED_SHOWCASE_DRESSES,
} from '../../_lib/seed';

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
]);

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

export const onRequest = withErrorHandling(async (ctx: PagesContext<{ path?: string[] }>) => {
  const parts = normalizePath(ctx.params.path);
  const sub = parts.join('/');
  const method = ctx.request.method.toUpperCase();

  // --- Public Admin Auth Endpoints ---
  if (sub === 'auth/status' && method === 'GET') {
    const supabaseConfigured = isSupabaseConfigured(ctx.env);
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

    // Optional env ADMIN_PASSCODE emergency owner login (constant-time check)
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
      return errorJson(
        'Store database is not configured yet. Please add your database credentials in server environment secrets and redeploy.',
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

  // --- Safe Idempotent Seed Endpoint (inserts ONLY when tables are empty) ---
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

    if (!prodCount) {
      for (const p of SEED_PRODUCTS) {
        const primaryPrice = p.variants[0]?.compare_at_price || p.variants[0]?.price || 0;
        const salePrice = p.variants[0]?.compare_at_price ? p.variants[0]?.price : null;
        const { data: created } = await db
          .from('products')
          .insert({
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
          })
          .select('id')
          .single();
        if (!created?.id) continue;
        inserted.products += 1;

        if (p.images.length) {
          await db.from('product_images').insert(
            p.images.map((img, idx) => ({
              product_id: created.id,
              url: img.url,
              alt_text: img.alt_text || p.title,
              position: idx,
            }))
          );
        }
        if (p.options.length) {
          await db.from('product_options').insert(
            p.options.map((op, idx) => ({
              product_id: created.id,
              name: op.name,
              position: idx,
            }))
          );
        }
        if (p.variants.length) {
          await db.from('product_variants').insert(
            p.variants.map((v) => ({
              product_id: created.id,
              sku: v.sku,
              price: v.price,
              compare_at_price: v.compare_at_price ?? null,
              stock_quantity: v.stock_quantity,
              weight: v.weight,
              option1: v.option1 ?? null,
              allow_backorder: v.allow_backorder,
              track_inventory: v.track_inventory,
            }))
          );
        }
      }
    }

    if (!showCount) {
      const showRows = SEED_SHOWCASE_DRESSES.map((d, idx) => ({
        key: d.id,
        title: d.name,
        front_image: d.frontImage,
        back_image: d.backImage,
        side_image: d.sideImage || d.frontImage,
        price: d.price,
        sale_price: d.salePrice ?? null,
        fabric: d.fabric,
        sizes: JSON.stringify(d.sizes || ['S', 'M', 'L']),
        description: d.description,
        is_active: 1,
        is_center: d.isDefaultCenter ? 1 : 0,
        sort_order: idx + 1,
      }));
      const { data } = await db.from('showcase_items').insert(showRows).select('id');
      inserted.showcase_items = data?.length || 0;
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

  // --- Image / Hero Banner Upload (multipart/form-data -> Supabase Storage) ---
  if (sub === 'upload' && method === 'POST') {
    const contentTypeHeader = ctx.request.headers.get('content-type') || '';
    if (!contentTypeHeader.includes('multipart/form-data')) {
      return errorJson('Expected multipart/form-data upload.', 400, ctx.request);
    }

    const formData = await ctx.request.formData();
    const file = formData.get('file') || formData.get('image');
    const folderRaw = String(formData.get('folder') || 'uploads').trim().toLowerCase();
    const folder = folderRaw.replace(/[^a-z0-9/_-]/g, '') || 'uploads';

    if (!(file instanceof File)) return errorJson('No file provided in form data.', 400, ctx.request);
    if (file.size > MAX_UPLOAD_BYTES) return errorJson('File exceeds 6MB limit.', 400, ctx.request);

    const ext = ALLOWED_MIME.get(file.type.toLowerCase());
    if (!ext) return errorJson('Only JPG, PNG, WebP, or AVIF images are allowed.', 400, ctx.request);

    const safeBase = slugify((file.name || 'image').replace(/\.[^.]+$/, '')).slice(0, 48);
    const objectPath = `${folder}/${safeBase}-${Date.now()}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const publicUrl = await uploadBytesToStorage(ctx.env, STORAGE_BUCKET, objectPath, bytes, file.type, true);

    await recordAudit(ctx.env, staff, 'upload_media', 'storage', objectPath);
    return json({ ok: true, url: publicUrl, path: objectPath }, 200, {}, ctx.request);
  }

  // --- Dashboard ---
  if (sub === 'dashboard' && method === 'GET') {
    const [orders, products, customers] = await Promise.all([
      must<any[]>(db.from('orders').select('*').order('id', { ascending: false }).limit(200)),
      must<any[]>(db.from('products').select('id, title, status, deleted_at, sales_count').is('deleted_at', null)),
      must<any[]>(db.from('customers').select('id, email, name').limit(500)),
    ]);
    const revenue = orders.reduce((s, o) => s + Number(o.total || 0), 0);
    const pendingOrders = orders.filter((o) => o.fulfillment_status === 'unfulfilled').length;
    return json(
      {
        stats: {
          revenue,
          ordersCount: orders.length,
          productsCount: products.length,
          customersCount: customers.length,
          pendingOrders,
        },
        recentOrders: orders.slice(0, 10),
        topProducts: products.sort((a, b) => Number(b.sales_count || 0) - Number(a.sales_count || 0)).slice(0, 5),
      },
      200,
      {},
      ctx.request
    );
  }

  // --- Products CRUD ---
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
    const slug = `${slugify(body.slug || title)}-${Date.now().toString().slice(-4)}`;

    const inserted = await must<any[]>(
      db
        .from('products')
        .insert({
          title,
          slug,
          description: String(body.description || ''),
          vendor: String(body.vendor || 'Outfits By KD'),
          product_type: String(body.product_type || ''),
          tags: JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
          status: String(body.status || 'active'),
          is_featured: body.is_featured ? 1 : 0,
          is_new: body.is_new ? 1 : 0,
          fabric: String(body.fabric || ''),
          back_image: body.back_image || null,
        })
        .select('*')
    );
    const product = inserted[0];

    if (Array.isArray(body.images) && body.images.length > 0) {
      await db.from('product_images').insert(
        body.images.map((im: any, idx: number) => ({
          product_id: product.id,
          url: String(im.url || im),
          alt_text: String(im.alt_text || title),
          position: idx,
        }))
      );
    }
    if (Array.isArray(body.options) && body.options.length > 0) {
      await db.from('product_options').insert(
        body.options.map((op: any, idx: number) => ({
          product_id: product.id,
          name: String(op.name || 'Size'),
          position: idx,
          values: JSON.stringify(Array.isArray(op.values) ? op.values : []),
        }))
      );
    }
    if (Array.isArray(body.variants) && body.variants.length > 0) {
      await db.from('product_variants').insert(
        body.variants.map((v: any) => ({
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
      );
    }

    const [hydrated] = await hydrateProducts(ctx.env, [product]);
    await recordAudit(ctx.env, staff, 'create_product', 'product', product.id, title);
    return json({ ok: true, product: hydrated }, 201, {}, ctx.request);
  }

  if (parts[0] === 'products' && parts[1] && parts.length === 2) {
    const pid = Number(parts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody<any>(ctx.request);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const k of ['title', 'slug', 'description', 'vendor', 'product_type', 'status', 'fabric', 'back_image']) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      if (body.tags !== undefined) patch.tags = JSON.stringify(Array.isArray(body.tags) ? body.tags : []);
      if (body.is_featured !== undefined) patch.is_featured = body.is_featured ? 1 : 0;
      if (body.is_new !== undefined) patch.is_new = body.is_new ? 1 : 0;

      await mustExec(db.from('products').update(patch).eq('id', pid));

      if (Array.isArray(body.images)) {
        await mustExec(db.from('product_images').delete().eq('product_id', pid));
        if (body.images.length > 0) {
          await mustExec(
            db.from('product_images').insert(
              body.images.map((im: any, idx: number) => ({
                product_id: pid,
                url: String(im.url || im),
                alt_text: String(im.alt_text || body.title || ''),
                position: idx,
              }))
            )
          );
        }
      }
      if (Array.isArray(body.options)) {
        await mustExec(db.from('product_options').delete().eq('product_id', pid));
        if (body.options.length > 0) {
          await mustExec(
            db.from('product_options').insert(
              body.options.map((op: any, idx: number) => ({
                product_id: pid,
                name: String(op.name || 'Size'),
                position: idx,
                values: JSON.stringify(Array.isArray(op.values) ? op.values : []),
              }))
            )
          );
        }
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

  if (parts[0] === 'products' && parts[1] && parts[2] === 'restore' && method === 'POST') {
    const pid = Number(parts[1]);
    await mustExec(db.from('products').update({ deleted_at: null }).eq('id', pid));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Showcase Manager ---
  if (sub === 'showcase' && method === 'GET') {
    const [rows, sideMap] = await Promise.all([
      must<any[]>(db.from('showcase_items').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })),
      loadShowcaseSideMap(ctx.env),
    ]);
    const items = rows.map((r) => ({
      ...r,
      sizes: safeJsonParse<string[]>(r.sizes, ['S', 'M', 'L']),
      side_image: resolveShowcaseSideImage(r, sideMap),
    }));
    return json({ items }, 200, {}, ctx.request);
  }

  if (sub === 'showcase' && method === 'PUT') {
    const body = await readJsonBody<{ items?: any[] }>(ctx.request);
    const items = Array.isArray(body.items) ? body.items : [];
    const sideUpdates: Record<string, string> = {};
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.key && it.side_image !== undefined) sideUpdates[String(it.key)] = String(it.side_image || '');
      if (it.id) {
        await mustExec(
          db
            .from('showcase_items')
            .update({
              title: it.title,
              front_image: it.front_image,
              back_image: it.back_image,
              price: Number(it.price || 0),
              sale_price: it.sale_price !== null && it.sale_price !== undefined ? Number(it.sale_price) : null,
              fabric: it.fabric,
              sizes: JSON.stringify(Array.isArray(it.sizes) ? it.sizes : ['S', 'M', 'L']),
              description: it.description || '',
              sort_order: i,
              is_active: it.is_active ? 1 : 0,
              is_center: it.is_center ? 1 : 0,
            })
            .eq('id', Number(it.id))
        );
      }
    }
    if (Object.keys(sideUpdates).length > 0) await saveShowcaseSideMap(ctx.env, sideUpdates);
    await recordAudit(ctx.env, staff, 'update_showcase', 'showcase', 'bulk');
    const updated = await must<any[]>(db.from('showcase_items').select('*').order('sort_order', { ascending: true }));
    return json({ ok: true, items: updated }, 200, {}, ctx.request);
  }

  if (parts[0] === 'showcase' && parts[1] && method === 'DELETE') {
    await mustExec(db.from('showcase_items').delete().eq('id', Number(parts[1])));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Collections ---
  if (sub === 'collections' && method === 'GET') {
    const [cols, links] = await Promise.all([
      must<any[]>(db.from('collections').select('*').order('position', { ascending: true })),
      must<any[]>(db.from('collection_products').select('collection_id, product_id')),
    ]);
    const byCol = new Map<number, number[]>();
    for (const lk of links) {
      const arr = byCol.get(lk.collection_id) || [];
      arr.push(lk.product_id);
      byCol.set(lk.collection_id, arr);
    }
    return json({ collections: cols.map((c) => ({ ...c, product_ids: byCol.get(c.id) || [] })) }, 200, {}, ctx.request);
  }

  if (sub === 'collections' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const title = String(body.title || '').trim();
    const inserted = await must<any[]>(
      db.from('collections').insert({
        title,
        slug: slugify(body.slug || title),
        description: String(body.description || ''),
        image: String(body.image || ''),
        is_visible: body.is_visible !== false ? 1 : 0,
      }).select('*')
    );
    return json({ ok: true, collection: inserted[0] }, 201, {}, ctx.request);
  }

  if (parts[0] === 'collections' && parts[1]) {
    const cid = Number(parts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody<any>(ctx.request);
      await mustExec(
        db.from('collections').update({
          title: body.title,
          slug: body.slug ? slugify(body.slug) : undefined,
          description: body.description,
          image: body.image,
          is_visible: body.is_visible !== undefined ? (body.is_visible ? 1 : 0) : undefined,
        }).eq('id', cid)
      );
      if (Array.isArray(body.product_ids)) {
        await mustExec(db.from('collection_products').delete().eq('collection_id', cid));
        if (body.product_ids.length > 0) {
          await mustExec(
            db.from('collection_products').insert(body.product_ids.map((pid: number) => ({ collection_id: cid, product_id: Number(pid) })))
          );
        }
      }
      return json({ ok: true }, 200, {}, ctx.request);
    }
    if (method === 'DELETE') {
      await mustExec(db.from('collections').delete().eq('id', cid));
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Categories ---
  if (sub === 'categories' && method === 'GET') {
    const rows = await must<any[]>(db.from('categories').select('*').order('id', { ascending: true }));
    return json({ categories: rows }, 200, {}, ctx.request);
  }
  if (sub === 'categories' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const ins = await must<any[]>(db.from('categories').insert({ name: String(body.name || ''), slug: slugify(body.slug || body.name || '') }).select('*'));
    return json({ ok: true, category: ins[0] }, 201, {}, ctx.request);
  }
  if (parts[0] === 'categories' && parts[1]) {
    const id = Number(parts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody<any>(ctx.request);
      await mustExec(db.from('categories').update({ name: body.name, slug: body.slug ? slugify(body.slug) : undefined }).eq('id', id));
      return json({ ok: true }, 200, {}, ctx.request);
    }
    if (method === 'DELETE') {
      await mustExec(db.from('categories').delete().eq('id', id));
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  // --- Orders & Payments ---
  if (sub === 'orders' && method === 'GET') {
    const orders = await must<any[]>(db.from('orders').select('*').order('id', { ascending: false }).limit(200));
    return json({ orders }, 200, {}, ctx.request);
  }
  if (parts[0] === 'orders' && parts[1] && (method === 'PATCH' || method === 'PUT')) {
    const body = await readJsonBody<any>(ctx.request);
    await mustExec(db.from('orders').update(body).eq('id', Number(parts[1])));
    return json({ ok: true }, 200, {}, ctx.request);
  }
  if (parts[0] === 'payments' && parts[1] && parts[2] === 'verify' && method === 'POST') {
    const body = await readJsonBody<{ status?: string; approved?: boolean }>(ctx.request);
    const approved = body.approved !== false && body.status !== 'rejected';
    await mustExec(
      db.from('orders').update({ payment_status: approved ? 'paid' : 'rejected' }).eq('id', Number(parts[1]))
    );
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Homepage Sections / Hero Banner / Announcement / Theme ---
  if (sub === 'homepage-sections' && method === 'PUT') {
    const body = await readJsonBody<{ sections?: any[] }>(ctx.request);
    const sections = Array.isArray(body.sections) ? body.sections : [];
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i];
      if (!s.id) continue;
      await mustExec(
        db.from('homepage_sections').update({
          title: s.title,
          subtitle: s.subtitle,
          content: typeof s.content === 'string' ? s.content : JSON.stringify(s.content || {}),
          position: i,
          is_visible: s.is_visible ? 1 : 0,
        }).eq('id', s.id)
      );
    }
    await recordAudit(ctx.env, staff, 'update_homepage_sections', 'homepage', 'all');
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'announcement-bar' && method === 'PUT') {
    const body = await readJsonBody<any>(ctx.request);
    await mustExec(db.from('announcement_bars').update(body).gt('id', 0));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'theme-background' && method === 'PUT') {
    const body = await readJsonBody<Record<string, unknown>>(ctx.request);
    for (const [k, v] of Object.entries(body)) {
      await db.from('settings').upsert({ key: k, value: String(v ?? '') }, { onConflict: 'key' });
    }
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'content' && method === 'GET') {
    const [sections, bars, blogPosts, menus, menuItems, pages] = await Promise.all([
      must<any[]>(db.from('homepage_sections').select('*').order('position', { ascending: true })),
      must<any[]>(db.from('announcement_bars').select('*').limit(1)),
      must<any[]>(db.from('blog_posts').select('*').order('id', { ascending: false })),
      must<any[]>(db.from('menus').select('*').order('id', { ascending: true })),
      must<any[]>(db.from('menu_items').select('*').order('position', { ascending: true })),
      must<any[]>(db.from('pages').select('*').order('id', { ascending: true })),
    ]);
    return json(
      {
        homepageSections: sections.map((s) => ({ ...s, content: safeJsonParse(s.content, {}) })),
        announcementBar: bars[0] || null,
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

  // --- Settings ---
  if (sub === 'settings' && method === 'GET') {
    const settings = await getAllSettings(ctx.env);
    return json({ settings }, 200, {}, ctx.request);
  }

  if (sub === 'settings' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody<Record<string, unknown>>(ctx.request);
    for (const [key, val] of Object.entries(body)) {
      await db.from('settings').upsert({ key, value: String(val ?? '') }, { onConflict: 'key' });
    }
    await recordAudit(ctx.env, staff, 'update_settings', 'settings', 'global');
    return json({ ok: true }, 200, {}, ctx.request);
  }

  // --- Blog ---
  if (sub === 'blog' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const ins = await must<any[]>(db.from('blog_posts').insert({
      title: String(body.title || ''),
      slug: slugify(body.slug || body.title || 'post'),
      excerpt: String(body.excerpt || ''),
      content: String(body.content || ''),
      cover_image: String(body.cover_image || ''),
      author: String(body.author || staff.name),
      status: String(body.status || 'published'),
    }).select('*'));
    return json({ ok: true, post: ins[0] }, 201, {}, ctx.request);
  }

  // --- Discounts / Reviews / Marketing / Shipping ---
  if (sub === 'discounts' && method === 'GET') {
    const rows = await must<any[]>(db.from('discounts').select('*').order('id', { ascending: false }));
    return json({ discounts: rows }, 200, {}, ctx.request);
  }
  if (sub === 'discounts' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const ins = await must<any[]>(db.from('discounts').insert(body).select('*'));
    return json({ ok: true, discount: ins[0] }, 201, {}, ctx.request);
  }
  if (parts[0] === 'discounts' && parts[1]) {
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBody<any>(ctx.request);
      await mustExec(db.from('discounts').update(body).eq('id', Number(parts[1])));
      return json({ ok: true }, 200, {}, ctx.request);
    }
    if (method === 'DELETE') {
      await mustExec(db.from('discounts').delete().eq('id', Number(parts[1])));
      return json({ ok: true }, 200, {}, ctx.request);
    }
  }

  if (sub === 'reviews' && method === 'GET') {
    const rows = await must<any[]>(db.from('reviews').select('*').order('id', { ascending: false }));
    return json({ reviews: rows }, 200, {}, ctx.request);
  }
  if (parts[0] === 'reviews' && parts[1] && method === 'PATCH') {
    const body = await readJsonBody<any>(ctx.request);
    await mustExec(db.from('reviews').update(body).eq('id', Number(parts[1])));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (sub === 'marketing' && method === 'GET') {
    const [abandoned, subscribers, backInStock] = await Promise.all([
      must<any[]>(db.from('abandoned_checkouts').select('*').order('id', { ascending: false }).limit(50)),
      must<any[]>(db.from('newsletter_subscribers').select('*').order('id', { ascending: false }).limit(100)),
      must<any[]>(db.from('back_in_stock_requests').select('*').order('id', { ascending: false }).limit(50)),
    ]);
    return json({ abandonedCheckouts: abandoned, subscribers, backInStock }, 200, {}, ctx.request);
  }

  if (sub === 'shipping-zones' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const ins = await must<any[]>(db.from('shipping_zones').insert({
      name: String(body.name || 'Zone'),
      cities: JSON.stringify(Array.isArray(body.cities) ? body.cities : []),
      flat_rate: Number(body.flat_rate || 0),
      free_above: body.free_above ? Number(body.free_above) : null,
    }).select('*'));
    return json({ ok: true, zone: ins[0] }, 201, {}, ctx.request);
  }

  if (sub === 'inventory' && method === 'GET') {
    const variants = await must<any[]>(db.from('product_variants').select('*').order('id', { ascending: true }).limit(300));
    return json({ items: variants }, 200, {}, ctx.request);
  }
  if (parts[0] === 'inventory' && parts[1] && method === 'PATCH') {
    const body = await readJsonBody<{ stock_quantity?: number }>(ctx.request);
    await mustExec(db.from('product_variants').update({ stock_quantity: Number(body.stock_quantity || 0) }).eq('id', Number(parts[1])));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  return errorJson(`Admin route not found: ${method} /api/admin/${sub}`, 404, ctx.request);
});
