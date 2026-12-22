import { attachCustomer } from '../_lib/auth';
import { getAllSettings, INTERNAL_SECTION_TYPES } from '../_lib/catalog';
import { json, safeJsonParse, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';
import {
  SEED_COLLECTIONS,
  SEED_HOMEPAGE_SECTIONS,
  SEED_MENUS,
  SEED_SETTINGS,
  SEED_SHIPPING_ZONES,
} from '../_lib/seed';

function buildSeedBootstrap(customer: unknown = null, configured = false) {
  return {
    configured,
    settings: SEED_SETTINGS,
    announcementBar: null,
    homepageSections: SEED_HOMEPAGE_SECTIONS,
    menus: SEED_MENUS,
    collections: SEED_COLLECTIONS,
    shippingZones: SEED_SHIPPING_ZONES,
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
    const [settingsKvRes, siteSettingsRes, sectionsRes, menusRes, menuItemsRes, collectionsRes, zonesRes, customer] =
      await Promise.all([
        getAllSettings(ctx.env).catch(() => ({} as Record<string, string>)),
        db.from('site_settings').select('*').eq('id', 1).maybeSingle(),
        db.from('homepage_sections').select('*').order('position', { ascending: true }).order('id', { ascending: true }),
        db.from('menus').select('*').order('id', { ascending: true }),
        db.from('menu_items').select('*').order('position', { ascending: true }).order('id', { ascending: true }),
        db.from('collections').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        db.from('shipping_zones').select('*').order('id', { ascending: true }),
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
    for (const [k, v] of Object.entries(settingsKvRes || {})) {
      if (/secret|key|password|token|salt|passcode/i.test(k)) continue;
      publicSettings[k] = v;
    }

    const sections = !sectionsRes.error && Array.isArray(sectionsRes.data)
      ? sectionsRes.data.filter((s: any) => !INTERNAL_SECTION_TYPES.has(String(s.type || '')))
      : [];
    const formattedSections =
      sections.length > 0
        ? sections.map((s: any) => ({
            ...s,
            content: safeJsonParse<Record<string, unknown>>(s.content, {}),
          }))
        : SEED_HOMEPAGE_SECTIONS;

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

    return json(
      {
        configured: true,
        settings: publicSettings,
        announcementBar: null,
        homepageSections: formattedSections,
        menus: formatMenus(menus, menuItems),
        collections: formattedCollections,
        shippingZones: formattedZones,
        customer,
      },
      200,
      {},
      ctx.request
    );
  } catch {
    return json(buildSeedBootstrap(null, true), 200, {}, ctx.request);
  }
});
