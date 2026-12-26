import { getAppBuildId } from './buildVersion';

const LOCAL_WEBP_WIDTHS: Record<string, [number, number]> = {
  artisanal_leather_shawl_craft_1796932377362: [640, 1200],
  hero_atelier_editorial_1796932376219: [640, 1376],
  garment_champagne_silk_1796932375685: [420, 800],
  garment_charcoal_tunic_1796932376341: [420, 800],
  garment_espresso_waistcoat_1796932377177: [420, 800],
  garment_ivory_olive_kurta_1796932377024: [420, 800],
  hanger_wooden_studio_1796933204842: [420, 800],
  showcase_champagne_side_1796933206843: [420, 800],
  showcase_charcoal_side_1796933205249: [420, 800],
  showcase_espresso_side_1796933207482: [420, 800],
  showcase_olive_side_1796933205486: [420, 800],
  showcase_tunic_back_1796933206711: [420, 800],
  cutout_champagne_back: [380, 600],
  cutout_champagne_front: [380, 600],
  cutout_champagne_side: [380, 600],
  cutout_charcoal_back: [380, 600],
  cutout_charcoal_front: [380, 600],
  cutout_charcoal_side: [380, 600],
  cutout_espresso_back: [380, 600],
  cutout_espresso_front: [380, 600],
  cutout_espresso_side: [380, 600],
  cutout_hanger_empty: [380, 600],
  cutout_ivory_back: [380, 600],
  cutout_ivory_front: [380, 600],
  cutout_ivory_side: [380, 600],
  cutout_olive_back: [380, 600],
  cutout_olive_front: [380, 600],
  cutout_olive_side: [380, 600],
  cutout_slate_back: [380, 600],
  cutout_slate_front: [380, 600],
  cutout_slate_side: [380, 600],
  shoe_aero_pulse_1797095292211: [380, 800],
  shoe_aero_pulse_cutout: [380, 700],
  shoe_apex_cobalt_1797095293696: [380, 800],
  shoe_apex_cobalt_cutout: [380, 677],
  shoe_cloudstride_ivory_1797095290707: [380, 800],
  shoe_cloudstride_ivory_cutout: [380, 700],
  shoe_dune_terracotta_1797095292302: [380, 800],
  shoe_dune_terracotta_cutout: [380, 673],
  shoe_obsidian_court_1797095291050: [380, 800],
  shoe_obsidian_court_cutout: [380, 700],
  shoe_verdant_knit_1797095292218: [380, 800],
  shoe_verdant_knit_cutout: [380, 598],
};

function appendBuildQuery(query: string): string {
  const buildId = getAppBuildId();
  if (!buildId) return query;
  if (!query) return `?v=${encodeURIComponent(buildId)}`;
  if (/[?&]v=/.test(query)) return query;
  return `${query}&v=${encodeURIComponent(buildId)}`;
}

/**
 * Normalizes local asset URLs to compressed WebP without rewriting Supabase Storage
 * URLs to paid transformation endpoints.
 */
export function optimizeImageUrl(
  src: string | null | undefined,
  width: number,
  _quality = 82
): string {
  if (!src) return '';
  const normalized = src
    .trim()
    .replace(/(\/src\/assets\/images\/[a-zA-Z0-9_-]+)\.jpg(\?.*)?$/i, '$1.webp$2')
    .replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');

  const match = normalized.match(/^(\/src\/assets\/images\/([a-zA-Z0-9_-]+))\.webp(\?.*)?$/i);
  if (match) {
    const [, basePath, key, query = ''] = match;
    const versionedQuery = appendBuildQuery(query);
    const widths = LOCAL_WEBP_WIDTHS[key];
    if (widths && width > 0 && width <= widths[0] + 60) {
      return `${basePath}-sm.webp${versionedQuery}`;
    }
    return `${basePath}.webp${versionedQuery}`;
  }
  return normalized;
}

/**
 * Builds a responsive WebP srcset for bundled local storefront & showcase images
 * so mobile phones download sharply resized smaller files instead of full desktop ones.
 */
export function buildImageSrcSet(
  src: string | null | undefined,
  _widths: number[] = [400, 640, 960, 1280],
  _quality = 82
): string | undefined {
  if (!src) return undefined;
  const normalized = src
    .trim()
    .replace(/(\/src\/assets\/images\/[a-zA-Z0-9_-]+)\.jpg(\?.*)?$/i, '$1.webp$2')
    .replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');

  const match = normalized.match(/^(\/src\/assets\/images\/([a-zA-Z0-9_-]+))\.webp(\?.*)?$/i);
  if (!match) return undefined;
  const [, basePath, key, query = ''] = match;
  const widths = LOCAL_WEBP_WIDTHS[key];
  if (!widths) return undefined;
  const versionedQuery = appendBuildQuery(query);
  return `${basePath}-sm.webp${versionedQuery} ${widths[0]}w, ${basePath}.webp${versionedQuery} ${widths[1]}w`;
}
