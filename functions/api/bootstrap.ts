import { attachCustomer } from '../_lib/auth';
import { INTERNAL_SECTION_TYPES } from '../_lib/catalog';
import { json, safeJsonParse, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import { DEFAULT_TYPOGRAPHY, normalizeTypography } from '../../src/utils/typography';
import type { PagesContext } from '../_lib/types';
import {
  SEED_COLLECTIONS,
  SEED_MENUS,
  SEED_PRODUCTS,
  SEED_SETTINGS,
  SEED_SHIPPING_ZONES,
} from '../_lib/seed';

interface SaleHighlight {
  id: number;
  title: string;
  slug: string;
  price: number;
  compare_at_price: number;
  discountPct: number;
}

function buildSaleHighlightsFromSeed(): SaleHighlight[] {
  const out: SaleHighlight[] = [];
  for (const p of SEED_PRODUCTS) {
    if (p.status !== 'active') continue;
    const v = Array.isArray(p.variants)
      ? p.variants.find((vr: any) => Number(vr.compare_at_price || 0) > Number(vr.price || 0))
      : null;
    if (!v) continue;
    const price = Number(v.price || 0);
    const compare = Number(v.compare_at_price || 0);
    if (price > 0 && compare > price) {
      out.push({
        id: p.id,
        title: String(p.title || '').trim(),
        slug: String(p.slug || '').trim(),
        price,
        compare_at_price: compare,
        discountPct: Math.round(((compare - price) / compare) * 100),
      });
    }
    if (out.length >= 6) break;
  }
  return out;
}

function buildSeedBootstrap(customer: unknown = null, configured = false, degraded = false) {
  return {
    configured,
    degraded,
    settings: SEED_SETTINGS,
    announcementBar: null,
    homepageSections: [],
    menus: SEED_MENUS,
    collections: SEED_COLLECTIONS,
    shippingZones: SEED_SHIPPING_ZONES,
    saleHighlights: buildSaleHighlightsFromSeed(),
    customer,
  };
}

function formatMenus(menus: any[], menuItems: any[]) {
  if (!Array.isArray(menus) || menus.length === 0) return SEED_MENUS;
  const itemsByMenu = new Map<number, any[]>();
  for (const it of menuItems) {
    if (it.is_visible === 0) continue;
    const arr = itemsByMenu.get(it.menu_id) || [];
    arr.push(it);
    itemsByMenu.set(it.menu_id, arr);
  }
  const byHandles = (handles: string[]) => {
    const normalized = new Set(handles.map((h) => h.toLowerCase()));
    const menu = menus.find((m) => normalized.has(String(m.handle || '').toLowerCase()));
    if (!menu) return null;
    return itemsByMenu.get(menu.id) || [];
  };
  const header = byHandles(['header']);
  const footerShop = byHandles(['footer_shop', 'footer-shop']);
  const footerHelp = byHandles(['footer_help', 'footer-help']);
  return {
    header: header && header.length > 0 ? header : SEED_MENUS.header,
    footerShop: footerShop !== null ? footerShop : SEED_MENUS.footerShop,
    footerHelp: footerHelp !== null ? footerHelp : SEED_MENUS.footerHelp,
  };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) {
    return json(buildSeedBootstrap(null, false), 200, {}, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    const [
      siteSettingsRes,
      sectionsRes,
      menusRes,
      menuItemsRes,
      collectionsRes,
      zonesRes,
      saleProductsRes,
      saleVariantsRes,
      customer,
    ] = await Promise.all([
      db.from('site_settings').select('*').eq('id', 1).maybeSingle(),
      db.from('homepage_sections').select('*').order('position', { ascending: true }).order('id', { ascending: true }),
      db.from('menus').select('*').order('id', { ascending: true }),
      db.from('menu_items').select('*').order('position', { ascending: true }).order('id', { ascending: true }),
      db.from('collections').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
      db.from('shipping_zones').select('*').order('id', { ascending: true }),
      db.from('products').select('id, title, slug, price, sale_price').eq('status', 'active').is('deleted_at', null).order('id', { ascending: false }).limit(80),
      db.from('product_variants').select('product_id, price, compare_at_price').gt('compare_at_price', 0).limit(120),
      attachCustomer(ctx.request, ctx.env).catch(() => null),
    ]);

    const siteRow = !siteSettingsRes.error && siteSettingsRes.data ? (siteSettingsRes.data as Record<string, any>) : null;
    const publicSettings: Record<string, any> = { ...SEED_SETTINGS };
    if (siteRow) {
      for (const [k, v] of Object.entries(siteRow)) {
        if (/secret|key|password|token|salt|passcode/i.test(k)) continue;
        if (k === 'announcement_messages') {
          publicSettings[k] = safeJsonParse<string[]>(v, SEED_SETTINGS.announcement_messages);
        } else if (k === 'announcement_config') {
          publicSettings[k] = safeJsonParse(v, SEED_SETTINGS.announcement_config);
        } else if (k === 'social_links') {
          publicSettings[k] = safeJsonParse(v, SEED_SETTINGS.social_links);
        } else if (k === 'payment_methods') {
          publicSettings[k] = safeJsonParse(v, SEED_SETTINGS.payment_methods);
        } else if (k === 'bank_details') {
          publicSettings[k] = safeJsonParse(v, SEED_SETTINGS.bank_details);
        } else if (v !== null && v !== undefined) {
          publicSettings[k] = v;
        }
      }
    }
    publicSettings.navy_theme_enabled = Boolean(siteRow?.navy_theme_enabled);

    // Reuse already-fetched homepage_sections rows for footer_brand & typography_config (zero extra subrequests)
    const allSectionsRaw = !sectionsRes.error && Array.isArray(sectionsRes.data) ? sectionsRes.data : [];
    const latestInternal = (type: string): Record<string, any> | null => {
      let best: any = null;
      for (const row of allSectionsRaw) {
        if (String(row?.type || '') !== type) continue;
        if (!best || Number(row.id) > Number(best.id)) best = row;
      }
      if (!best) return null;
      const parsed = safeJsonParse<Record<string, any>>(best.content, {});
      return parsed && typeof parsed === 'object' ? parsed : null;
    };
    const footerBrand = latestInternal('footer_brand');
    if (footerBrand) {
      if (typeof footerBrand.footer_logo_url === 'string') publicSettings.footer_logo_url = footerBrand.footer_logo_url;
      if (typeof footerBrand.footer_logo_text === 'string') publicSettings.footer_logo_text = footerBrand.footer_logo_text;
    }
    const typoRaw = latestInternal('typography_config');
    publicSettings.typography = typoRaw
      ? normalizeTypography(typoRaw)
      : {
          ...DEFAULT_TYPOGRAPHY,
          heading: { ...DEFAULT_TYPOGRAPHY.heading },
          subheading: { ...DEFAULT_TYPOGRAPHY.subheading },
          primary: { ...DEFAULT_TYPOGRAPHY.primary },
        };
    const navyRaw = latestInternal('navy_theme_config');
    if (navyRaw && typeof navyRaw.enabled === 'boolean') {
      publicSettings.navy_theme_enabled = navyRaw.enabled;
    } else {
      publicSettings.navy_theme_enabled = Boolean(siteRow?.navy_theme_enabled);
    }

    const sections = allSectionsRaw.filter((s: any) => !INTERNAL_SECTION_TYPES.has(String(s.type || '')));
    const formattedSections =
      sections.length > 0
        ? sections.map((s: any) => ({
            ...s,
            content: safeJsonParse<Record<string, unknown>>(s.content, {}),
          }))
        : [];

    const collections = !collectionsRes.error && Array.isArray(collectionsRes.data) ? collectionsRes.data : [];
    const formattedCollections =
      collections.length > 0
        ? collections.map((c: any) => ({
            ...c,
            rules: safeJsonParse<any[]>(c.rules, []),
          }))
        : SEED_COLLECTIONS;

    const zones = !zonesRes.error && Array.isArray(zonesRes.data) ? zonesRes.data : [];
    const formattedZones = zones.length > 0 ? zones : SEED_SHIPPING_ZONES;

    const menus = !menusRes.error && Array.isArray(menusRes.data) ? menusRes.data : [];
    const menuItems = !menuItemsRes.error && Array.isArray(menuItemsRes.data) ? menuItemsRes.data : [];

    const activeProducts = !saleProductsRes.error && Array.isArray(saleProductsRes.data) ? saleProductsRes.data : [];
    const saleVariants = !saleVariantsRes.error && Array.isArray(saleVariantsRes.data) ? saleVariantsRes.data : [];
    const bestVariantSaleByProduct = new Map<number, { price: number; compare: number }>();
    for (const v of saleVariants) {
      const pid = Number(v.product_id);
      const vp = Number(v.price || 0);
      const vc = Number(v.compare_at_price || 0);
      if (!pid || vp <= 0 || vc <= vp) continue;
      const prev = bestVariantSaleByProduct.get(pid);
      if (!prev || (vc - vp) / vc > (prev.compare - prev.price) / prev.compare) {
        bestVariantSaleByProduct.set(pid, { price: vp, compare: vc });
      }
    }

    const saleHighlights: SaleHighlight[] = [];
    for (const p of activeProducts) {
      const pid = Number(p.id);
      const title = String(p.title || '').trim();
      const slug = String(p.slug || '').trim();
      if (!pid || !title || !slug) continue;

      const vSale = bestVariantSaleByProduct.get(pid);
      const rowPrice = Number(p.price || 0);
      const rowSale = p.sale_price !== null && p.sale_price !== undefined ? Number(p.sale_price) : 0;
      let finalPrice = 0;
      let comparePrice = 0;
      if (vSale) {
        finalPrice = vSale.price;
        comparePrice = vSale.compare;
      } else if (rowSale > 0 && rowPrice > rowSale) {
        finalPrice = rowSale;
        comparePrice = rowPrice;
      }
      if (finalPrice > 0 && comparePrice > finalPrice) {
        saleHighlights.push({
          id: pid,
          title,
          slug,
          price: finalPrice,
          compare_at_price: comparePrice,
          discountPct: Math.round(((comparePrice - finalPrice) / comparePrice) * 100),
        });
      }
      if (saleHighlights.length >= 6) break;
    }

    const anyCoreError = Boolean(
      sectionsRes.error ||
      (siteSettingsRes.error && collectionsRes.error)
    );

    return json(
      {
        configured: true,
        degraded: anyCoreError,
        settings: publicSettings,
        announcementBar: null,
        homepageSections: formattedSections,
        menus: formatMenus(menus, menuItems),
        collections: formattedCollections,
        shippingZones: formattedZones,
        saleHighlights,
        customer,
      },
      200,
      {},
      ctx.request
    );
  } catch {
    return json(buildSeedBootstrap(null, true, true), 200, {}, ctx.request);
  }
});
