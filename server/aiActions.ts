import { z } from 'zod';
import { getDb, syncProductExplicitColumns } from './db.ts';
import { type AuthedRequest, recordAudit } from './auth.ts';
import { safeJsonParse } from './catalog.ts';
import {
  type AllowedTargetTable,
  assertNoResetOrDestructiveOperation,
  assertPartialUpdateSafe,
  captureTargetSnapshot,
  computeTargetHash,
  executeWithSafetyRollback,
} from './aiSafety.ts';
import { type SupportedAiLanguage, getConfirmationQuestion } from './aiLanguage.ts';

export const ALLOWED_AI_ACTIONS = new Set([
  'update_product',
  'create_collection',
  'update_collection',
  'delete_collection',
  'reorder_collection',
  'update_banner',
  'update_announcement_bar',
  'update_policy_text',
  'update_footer_popup',
  'update_theme_setting',
  'update_contact_info',
] as const);

export type AllowedAiActionName =
  | 'update_product'
  | 'create_collection'
  | 'update_collection'
  | 'delete_collection'
  | 'reorder_collection'
  | 'update_banner'
  | 'update_announcement_bar'
  | 'update_policy_text'
  | 'update_footer_popup'
  | 'update_theme_setting'
  | 'update_contact_info';

export interface PreparedActionCard {
  mode: 'data';
  action: AllowedAiActionName;
  targetTable: AllowedTargetTable;
  targetId: string | number;
  target: Record<string, unknown>;
  changes: Record<string, unknown>;
  old_value: Record<string, unknown>;
  new_value: Record<string, unknown>;
  target_hash: string;
  summary: string;
  is_dangerous: boolean;
  warning?: string;
  action_status: 'pending' | 'confirmed' | 'cancelled' | 'applied' | 'failed';
}

const safeImageUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (u) => u.startsWith('svg:') || /^https?:\/\//i.test(u),
    'Image URL must be an https:// Supabase Storage URL or studio svg icon.'
  );

const targetSchema = z.object({
  id: z.number().int().positive().optional(),
  slug: z.string().trim().min(1).max(120).optional(),
  slideIndex: z.number().int().min(0).max(20).optional(),
});

const proposalEnvelopeSchema = z.object({
  actionName: z.enum([
    'update_product',
    'create_collection',
    'update_collection',
    'delete_collection',
    'reorder_collection',
    'update_banner',
    'update_announcement_bar',
    'update_policy_text',
    'update_footer_popup',
    'update_theme_setting',
    'update_contact_info',
  ]),
  target: targetSchema.default({}),
  changes: z.record(z.string(), z.unknown()).default({}),
  summary: z.string().trim().min(2).max(400),
});

function slugifyTitle(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `collection-${Date.now().toString().slice(-4)}`
  );
}

function getDeleteCollectionWarning(lang: SupportedAiLanguage, title: string): string {
  if (lang === 'ur') {
    return `انتباہ: "${title}" کلیکشن حذف ہو جائے گی (اس میں موجود پروڈکٹس محفوظ رہیں گی)۔ تصدیق سے پہلے تسلی کر لیں۔`;
  }
  if (lang === 'roman_urdu') {
    return `Warning: "${title}" collection delete ho jayegi (is ke andar products mehfooz rahengi). Confirm karne se pehle tasalli kar lein.`;
  }
  return `Warning: This will permanently remove collection "${title}" (products inside will remain intact). Please verify before confirming.`;
}

async function resolveProductRow(target: { id?: number; slug?: string }): Promise<any | null> {
  const supabase = getDb();
  if (target.id) {
    const { data } = await supabase.from('products').select('*').eq('id', target.id).maybeSingle();
    return data || null;
  }
  if (target.slug) {
    const { data: bySlug } = await supabase.from('products').select('*').eq('slug', target.slug).maybeSingle();
    if (bySlug) return bySlug;
    const { data: byTitle } = await supabase.from('products').select('*').ilike('title', target.slug).maybeSingle();
    return byTitle || null;
  }
  return null;
}

async function resolveCollectionRow(target: { id?: number; slug?: string }): Promise<any | null> {
  const supabase = getDb();
  if (target.id) {
    const { data } = await supabase.from('collections').select('*').eq('id', target.id).maybeSingle();
    return data || null;
  }
  if (target.slug) {
    const { data: bySlug } = await supabase.from('collections').select('*').eq('slug', target.slug).maybeSingle();
    if (bySlug) return bySlug;
    const { data: byTitle } = await supabase.from('collections').select('*').ilike('title', target.slug).maybeSingle();
    return byTitle || null;
  }
  return null;
}

async function resolvePolicyPageRow(target: { id?: number; slug?: string }): Promise<any | null> {
  const supabase = getDb();
  const allowedSlugs = new Set(['faq', 'shipping-policy', 'return-policy', 'privacy-policy', 'terms']);
  if (target.id) {
    const { data: row } = await supabase.from('pages').select('*').eq('id', target.id).maybeSingle();
    return row && allowedSlugs.has(row.slug) ? row : null;
  }
  if (target.slug) {
    const raw = target.slug.toLowerCase().trim();
    const aliasMap: Record<string, string> = {
      shipping: 'shipping-policy',
      'shipping-policy': 'shipping-policy',
      returns: 'return-policy',
      return: 'return-policy',
      'return-policy': 'return-policy',
      faq: 'faq',
      faqs: 'faq',
      privacy: 'privacy-policy',
      'privacy-policy': 'privacy-policy',
      terms: 'terms',
      'terms-of-service': 'terms',
    };
    const resolvedSlug = aliasMap[raw] || raw;
    if (!allowedSlugs.has(resolvedSlug)) return null;
    const { data } = await supabase.from('pages').select('*').eq('slug', resolvedSlug).maybeSingle();
    return data || null;
  }
  return null;
}

export async function validateAndPrepareActionProposal(
  rawAction: unknown,
  lang: SupportedAiLanguage
): Promise<{ ok: true; proposal: PreparedActionCard; confirmQuestion: string } | { ok: false; reason: string }> {
  const envParsed = proposalEnvelopeSchema.safeParse(rawAction);
  if (!envParsed.success) {
    return {
      ok: false,
      reason: 'Structured action failed validation schema. Please specify the exact target and fields to update.',
    };
  }

  const supabase = getDb();
  const { actionName, target, changes, summary } = envParsed.data;
  try {
    assertNoResetOrDestructiveOperation(JSON.stringify({ actionName, target, changes }));
  } catch (err: any) {
    return { ok: false, reason: err?.message || 'Action blocked by safety guard.' };
  }

  if (actionName === 'update_product') {
    const prod = await resolveProductRow(target);
    if (!prod) {
      return {
        ok: false,
        reason:
          lang === 'ur'
            ? 'متعلقہ پروڈکٹ نہیں ملی۔ براہ کرم پروڈکٹ کا درست ID یا نام بتائیں۔'
            : lang === 'roman_urdu'
            ? 'Requested product nahi mili. Barah-e-karam product ka sahi ID ya naam batayein.'
            : 'Target product could not be found. Please clarify which product ID or title you want to update.',
      };
    }

    const schema = z
      .object({
        title: z.string().trim().min(2).max(160).optional(),
        description: z.string().trim().max(4000).optional(),
        price: z.number().int().min(1).max(10_000_000).optional(),
        compareAtPrice: z.number().int().min(0).max(10_000_000).nullable().optional(),
        stockQuantity: z.number().int().min(0).max(100_000).optional(),
        status: z.enum(['active', 'draft', 'archived']).optional(),
        images: z.array(safeImageUrlSchema).min(1).max(12).optional(),
      })
      .strict();

    const rawNormalized: Record<string, unknown> = {};
    if (changes.title !== undefined) rawNormalized.title = String(changes.title);
    else if (changes.name !== undefined) rawNormalized.title = String(changes.name);
    if (changes.description !== undefined) rawNormalized.description = String(changes.description);
    if (changes.price !== undefined) rawNormalized.price = Math.round(Number(changes.price));
    if (changes.compareAtPrice !== undefined) {
      rawNormalized.compareAtPrice =
        changes.compareAtPrice === null ? null : Math.round(Number(changes.compareAtPrice));
    }
    if (changes.stockQuantity !== undefined) rawNormalized.stockQuantity = Math.round(Number(changes.stockQuantity));
    else if (changes.stock !== undefined) rawNormalized.stockQuantity = Math.round(Number(changes.stock));
    if (changes.status !== undefined) rawNormalized.status = changes.status;
    else if (changes.visibility !== undefined) {
      const vis = String(changes.visibility).toLowerCase().trim();
      if (vis === 'visible' || vis === 'published' || vis === 'active') rawNormalized.status = 'active';
      else if (vis === 'hidden' || vis === 'draft') rawNormalized.status = 'draft';
      else if (vis === 'archived') rawNormalized.status = 'archived';
    }
    if (changes.images !== undefined) rawNormalized.images = changes.images;

    const cParsed = schema.safeParse(rawNormalized);
    if (!cParsed.success || Object.keys(cParsed.data).length === 0) {
      return {
        ok: false,
        reason:
          lang === 'ur'
            ? 'پروڈکٹ میں تبدیلی کی درست تفصیل درکار ہے (مثلاً قیمت، نام، تفصیل یا سٹاک)۔'
            : lang === 'roman_urdu'
            ? 'Product update ke liye valid field (price, title, description, stock ya visibility) batayein.'
            : 'Please provide at least one valid product field (title, price, description, stock, images, or status).',
      };
    }

    const snapshot = await captureTargetSnapshot('products', prod.id);
    if (!snapshot) return { ok: false, reason: 'Failed to snapshot target product.' };

    const variants = Array.isArray(snapshot.variants) ? (snapshot.variants as any[]) : [];
    const images = Array.isArray(snapshot.images) ? (snapshot.images as any[]) : [];

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    const c = cParsed.data;

    if (c.title !== undefined) {
      oldVal.title = prod.title;
      newVal.title = c.title;
    }
    if (c.description !== undefined) {
      oldVal.description = prod.description;
      newVal.description = c.description;
    }
    if (c.status !== undefined) {
      oldVal.status = prod.status;
      newVal.status = c.status;
    }
    if (c.price !== undefined) {
      oldVal.price = variants[0]?.price ?? null;
      newVal.price = c.price;
    }
    if (c.compareAtPrice !== undefined) {
      oldVal.compareAtPrice = variants[0]?.compare_at_price ?? null;
      newVal.compareAtPrice = c.compareAtPrice;
    }
    if (c.stockQuantity !== undefined) {
      oldVal.stockQuantity = variants.reduce((sum, v) => sum + Number(v.stock_quantity || 0), 0);
      newVal.stockQuantity = c.stockQuantity;
    }
    if (c.images !== undefined) {
      oldVal.images = images.map((im) => im.url);
      newVal.images = c.images;
    }

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_product',
        targetTable: 'products',
        targetId: prod.id,
        target: { id: prod.id, slug: prod.slug },
        changes: c,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'create_collection') {
    const rawTitle = String(changes.title ?? changes.name ?? '').trim();
    const schema = z.object({
      title: z.string().trim().min(2, 'Collection name must be at least 2 characters.').max(100),
      description: z.string().trim().max(500).optional(),
      sortOrder: z.number().int().min(0).max(500).optional(),
    });
    const parsedCol = schema.safeParse({
      title: rawTitle,
      description: changes.description !== undefined ? String(changes.description) : undefined,
      sortOrder: changes.sortOrder !== undefined ? Number(changes.sortOrder) : undefined,
    });
    if (!parsedCol.success) {
      return {
        ok: false,
        reason: parsedCol.error.issues[0]?.message || 'Collection name is required to create a collection.',
      };
    }

    const baseSlug = slugifyTitle(parsedCol.data.title);
    const { data: existingSlug } = await supabase.from('collections').select('id').eq('slug', baseSlug).maybeSingle();
    const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
    const { data: allSortRows, count: colsCount } = await supabase
      .from('collections')
      .select('sort_order', { count: 'exact' });
    const maxSort = (allSortRows || []).reduce((m, r: any) => Math.max(m, Number(r.sort_order || 0)), 0);
    const nextSort = parsedCol.data.sortOrder ?? maxSort + 1;

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'create_collection',
        targetTable: 'collections',
        targetId: 'new',
        target: { slug: finalSlug },
        changes: {
          title: parsedCol.data.title,
          slug: finalSlug,
          description: parsedCol.data.description || '',
          sort_order: nextSort,
        },
        old_value: { exists: false },
        new_value: {
          title: parsedCol.data.title,
          slug: finalSlug,
          description: parsedCol.data.description || '',
          sort_order: nextSort,
        },
        target_hash: computeTargetHash({ count: Number(colsCount || 0) }),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_collection') {
    const col = await resolveCollectionRow(target);
    if (!col) {
      return {
        ok: false,
        reason:
          lang === 'ur'
            ? 'متعلقہ کلیکشن نہیں ملی۔ براہ کرم کلیکشن کا درست نام یا ID بتائیں۔'
            : lang === 'roman_urdu'
            ? 'Requested collection nahi mili. Barah-e-karam collection ka sahi naam ya ID batayein.'
            : 'Target collection could not be found. Please specify the exact collection ID or title.',
      };
    }

    const rawTitle = changes.name ?? changes.title;
    const normalized: Record<string, unknown> = {};
    if (rawTitle !== undefined && String(rawTitle).trim()) normalized.title = String(rawTitle).trim();
    if (changes.description !== undefined) normalized.description = String(changes.description).trim();
    if (changes.sortOrder !== undefined && Number.isFinite(Number(changes.sortOrder))) {
      normalized.sort_order = Math.round(Number(changes.sortOrder));
    }

    try {
      assertPartialUpdateSafe('collections', col.id, normalized, new Set(['title', 'description', 'sort_order']));
    } catch (err: any) {
      return { ok: false, reason: err?.message || 'Please provide valid collection fields to update.' };
    }

    const snapshot = await captureTargetSnapshot('collections', col.id);
    if (!snapshot) return { ok: false, reason: 'Unable to snapshot collection.' };

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    if (normalized.title !== undefined) {
      oldVal.title = col.title;
      newVal.title = normalized.title;
    }
    if (normalized.description !== undefined) {
      oldVal.description = col.description;
      newVal.description = normalized.description;
    }
    if (normalized.sort_order !== undefined) {
      oldVal.sort_order = col.sort_order;
      newVal.sort_order = normalized.sort_order;
    }

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_collection',
        targetTable: 'collections',
        targetId: col.id,
        target: { id: col.id, slug: col.slug },
        changes: normalized,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'delete_collection') {
    const col = await resolveCollectionRow(target);
    if (!col) {
      return {
        ok: false,
        reason:
          lang === 'ur'
            ? 'حذف کرنے کے لیے کلیکشن نہیں ملی۔'
            : lang === 'roman_urdu'
            ? 'Delete karne ke liye collection nahi mili.'
            : 'Target collection to delete was not found.',
      };
    }
    const snapshot = await captureTargetSnapshot('collections', col.id);
    if (!snapshot) return { ok: false, reason: 'Unable to snapshot collection.' };

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'delete_collection',
        targetTable: 'collections',
        targetId: col.id,
        target: { id: col.id, slug: col.slug },
        changes: { deleteId: col.id },
        old_value: { id: col.id, title: col.title, slug: col.slug },
        new_value: { deleted: true },
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: true,
        warning: getDeleteCollectionWarning(lang, col.title),
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'reorder_collection') {
    const col = await resolveCollectionRow(target);
    if (!col) {
      return {
        ok: false,
        reason: 'Target collection to reorder was not found. Please specify the collection name or ID.',
      };
    }
    const nextOrder = Number(changes.sortOrder);
    if (!Number.isInteger(nextOrder) || nextOrder < 0 || nextOrder > 500) {
      return { ok: false, reason: 'A valid non-negative sortOrder position is required.' };
    }
    const { data: allCols } = await supabase
      .from('collections')
      .select('id, title, sort_order')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'reorder_collection',
        targetTable: 'collections',
        targetId: col.id,
        target: { id: col.id, slug: col.slug },
        changes: { sort_order: nextOrder },
        old_value: { title: col.title, sort_order: col.sort_order },
        new_value: { title: col.title, sort_order: nextOrder },
        target_hash: computeTargetHash({ order: allCols || [] }),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_banner') {
    const { data: heroRow } = await supabase.from('homepage_sections').select('*').eq('type', 'hero').maybeSingle();
    if (!heroRow) return { ok: false, reason: 'Hero banner section not found.' };

    const slideIdx = Math.max(0, Math.min(10, Number(target.slideIndex ?? 0)));
    const heroContent = safeJsonParse<any>(heroRow.content, {});
    const slides = Array.isArray(heroContent.slides) ? heroContent.slides : [];
    const currentSlide = slides[slideIdx] || slides[0] || {};

    const schema = z
      .object({
        eyebrow: z.string().trim().min(1).max(100).optional(),
        heading: z.string().trim().min(2).max(160).optional(),
        subheading: z.string().trim().max(400).optional(),
        buttonText: z.string().trim().min(1).max(60).optional(),
        buttonLink: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .refine((v) => v.startsWith('/'), 'Button link must be an internal path starting with /')
          .optional(),
      })
      .strict();

    const rawBanner: Record<string, unknown> = {};
    if (changes.eyebrow !== undefined) rawBanner.eyebrow = String(changes.eyebrow);
    if (changes.heading !== undefined) rawBanner.heading = String(changes.heading);
    else if (changes.title !== undefined) rawBanner.heading = String(changes.title);
    if (changes.subheading !== undefined) rawBanner.subheading = String(changes.subheading);
    else if (changes.description !== undefined) rawBanner.subheading = String(changes.description);
    if (changes.buttonText !== undefined) rawBanner.buttonText = String(changes.buttonText);
    if (changes.buttonLink !== undefined) rawBanner.buttonLink = String(changes.buttonLink);

    const parsedBanner = schema.safeParse(rawBanner);
    if (!parsedBanner.success || Object.keys(parsedBanner.data).length === 0) {
      return {
        ok: false,
        reason: 'Please provide at least one valid banner text field (eyebrow, heading, subheading, buttonText, or buttonLink).',
      };
    }

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    const b = parsedBanner.data;

    if (b.eyebrow !== undefined) {
      oldVal.eyebrow = currentSlide.eyebrow ?? heroContent.eyebrow ?? '';
      newVal.eyebrow = b.eyebrow;
    }
    if (b.heading !== undefined) {
      oldVal.heading = currentSlide.heading ?? heroRow.title ?? '';
      newVal.heading = b.heading;
    }
    if (b.subheading !== undefined) {
      oldVal.subheading = currentSlide.subheading ?? heroRow.subtitle ?? '';
      newVal.subheading = b.subheading;
    }
    if (b.buttonText !== undefined) {
      oldVal.buttonText = currentSlide.buttonText ?? heroContent.ctaText ?? '';
      newVal.buttonText = b.buttonText;
    }
    if (b.buttonLink !== undefined) {
      oldVal.buttonLink = currentSlide.buttonLink ?? heroContent.ctaUrl ?? '/collections/all';
      newVal.buttonLink = b.buttonLink;
    }

    const snapshot = await captureTargetSnapshot('homepage_sections', heroRow.id);
    if (!snapshot) return { ok: false, reason: 'Failed to snapshot hero banner section.' };

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_banner',
        targetTable: 'homepage_sections',
        targetId: heroRow.id,
        target: { id: heroRow.id, slideIndex: slideIdx },
        changes: b,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_announcement_bar') {
    const { data: row } = await supabase
      .from('site_settings')
      .select('announcement_messages, announcement_config')
      .eq('id', 1)
      .maybeSingle();
    if (!row) return { ok: false, reason: 'Site settings row missing.' };

    const currMessages = safeJsonParse<string[]>(row.announcement_messages, []);
    const currConfig = safeJsonParse<any>(row.announcement_config, {
      enabled: true,
      bg_color: '#18181B',
      text_color: '#FAF9F6',
    });

    const schema = z
      .object({
        announcementMessages: z.array(z.string().trim().min(2).max(180)).min(1).max(8).optional(),
        announcementEnabled: z.boolean().optional(),
      })
      .strict();

    const rawAnn: Record<string, unknown> = {};
    if (changes.announcementMessages !== undefined) rawAnn.announcementMessages = changes.announcementMessages;
    else if (typeof changes.title === 'string' && changes.title.trim()) rawAnn.announcementMessages = [changes.title.trim()];
    if (changes.announcementEnabled !== undefined) rawAnn.announcementEnabled = Boolean(changes.announcementEnabled);

    const parsedAnn = schema.safeParse(rawAnn);
    if (!parsedAnn.success || Object.keys(parsedAnn.data).length === 0) {
      return {
        ok: false,
        reason: 'Please provide announcementMessages (non-empty text list) or announcementEnabled flag.',
      };
    }

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    if (parsedAnn.data.announcementMessages !== undefined) {
      oldVal.announcement_messages = currMessages;
      newVal.announcement_messages = parsedAnn.data.announcementMessages;
    }
    if (parsedAnn.data.announcementEnabled !== undefined) {
      oldVal.announcement_enabled = Boolean(currConfig.enabled);
      newVal.announcement_enabled = parsedAnn.data.announcementEnabled;
    }

    const snapshot = await captureTargetSnapshot('site_settings', 1);
    if (!snapshot) return { ok: false, reason: 'Failed to snapshot site settings.' };

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_announcement_bar',
        targetTable: 'site_settings',
        targetId: 1,
        target: { id: 1 },
        changes: parsedAnn.data,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_policy_text') {
    const pageRow = await resolvePolicyPageRow(target);
    if (!pageRow) {
      return {
        ok: false,
        reason: 'Please specify a valid policy page (shipping-policy, return-policy, faq, privacy-policy, or terms).',
      };
    }

    const schema = z
      .object({
        title: z.string().trim().min(2).max(160).optional(),
        content: z.string().trim().min(10).max(12_000).optional(),
      })
      .strict();

    const rawPage: Record<string, unknown> = {};
    if (changes.pageTitle !== undefined) rawPage.title = String(changes.pageTitle);
    else if (changes.title !== undefined) rawPage.title = String(changes.title);
    if (changes.pageContent !== undefined) rawPage.content = String(changes.pageContent);
    else if (changes.description !== undefined) rawPage.content = String(changes.description);

    const parsedPage = schema.safeParse(rawPage);
    if (!parsedPage.success || Object.keys(parsedPage.data).length === 0) {
      return { ok: false, reason: 'Please provide page title or policy content text to update.' };
    }

    assertPartialUpdateSafe('pages', pageRow.id, parsedPage.data, new Set(['title', 'content']));
    const snapshot = await captureTargetSnapshot('pages', pageRow.id);
    if (!snapshot) return { ok: false, reason: 'Unable to snapshot policy page.' };

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    if (parsedPage.data.title !== undefined) {
      oldVal.title = pageRow.title;
      newVal.title = parsedPage.data.title;
    }
    if (parsedPage.data.content !== undefined) {
      oldVal.content = pageRow.content;
      newVal.content = parsedPage.data.content;
    }

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_policy_text',
        targetTable: 'pages',
        targetId: pageRow.id,
        target: { id: pageRow.id, slug: pageRow.slug },
        changes: parsedPage.data,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_footer_popup') {
    if (target.slug && (await resolvePolicyPageRow(target))) {
      return validateAndPrepareActionProposal({ actionName: 'update_policy_text', target, changes, summary }, lang);
    }

    const { data: settingsRow } = await supabase
      .from('site_settings')
      .select('popup_enabled, popup_title, popup_subtitle, popup_discount_code')
      .eq('id', 1)
      .maybeSingle();
    if (!settingsRow) return { ok: false, reason: 'Site settings not found.' };

    const schema = z
      .object({
        popup_enabled: z.number().int().min(0).max(1).optional(),
        popup_title: z.string().trim().min(2).max(160).optional(),
        popup_subtitle: z.string().trim().min(2).max(400).optional(),
        popup_discount_code: z.string().trim().max(40).optional(),
      })
      .strict();

    const rawPopup: Record<string, unknown> = {};
    if (changes.popupEnabled !== undefined) rawPopup.popup_enabled = changes.popupEnabled ? 1 : 0;
    if (changes.popupTitle !== undefined) rawPopup.popup_title = String(changes.popupTitle);
    else if (changes.title !== undefined) rawPopup.popup_title = String(changes.title);
    if (changes.popupSubtitle !== undefined) rawPopup.popup_subtitle = String(changes.popupSubtitle);
    else if (changes.description !== undefined) rawPopup.popup_subtitle = String(changes.description);
    if (changes.popupDiscountCode !== undefined) rawPopup.popup_discount_code = String(changes.popupDiscountCode).toUpperCase();

    const parsedPopup = schema.safeParse(rawPopup);
    if (!parsedPopup.success || Object.keys(parsedPopup.data).length === 0) {
      return { ok: false, reason: 'Please provide popup title, subtitle, discount code, or enabled status.' };
    }

    assertPartialUpdateSafe(
      'site_settings',
      1,
      parsedPopup.data,
      new Set(['popup_enabled', 'popup_title', 'popup_subtitle', 'popup_discount_code'])
    );
    const snapshot = await captureTargetSnapshot('site_settings', 1);
    if (!snapshot) return { ok: false, reason: 'Failed to snapshot site settings.' };

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsedPopup.data)) {
      oldVal[k] = (settingsRow as any)[k];
      newVal[k] = v;
    }

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_footer_popup',
        targetTable: 'site_settings',
        targetId: 1,
        target: { id: 1 },
        changes: parsedPopup.data,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_theme_setting') {
    const { data: row } = await supabase
      .from('site_settings')
      .select('primary_color, secondary_color, bg_color, store_name, logo_text')
      .eq('id', 1)
      .maybeSingle();
    if (!row) return { ok: false, reason: 'Site settings not found.' };

    const hexRegex = /^#[0-9A-Fa-f]{6}$/;
    const schema = z
      .object({
        primary_color: z.string().trim().regex(hexRegex, 'Primary color must be a #RRGGBB hex value.').optional(),
        secondary_color: z.string().trim().regex(hexRegex, 'Secondary color must be a #RRGGBB hex value.').optional(),
        bg_color: z.string().trim().regex(hexRegex, 'Background color must be a #RRGGBB hex value.').optional(),
        store_name: z.string().trim().min(2).max(120).optional(),
        logo_text: z.string().trim().min(2).max(80).optional(),
      })
      .strict();

    const rawTheme: Record<string, unknown> = {};
    if (changes.primaryColor !== undefined) rawTheme.primary_color = String(changes.primaryColor);
    if (changes.secondaryColor !== undefined) rawTheme.secondary_color = String(changes.secondaryColor);
    if (changes.bgColor !== undefined) rawTheme.bg_color = String(changes.bgColor);
    if (changes.storeName !== undefined) rawTheme.store_name = String(changes.storeName);
    if (changes.logoText !== undefined) rawTheme.logo_text = String(changes.logoText);

    const parsedTheme = schema.safeParse(rawTheme);
    if (!parsedTheme.success || Object.keys(parsedTheme.data).length === 0) {
      return {
        ok: false,
        reason: parsedTheme.success
          ? 'Please specify a valid theme setting (primaryColor, secondaryColor, bgColor, storeName, or logoText).'
          : parsedTheme.error.issues[0]?.message || 'Invalid theme value.',
      };
    }

    assertPartialUpdateSafe(
      'site_settings',
      1,
      parsedTheme.data,
      new Set(['primary_color', 'secondary_color', 'bg_color', 'store_name', 'logo_text'])
    );
    const snapshot = await captureTargetSnapshot('site_settings', 1);
    if (!snapshot) return { ok: false, reason: 'Failed to snapshot site settings.' };

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsedTheme.data)) {
      oldVal[k] = (row as any)[k];
      newVal[k] = v;
    }

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_theme_setting',
        targetTable: 'site_settings',
        targetId: 1,
        target: { id: 1 },
        changes: parsedTheme.data,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  if (actionName === 'update_contact_info') {
    const { data: row } = await supabase
      .from('site_settings')
      .select('contact_email, contact_phone, whatsapp_number, address')
      .eq('id', 1)
      .maybeSingle();
    if (!row) return { ok: false, reason: 'Site settings not found.' };

    const schema = z
      .object({
        contact_email: z.string().trim().email('Please provide a valid email address.').max(140).optional(),
        contact_phone: z.string().trim().min(7).max(40).optional(),
        whatsapp_number: z.string().trim().min(7).max(40).optional(),
        address: z.string().trim().min(3).max(300).optional(),
      })
      .strict();

    const rawContact: Record<string, unknown> = {};
    if (changes.contactEmail !== undefined) rawContact.contact_email = String(changes.contactEmail);
    if (changes.contactPhone !== undefined) rawContact.contact_phone = String(changes.contactPhone);
    if (changes.whatsappNumber !== undefined) rawContact.whatsapp_number = String(changes.whatsappNumber);
    if (changes.address !== undefined) rawContact.address = String(changes.address);

    const parsedContact = schema.safeParse(rawContact);
    if (!parsedContact.success || Object.keys(parsedContact.data).length === 0) {
      return {
        ok: false,
        reason: parsedContact.success
          ? 'Please provide contactEmail, contactPhone, whatsappNumber, or address to update.'
          : parsedContact.error.issues[0]?.message || 'Invalid contact value.',
      };
    }

    assertPartialUpdateSafe(
      'site_settings',
      1,
      parsedContact.data,
      new Set(['contact_email', 'contact_phone', 'whatsapp_number', 'address'])
    );
    const snapshot = await captureTargetSnapshot('site_settings', 1);
    if (!snapshot) return { ok: false, reason: 'Failed to snapshot site settings.' };

    const oldVal: Record<string, unknown> = {};
    const newVal: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsedContact.data)) {
      oldVal[k] = (row as any)[k];
      newVal[k] = v;
    }

    return {
      ok: true,
      proposal: {
        mode: 'data',
        action: 'update_contact_info',
        targetTable: 'site_settings',
        targetId: 1,
        target: { id: 1 },
        changes: parsedContact.data,
        old_value: oldVal,
        new_value: newVal,
        target_hash: computeTargetHash(snapshot),
        summary,
        is_dangerous: false,
        action_status: 'pending',
      },
      confirmQuestion: getConfirmationQuestion(lang),
    };
  }

  return { ok: false, reason: `Action "${actionName}" is not in the allow-list.` };
}

export async function executePreparedAction(params: {
  proposal: PreparedActionCard;
  commandText: string;
  staff: NonNullable<AuthedRequest['staff']>;
}) {
  const { proposal, commandText, staff } = params;
  if (!ALLOWED_AI_ACTIONS.has(proposal.action)) {
    throw new Error(`Action "${proposal.action}" is not allow-listed.`);
  }

  const supabase = getDb();

  const result = await executeWithSafetyRollback<Record<string, unknown>, Record<string, unknown>>({
    staff,
    mode: 'data',
    commandText,
    actionName: proposal.action,
    targetTable: proposal.targetTable,
    targetId: proposal.targetId,
    actionPayload: {
      action: proposal.action,
      target: proposal.target,
      changes: proposal.changes,
    },
    summary: proposal.summary,
    expectedTargetHash: proposal.target_hash,
    captureSnapshot: async () => {
      if (proposal.action === 'create_collection') {
        const { count } = await supabase.from('collections').select('*', { count: 'exact', head: true });
        return { count: Number(count || 0) };
      }
      if (proposal.action === 'reorder_collection') {
        const { data: order } = await supabase
          .from('collections')
          .select('id, title, sort_order')
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true });
        return { order: order || [] };
      }
      return captureTargetSnapshot(proposal.targetTable, proposal.targetId);
    },
    applyMutation: async () => {
      const tid = Number(proposal.targetId);
      const ch = proposal.changes;
      const nowIso = new Date().toISOString();

      if (proposal.action === 'update_product') {
        const appliedNew: Record<string, unknown> = {};
        const updates: Record<string, unknown> = {};

        if (ch.title !== undefined) {
          updates.title = ch.title;
          updates.name = ch.title;
          appliedNew.title = ch.title;
        }
        if (ch.description !== undefined) {
          updates.description = ch.description;
          appliedNew.description = ch.description;
        }
        if (ch.status !== undefined) {
          updates.status = ch.status;
          appliedNew.status = ch.status;
        }
        if (Object.keys(updates).length > 0) {
          updates.updated_at = nowIso;
          await supabase.from('products').update(updates).eq('id', tid);
        }

        if (ch.price !== undefined || ch.compareAtPrice !== undefined || ch.stockQuantity !== undefined) {
          const { data: variants } = await supabase
            .from('product_variants')
            .select('*')
            .eq('product_id', tid)
            .order('id', { ascending: true });
          const updatedVariants: Array<{ id: number; price: number; compare_at_price: number | null; stock_quantity: number }> = [];
          for (const v of variants || []) {
            const nextPrice = ch.price !== undefined ? Number(ch.price) : v.price;
            const nextCompare = ch.compareAtPrice !== undefined ? ch.compareAtPrice : v.compare_at_price;
            const nextStock = ch.stockQuantity !== undefined ? Number(ch.stockQuantity) : v.stock_quantity;
            await supabase
              .from('product_variants')
              .update({
                price: nextPrice,
                compare_at_price: nextCompare,
                stock_quantity: nextStock,
                updated_at: nowIso,
              })
              .eq('id', v.id);
            updatedVariants.push({
              id: v.id,
              price: nextPrice,
              compare_at_price: (nextCompare as number | null) ?? null,
              stock_quantity: nextStock,
            });
          }
          appliedNew.variants = updatedVariants;
        }

        if (Array.isArray(ch.images)) {
          const { data: prod } = await supabase.from('products').select('title').eq('id', tid).maybeSingle();
          await supabase.from('product_images').delete().eq('product_id', tid);
          if (ch.images.length > 0) {
            await supabase.from('product_images').insert(
              ch.images.map((url: unknown, idx: number) => ({
                product_id: tid,
                url: String(url),
                alt_text: prod?.title || '',
                position: idx,
                focal_x: 50,
                focal_y: 0,
              }))
            );
          }
          appliedNew.images = ch.images;
        }

        await syncProductExplicitColumns(tid);
        return appliedNew;
      }

      if (proposal.action === 'create_collection') {
        const { data: inserted, error } = await supabase
          .from('collections')
          .insert({
            title: ch.title,
            slug: ch.slug,
            description: ch.description || '',
            image: '',
            type: 'manual',
            rules: '[]',
            seo_title: ch.title,
            seo_description: '',
            sort_order: Number(ch.sort_order || 0),
          })
          .select('id, title, slug')
          .single();
        if (error || !inserted) throw new Error(error?.message || 'Unable to create collection');
        return { id: inserted.id, title: inserted.title, slug: inserted.slug };
      }

      if (proposal.action === 'update_collection') {
        const updates: Record<string, unknown> = { updated_at: nowIso };
        const appliedNew: Record<string, unknown> = {};
        for (const field of ['title', 'description', 'sort_order'] as const) {
          if (ch[field] !== undefined) {
            updates[field] = ch[field];
            appliedNew[field] = ch[field];
          }
        }
        await supabase.from('collections').update(updates).eq('id', tid);
        return appliedNew;
      }

      if (proposal.action === 'delete_collection') {
        await supabase.from('collection_products').delete().eq('collection_id', tid);
        await supabase.from('collections').delete().eq('id', tid);
        return { deleted: true, id: tid };
      }

      if (proposal.action === 'reorder_collection') {
        await supabase
          .from('collections')
          .update({ sort_order: Number(ch.sort_order), updated_at: nowIso })
          .eq('id', tid);
        return { id: tid, sort_order: Number(ch.sort_order) };
      }

      if (proposal.action === 'update_banner') {
        const { data: heroRow } = await supabase.from('homepage_sections').select('*').eq('id', tid).maybeSingle();
        if (!heroRow) throw new Error('Hero banner section not found');
        const content = safeJsonParse<any>(heroRow.content, {});
        const hasSlides = Array.isArray(content.slides) && content.slides.length > 0;
        const slides = hasSlides ? [...content.slides] : [];
        const slideIdx = hasSlides ? Math.max(0, Math.min(slides.length - 1, Number(proposal.target?.slideIndex ?? 0))) : 0;
        const targetSlide = hasSlides ? { ...(slides[slideIdx] || {}) } : null;

        let nextTitle = heroRow.title;
        let nextSubtitle = heroRow.subtitle;

        if (ch.eyebrow !== undefined) {
          if (targetSlide) targetSlide.eyebrow = ch.eyebrow;
          if (slideIdx === 0) content.eyebrow = ch.eyebrow;
        }
        if (ch.heading !== undefined) {
          if (targetSlide) targetSlide.heading = ch.heading;
          if (slideIdx === 0) nextTitle = ch.heading;
        }
        if (ch.subheading !== undefined) {
          if (targetSlide) targetSlide.subheading = ch.subheading;
          if (slideIdx === 0) nextSubtitle = ch.subheading;
        }
        if (ch.buttonText !== undefined) {
          if (targetSlide) targetSlide.buttonText = ch.buttonText;
          if (slideIdx === 0) content.ctaText = ch.buttonText;
        }
        if (ch.buttonLink !== undefined) {
          if (targetSlide) targetSlide.buttonLink = ch.buttonLink;
          if (slideIdx === 0) content.ctaUrl = ch.buttonLink;
        }

        if (hasSlides && targetSlide) {
          slides[slideIdx] = targetSlide;
          content.slides = slides;
        }
        await supabase
          .from('homepage_sections')
          .update({
            title: nextTitle,
            subtitle: nextSubtitle,
            content: JSON.stringify(content),
            updated_at: nowIso,
          })
          .eq('id', tid);
        return { slideIndex: slideIdx, ...ch };
      }

      if (proposal.action === 'update_announcement_bar') {
        const { data: existing } = await supabase
          .from('site_settings')
          .select('announcement_messages, announcement_config')
          .eq('id', 1)
          .maybeSingle();
        const prevConfig = safeJsonParse<any>(existing?.announcement_config, {
          enabled: true,
          bg_color: '#18181B',
          text_color: '#FAF9F6',
        });
        const appliedNew: Record<string, unknown> = {};
        const updates: Record<string, unknown> = { updated_at: nowIso };

        if (Array.isArray(ch.announcementMessages)) {
          const encoded = JSON.stringify(ch.announcementMessages);
          updates.announcement_messages = encoded;
          appliedNew.announcement_messages = encoded;
        }
        if (ch.announcementEnabled !== undefined) {
          const nextConfig = JSON.stringify({ ...prevConfig, enabled: Boolean(ch.announcementEnabled) });
          updates.announcement_config = nextConfig;
          appliedNew.announcement_config = nextConfig;
        }
        await supabase.from('site_settings').update(updates).eq('id', 1);
        return appliedNew;
      }

      if (proposal.action === 'update_policy_text') {
        const updates: Record<string, unknown> = { updated_at: nowIso };
        const appliedNew: Record<string, unknown> = {};
        for (const f of ['title', 'content'] as const) {
          if (ch[f] !== undefined) {
            updates[f] = ch[f];
            appliedNew[f] = ch[f];
          }
        }
        await supabase.from('pages').update(updates).eq('id', tid);
        return appliedNew;
      }

      if (proposal.action === 'update_footer_popup') {
        const updates: Record<string, unknown> = { updated_at: nowIso };
        const appliedNew: Record<string, unknown> = {};
        for (const f of ['popup_enabled', 'popup_title', 'popup_subtitle', 'popup_discount_code'] as const) {
          if (ch[f] !== undefined) {
            updates[f] = ch[f];
            appliedNew[f] = ch[f];
          }
        }
        await supabase.from('site_settings').update(updates).eq('id', 1);
        return appliedNew;
      }

      if (proposal.action === 'update_theme_setting') {
        const updates: Record<string, unknown> = { updated_at: nowIso };
        const appliedNew: Record<string, unknown> = {};
        for (const f of ['primary_color', 'secondary_color', 'bg_color', 'store_name', 'logo_text'] as const) {
          if (ch[f] !== undefined) {
            updates[f] = ch[f];
            appliedNew[f] = ch[f];
          }
        }
        await supabase.from('site_settings').update(updates).eq('id', 1);
        return appliedNew;
      }

      if (proposal.action === 'update_contact_info') {
        const updates: Record<string, unknown> = { updated_at: nowIso };
        const appliedNew: Record<string, unknown> = {};
        for (const f of ['contact_email', 'contact_phone', 'whatsapp_number', 'address'] as const) {
          if (ch[f] !== undefined) {
            updates[f] = ch[f];
            appliedNew[f] = ch[f];
          }
        }
        await supabase.from('site_settings').update(updates).eq('id', 1);
        return appliedNew;
      }

      throw new Error(`Unsupported action "${proposal.action}".`);
    },
    verifyAfterApply: async () => {
      if (proposal.targetTable === 'homepage_sections') {
        const { data: sec } = await supabase
          .from('homepage_sections')
          .select('id, content')
          .eq('id', Number(proposal.targetId))
          .maybeSingle();
        if (!sec) throw new Error('Hero section missing after update.');
        JSON.parse(sec.content || '{}');
      } else if (proposal.targetTable === 'site_settings') {
        const { data: s } = await supabase
          .from('site_settings')
          .select('id, announcement_messages, announcement_config')
          .eq('id', 1)
          .maybeSingle();
        if (!s) throw new Error('Site settings row missing after update.');
        const msgs = JSON.parse(s.announcement_messages || '[]');
        if (!Array.isArray(msgs)) throw new Error('Announcement messages corrupted after update.');
        JSON.parse(s.announcement_config || '{}');
      } else if (proposal.targetTable === 'pages') {
        const { data: pg } = await supabase
          .from('pages')
          .select('id, title, content')
          .eq('id', Number(proposal.targetId))
          .maybeSingle();
        if (!pg || !pg.title) throw new Error('Policy page verification failed after update.');
      } else if (proposal.targetTable === 'products') {
        const { data: pr } = await supabase
          .from('products')
          .select('id, title')
          .eq('id', Number(proposal.targetId))
          .maybeSingle();
        if (!pr || !pr.title) throw new Error('Product verification failed after update.');
      } else if (proposal.targetTable === 'collections' && proposal.action !== 'delete_collection') {
        const targetCheckId = proposal.action === 'create_collection' ? undefined : Number(proposal.targetId);
        if (targetCheckId) {
          const { data: col } = await supabase
            .from('collections')
            .select('id, title')
            .eq('id', targetCheckId)
            .maybeSingle();
          if (!col || !col.title) throw new Error('Collection verification failed after update.');
        }
      }
    },
  });

  await recordAudit(staff, `AI_${proposal.action.toUpperCase()}`, proposal.targetTable, proposal.targetId, proposal.summary);
  return result;
}
