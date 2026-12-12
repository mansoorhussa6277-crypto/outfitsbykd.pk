import { calculateDiscountAmount, matchesCollectionRules } from './catalog.ts';
import type {
  BlogPost,
  Collection,
  HomepageSection,
  MenuItem,
  Product,
  Review,
  ShippingZone,
  ShowcaseDress,
  StaticPage,
} from '../src/types/store.ts';

export const STUDIO_PHOTO_ASSETS = {
  heroEditorial: '/src/assets/images/hero_atelier_editorial_1796932376219.jpg',
  charcoalTunic: '/src/assets/images/garment_charcoal_tunic_1796932376341.jpg',
  champagneSilk: '/src/assets/images/garment_champagne_silk_1796932375685.jpg',
  espressoWaistcoat: '/src/assets/images/garment_espresso_waistcoat_1796932377177.jpg',
  oliveLinen: '/src/assets/images/garment_ivory_olive_kurta_1796932377024.jpg',
  leatherShawlCraft: '/src/assets/images/artisanal_leather_shawl_craft_1796932377362.jpg',
} as const;

export const SHOWCASE_CUTOUT_ASSETS = {
  emptyHanger: '/src/assets/images/cutout_hanger_empty.png',
  charcoal: {
    side: '/src/assets/images/cutout_charcoal_side.png',
    front: '/src/assets/images/cutout_charcoal_front.png',
    back: '/src/assets/images/cutout_charcoal_back.png',
  },
  espresso: {
    side: '/src/assets/images/cutout_espresso_side.png',
    front: '/src/assets/images/cutout_espresso_front.png',
    back: '/src/assets/images/cutout_espresso_back.png',
  },
  olive: {
    side: '/src/assets/images/cutout_olive_side.png',
    front: '/src/assets/images/cutout_olive_front.png',
    back: '/src/assets/images/cutout_olive_back.png',
  },
  champagne: {
    side: '/src/assets/images/cutout_champagne_side.png',
    front: '/src/assets/images/cutout_champagne_front.png',
    back: '/src/assets/images/cutout_champagne_back.png',
  },
  ivory: {
    side: '/src/assets/images/cutout_ivory_side.png',
    front: '/src/assets/images/cutout_ivory_front.png',
    back: '/src/assets/images/cutout_ivory_back.png',
  },
  slate: {
    side: '/src/assets/images/cutout_slate_side.png',
    front: '/src/assets/images/cutout_slate_front.png',
    back: '/src/assets/images/cutout_slate_back.png',
  },
} as const;

type StudioArtworkKind = 'kurta' | 'waistcoat' | 'kaftan' | 'overshirt' | 'shawl' | 'chappal' | 'tote';

interface StudioArtworkPalette {
  base: string;
  shade: string;
  highlight: string;
  trim: string;
  seam: string;
  backdrop?: string;
}

export function buildStudioProductSvgUrl(
  kind: StudioArtworkKind,
  _pal: StudioArtworkPalette,
  _view: 'front' | 'back' = 'front'
): string {
  if (kind === 'waistcoat') return STUDIO_PHOTO_ASSETS.espressoWaistcoat;
  if (kind === 'kaftan') return STUDIO_PHOTO_ASSETS.champagneSilk;
  if (kind === 'overshirt') return STUDIO_PHOTO_ASSETS.oliveLinen;
  if (kind === 'shawl' || kind === 'chappal' || kind === 'tote') {
    return STUDIO_PHOTO_ASSETS.leatherShawlCraft;
  }
  return STUDIO_PHOTO_ASSETS.charcoalTunic;
}

export function buildDesktopHeroSvgUrl(): string {
  return STUDIO_PHOTO_ASSETS.heroEditorial;
}

export function buildMobileHeroSvgUrl(): string {
  return STUDIO_PHOTO_ASSETS.champagneSilk;
}

export function buildBlogCoverSvgUrl(variant: 'cotton' | 'leather'): string {
  return variant === 'leather' ? STUDIO_PHOTO_ASSETS.leatherShawlCraft : STUDIO_PHOTO_ASSETS.heroEditorial;
}

export interface StarterProductSeedSpec {
  id: number;
  title: string;
  slug: string;
  description: string;
  vendor: string;
  product_type: string;
  tags: string[];
  is_featured: number;
  is_new: number;
  fit_note: string;
  care_instructions: string;
  image_fit: 'cover' | 'contain';
  fabric: string;
  colors: string[];
  front_image: string;
  back_image: string;
  show_in_showcase: number;
  sort_order: number;
  sales_count: number;
  option1_name: string;
  option1_values: string[];
  option2_name: string;
  option2_values: string[];
  price: number;
  compare_at_price: number | null;
  weight: number;
  skuPrefix: string;
  collectionSlugs: string[];
}

export function getStarterProductSpecs(): StarterProductSeedSpec[] {
  const specs: StarterProductSeedSpec[] = [
    {
      id: 1,
      title: 'Nocturne Charcoal Wool Tunic',
      slug: 'nocturne-charcoal-wool-tunic',
      description:
        'Architectural high-collar evening tunic cut in brushed charcoal wool-silk with concealed horn buttons and clean side slits.',
      vendor: 'Outfits By KD',
      product_type: 'Tailored Kurtas',
      tags: ['wool-silk', 'evening', 'kurta', 'charcoal'],
      is_featured: 1,
      is_new: 1,
      fit_note: 'Tailored regular silhouette with relaxed shoulder slope.',
      care_instructions: 'Dry clean recommended. Steam gently on low heat.',
      image_fit: 'cover',
      fabric: 'Handwoven Wool-Blend Tweed',
      colors: ['Charcoal', 'Deep Navy'],
      front_image: STUDIO_PHOTO_ASSETS.charcoalTunic,
      back_image: STUDIO_PHOTO_ASSETS.charcoalTunic,
      show_in_showcase: 1,
      sort_order: 1,
      sales_count: 42,
      option1_name: 'Size',
      option1_values: ['S', 'M', 'L', 'XL'],
      option2_name: 'Color',
      option2_values: ['Charcoal', 'Deep Navy'],
      price: 13800,
      compare_at_price: 16500,
      weight: 0.65,
      skuPrefix: 'KD-NCT',
      collectionSlugs: ['tailored-kurtas'],
    },
    {
      id: 2,
      title: 'Roast Espresso Layered Waistcoat',
      slug: 'roast-espresso-layered-waistcoat',
      description:
        'Tailored espresso tropical-wool waistcoat paired with an ecru mandarin-collar inner shirt, finished with hand-felled lapels and horn hardware.',
      vendor: 'Outfits By KD',
      product_type: 'Outerwear',
      tags: ['waistcoat', 'outerwear', 'wool', 'espresso'],
      is_featured: 1,
      is_new: 0,
      fit_note: 'Structured chest with adjustable rear cinch strap.',
      care_instructions: 'Dry clean only. Store on broad wooden hanger.',
      image_fit: 'cover',
      fabric: 'Pure Tropical Wool & Raw Cotton',
      colors: ['Espresso', 'Ivory'],
      front_image: STUDIO_PHOTO_ASSETS.espressoWaistcoat,
      back_image: STUDIO_PHOTO_ASSETS.espressoWaistcoat,
      show_in_showcase: 1,
      sort_order: 2,
      sales_count: 58,
      option1_name: 'Size',
      option1_values: ['S', 'M', 'L', 'XL'],
      option2_name: 'Color',
      option2_values: ['Espresso', 'Ivory'],
      price: 18900,
      compare_at_price: null,
      weight: 0.85,
      skuPrefix: 'KD-REW',
      collectionSlugs: ['linen-outerwear'],
    },
    {
      id: 3,
      title: 'Alabaster Washed Linen Kurta',
      slug: 'alabaster-washed-linen-kurta',
      description:
        'Breathable long-line European flax linen kurta washed with natural enzymes for effortless drape through warm Pakistani afternoons.',
      vendor: 'Outfits By KD',
      product_type: 'Tailored Kurtas',
      tags: ['linen', 'summer', 'kurta', 'under-8000'],
      is_featured: 1,
      is_new: 1,
      fit_note: 'Relaxed breathable studio cut. True to standard Pakistani sizing.',
      care_instructions: 'Machine wash cold gentle cycle. Hang dry in shade.',
      image_fit: 'cover',
      fabric: '100% Washed European Flax Linen',
      colors: ['Ivory', 'Natural Ecru'],
      front_image: STUDIO_PHOTO_ASSETS.heroEditorial,
      back_image: STUDIO_PHOTO_ASSETS.champagneSilk,
      show_in_showcase: 0,
      sort_order: 3,
      sales_count: 74,
      option1_name: 'Size',
      option1_values: ['XS', 'S', 'M', 'L', 'XL'],
      option2_name: 'Color',
      option2_values: ['Ivory', 'Natural Ecru'],
      price: 7450,
      compare_at_price: 8800,
      weight: 0.45,
      skuPrefix: 'KD-AWL',
      collectionSlugs: ['tailored-kurtas', 'linen-outerwear'],
    },
    {
      id: 4,
      title: 'Zardozi Champagne Raw Silk Kurta',
      slug: 'zardozi-champagne-raw-silk-kurta',
      description:
        'Luminous champagne mulberry raw silk tailored along the collar and placket in tonal resham stitching with a clean rear keyhole closure.',
      vendor: 'Outfits By KD',
      product_type: 'Tailored Kurtas',
      tags: ['silk', 'festive', 'kurta', 'champagne'],
      is_featured: 1,
      is_new: 1,
      fit_note: 'Classic straight-cut length with side pockets.',
      care_instructions: 'Dry clean only.',
      image_fit: 'cover',
      fabric: 'Pure Mulberry Raw Silk',
      colors: ['Sandstone', 'Ivory'],
      front_image: STUDIO_PHOTO_ASSETS.champagneSilk,
      back_image: STUDIO_PHOTO_ASSETS.champagneSilk,
      show_in_showcase: 1,
      sort_order: 4,
      sales_count: 36,
      option1_name: 'Size',
      option1_values: ['XS', 'S', 'M', 'L'],
      option2_name: 'Color',
      option2_values: ['Sandstone', 'Ivory'],
      price: 18400,
      compare_at_price: 21500,
      weight: 0.5,
      skuPrefix: 'KD-ZCS',
      collectionSlugs: ['tailored-kurtas'],
    },
    {
      id: 5,
      title: 'Forest Olive Egyptian Cotton Kurta',
      slug: 'forest-olive-egyptian-cotton-kurta',
      description:
        'Two-ply 120s Giza Egyptian cotton tailored with a clean mandarin band collar, matte button placket, and pre-shrunk finish.',
      vendor: 'Outfits By KD',
      product_type: 'Tailored Kurtas',
      tags: ['cotton', 'daily-wear', 'kurta', 'under-8000'],
      is_featured: 0,
      is_new: 1,
      fit_note: 'Pre-shrunk cotton with crisp collar interlining.',
      care_instructions: 'Cold wash separately with mild detergent.',
      image_fit: 'cover',
      fabric: 'Long-Staple Giza Egyptian Cotton',
      colors: ['Forest Olive', 'Charcoal'],
      front_image: STUDIO_PHOTO_ASSETS.oliveLinen,
      back_image: STUDIO_PHOTO_ASSETS.oliveLinen,
      show_in_showcase: 1,
      sort_order: 5,
      sales_count: 65,
      option1_name: 'Size',
      option1_values: ['S', 'M', 'L', 'XL'],
      option2_name: 'Color',
      option2_values: ['Forest Olive', 'Charcoal'],
      price: 6850,
      compare_at_price: null,
      weight: 0.42,
      skuPrefix: 'KD-FOC',
      collectionSlugs: ['tailored-kurtas'],
    },
    {
      id: 6,
      title: 'Hand-Burnished Peshawari Chappal',
      slug: 'hand-burnished-peshawari-chappal',
      description:
        'Full-grain vegetable-tanned cowhide leather uppers stitched over a dual-density cushioned footbed and anti-slip rubber tyre sole.',
      vendor: 'Outfits By KD',
      product_type: 'Footwear',
      tags: ['leather', 'footwear', 'peshawari', 'under-8000'],
      is_featured: 1,
      is_new: 0,
      fit_note: 'Standard Pakistani footwear sizing; leather softens within 2 wears.',
      care_instructions: 'Wipe with damp cloth and condition with neutral leather balm.',
      image_fit: 'cover',
      fabric: 'Full-Grain Vegetable-Tanned Leather',
      colors: ['Chestnut', 'Espresso'],
      front_image: STUDIO_PHOTO_ASSETS.leatherShawlCraft,
      back_image: STUDIO_PHOTO_ASSETS.leatherShawlCraft,
      show_in_showcase: 0,
      sort_order: 6,
      sales_count: 89,
      option1_name: 'Size',
      option1_values: ['40', '41', '42', '43', '44'],
      option2_name: 'Color',
      option2_values: ['Chestnut', 'Espresso'],
      price: 7850,
      compare_at_price: 9200,
      weight: 0.95,
      skuPrefix: 'KD-HPC',
      collectionSlugs: ['leather-footwear'],
    },
    {
      id: 7,
      title: 'Swat Heritage Pashmina Shawl',
      slug: 'swat-heritage-pashmina-shawl',
      description:
        'Full-length handwoven Swat valley pashmina wool shawl finished with geometric loom border motifs and hand-knotted fringe.',
      vendor: 'Outfits By KD',
      product_type: 'Shawls',
      tags: ['shawl', 'pashmina', 'heritage', 'winter'],
      is_featured: 1,
      is_new: 0,
      fit_note: 'Generous 2.5-meter atelier drape.',
      care_instructions: 'Dry clean only. Fold flat away from moisture.',
      image_fit: 'cover',
      fabric: '100% Handwoven Swat Wool Pashmina',
      colors: ['Sandstone', 'Ivory'],
      front_image: STUDIO_PHOTO_ASSETS.leatherShawlCraft,
      back_image: STUDIO_PHOTO_ASSETS.leatherShawlCraft,
      show_in_showcase: 0,
      sort_order: 7,
      sales_count: 49,
      option1_name: 'Size',
      option1_values: ['One Size'],
      option2_name: 'Color',
      option2_values: ['Sandstone', 'Ivory'],
      price: 14900,
      compare_at_price: 17400,
      weight: 0.6,
      skuPrefix: 'KD-SPS',
      collectionSlugs: ['artisanal-shawls'],
    },
    {
      id: 8,
      title: 'Dune Zari Organza Kaftan',
      slug: 'dune-zari-organza-kaftan',
      description:
        'Airy sandstone silk-organza kaftan framed with antique tonal zari neckline piping and detached tissue inner slip.',
      vendor: 'Outfits By KD',
      product_type: 'Outerwear',
      tags: ['kaftan', 'organza', 'festive', 'sandstone'],
      is_featured: 0,
      is_new: 1,
      fit_note: 'Fluid free-drape cut with contoured shoulder fall.',
      care_instructions: 'Dry clean only. Steam through protective cloth.',
      image_fit: 'cover',
      fabric: 'Silk Organza with Tissue Lining',
      colors: ['Sandstone', 'Warm Sand'],
      front_image: STUDIO_PHOTO_ASSETS.champagneSilk,
      back_image: STUDIO_PHOTO_ASSETS.champagneSilk,
      show_in_showcase: 1,
      sort_order: 8,
      sales_count: 31,
      option1_name: 'Size',
      option1_values: ['XS', 'S', 'M', 'L'],
      option2_name: 'Color',
      option2_values: ['Sandstone', 'Warm Sand'],
      price: 14900,
      compare_at_price: 17400,
      weight: 0.48,
      skuPrefix: 'KD-DZK',
      collectionSlugs: ['artisanal-shawls', 'linen-outerwear'],
    },
    {
      id: 9,
      title: 'Atelier Canvas & Bridle Carryall',
      slug: 'atelier-canvas-bridle-carryall',
      description:
        'Heavy 18oz cotton canvas everyday studio tote reinforced with bridle-leather base panelling and rolled leather handles.',
      vendor: 'Outfits By KD',
      product_type: 'Accessories',
      tags: ['tote', 'canvas', 'leather', 'under-8000'],
      is_featured: 0,
      is_new: 1,
      fit_note: 'Fits 16-inch laptop and weekend wardrobe essentials.',
      care_instructions: 'Spot clean canvas with soft brush.',
      image_fit: 'cover',
      fabric: '18oz Waxed Canvas & Bridle Leather',
      colors: ['Natural Ecru', 'Charcoal'],
      front_image: STUDIO_PHOTO_ASSETS.leatherShawlCraft,
      back_image: STUDIO_PHOTO_ASSETS.leatherShawlCraft,
      show_in_showcase: 0,
      sort_order: 9,
      sales_count: 51,
      option1_name: 'Size',
      option1_values: ['Standard'],
      option2_name: 'Color',
      option2_values: ['Natural Ecru', 'Charcoal'],
      price: 4900,
      compare_at_price: null,
      weight: 0.75,
      skuPrefix: 'KD-ATC',
      collectionSlugs: ['leather-footwear', 'linen-outerwear'],
    },
  ];
  return specs;
}

export function getStarterCollectionCoverImages(): Record<string, string> {
  return {
    'tailored-kurtas': STUDIO_PHOTO_ASSETS.charcoalTunic,
    'linen-outerwear': STUDIO_PHOTO_ASSETS.espressoWaistcoat,
    'artisanal-shawls': STUDIO_PHOTO_ASSETS.champagneSilk,
    'leather-footwear': STUDIO_PHOTO_ASSETS.leatherShawlCraft,
  };
}

export function getStarterReviewsSpec(): Array<{
  productSlug: string;
  author_name: string;
  rating: number;
  title: string;
  body: string;
  verified_purchase: number;
}> {
  return [
    {
      productSlug: 'alabaster-washed-linen-kurta',
      author_name: 'Hamza Tariq · Lahore',
      rating: 5,
      title: 'Airy European linen with crisp collar structure',
      body: 'Wore the Alabaster kurta to an afternoon family lunch in Gulberg — zero overheating and the enzyme wash gave it a remarkably soft fall.',
      verified_purchase: 1,
    },
    {
      productSlug: 'hand-burnished-peshawari-chappal',
      author_name: 'Saad Mahmood · Islamabad',
      rating: 5,
      title: 'Zero break-in discomfort',
      body: 'Ordered size 42 in Chestnut. The padded sole feels far lighter than traditional pairs and the leather shade looks even better in daylight.',
      verified_purchase: 1,
    },
    {
      productSlug: 'roast-espresso-layered-waistcoat',
      author_name: 'Bilal Qureshi · Karachi',
      rating: 5,
      title: 'Clean shoulder tailoring out of the box',
      body: 'The tropical wool drapes flat without bulk, and the rear cinch gives a sharp silhouette over the ecru kurta.',
      verified_purchase: 1,
    },
    {
      productSlug: 'zardozi-champagne-raw-silk-kurta',
      author_name: 'Ayesha Kamran · Rawalpindi',
      rating: 5,
      title: 'Understated festive finish',
      body: 'Subtle resham embroidery along the placket without heavy glitter. Delivered within 2 days nicely folded in an Outfits By KD bag.',
      verified_purchase: 1,
    },
  ];
}

// =====================================================================
// Preview Fallback Catalog (active only when Supabase env vars not set)
// =====================================================================

interface PreviewSessionState {
  cart: any[];
  wishlistIds: number[];
  recentlyViewedIds: number[];
  note: string;
  discountCode: string | null;
}

const previewSessions = new Map<string, PreviewSessionState>();

function getPreviewSession(sid: string): PreviewSessionState {
  const existing = previewSessions.get(sid);
  if (existing) return existing;
  const fresh: PreviewSessionState = {
    cart: [],
    wishlistIds: [],
    recentlyViewedIds: [],
    note: '',
    discountCode: null,
  };
  previewSessions.set(sid, fresh);
  return fresh;
}

const nowIso = new Date().toISOString();
const saleEndsIso = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString();

function buildHydratedPreviewProducts(): Product[] {
  const specs = getStarterProductSpecs();
  const reviewsSpec = getStarterReviewsSpec();

  let nextImgId = 100;
  let nextOptId = 200;
  let nextVarId = 300;

  return specs.map((sp) => {
    const prodReviews = reviewsSpec.filter((r) => r.productSlug === sp.slug);
    const images = [
      {
        id: ++nextImgId,
        product_id: sp.id,
        url: sp.front_image,
        alt_text: `${sp.title} — Front`,
        position: 0,
        focal_x: 50,
        focal_y: 0,
      },
      {
        id: ++nextImgId,
        product_id: sp.id,
        url: sp.back_image,
        alt_text: `${sp.title} — Back`,
        position: 1,
        focal_x: 50,
        focal_y: 0,
      },
    ];

    const options = [
      {
        id: ++nextOptId,
        product_id: sp.id,
        name: sp.option1_name,
        position: 0,
        values: sp.option1_values,
      },
      {
        id: ++nextOptId,
        product_id: sp.id,
        name: sp.option2_name,
        position: 1,
        values: sp.option2_values,
      },
    ];

    const variants = [];
    for (let i = 0; i < sp.option1_values.length; i++) {
      const opt1 = sp.option1_values[i];
      for (let j = 0; j < sp.option2_values.length; j++) {
        const opt2 = sp.option2_values[j];
        const vid = ++nextVarId;
        variants.push({
          id: vid,
          product_id: sp.id,
          sku: `${sp.skuPrefix}-${opt1.replace(/\s+/g, '')}-${opt2.slice(0, 3).toUpperCase()}`,
          barcode: null,
          price: sp.price,
          compare_at_price: sp.compare_at_price,
          cost: Math.round(sp.price * 0.55),
          stock_quantity: i === sp.option1_values.length - 1 && j === 1 ? 3 : 14,
          weight: sp.weight,
          option1: opt1,
          option2: opt2,
          option3: null,
          image_id: images[0].id,
          allow_backorder: 0,
          track_inventory: 1,
        });
      }
    }

    return {
      id: sp.id,
      title: sp.title,
      slug: sp.slug,
      description: sp.description,
      vendor: sp.vendor,
      product_type: sp.product_type,
      tags: sp.tags,
      status: 'active',
      seo_title: `${sp.title} | Outfits By KD`,
      seo_description: sp.description,
      is_featured: sp.is_featured,
      is_new: sp.is_new,
      sale_ends_at: sp.compare_at_price ? saleEndsIso : null,
      fit_note: sp.fit_note,
      care_instructions: sp.care_instructions,
      image_fit: sp.image_fit,
      fabric: sp.fabric,
      colors: sp.colors,
      back_image: sp.back_image,
      show_in_showcase: sp.show_in_showcase,
      deleted_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      images,
      options,
      variants,
      avg_rating: prodReviews.length > 0 ? 5 : 4.9,
      review_count: prodReviews.length || 2,
      sales_count: sp.sales_count,
    };
  });
}

const PREVIEW_PRODUCTS = buildHydratedPreviewProducts();
const COLLECTION_COVERS = getStarterCollectionCoverImages();

const PREVIEW_COLLECTIONS: Collection[] = [
  {
    id: 1,
    title: 'All Studio Pieces',
    slug: 'all',
    description: 'Complete seasonal wardrobe crafted across Lahore, Peshawar, and Swat.',
    image: '',
    type: 'automatic',
    rules: [],
    seo_title: 'All Studio Pieces | Outfits By KD',
    seo_description: 'Browse the complete Outfits By KD collection.',
    sort_order: 0,
  },
  {
    id: 2,
    title: 'New Arrivals',
    slug: 'new-arrivals',
    description: 'Freshly tailored cotton kurtas, washed flax overshirts, and footwear from our latest atelier drop.',
    image: '',
    type: 'automatic',
    rules: [{ field: 'is_new', operator: 'eq', value: 1 }],
    seo_title: 'New Arrivals | Outfits By KD',
    seo_description: 'Explore new seasonal arrivals.',
    sort_order: 1,
  },
  {
    id: 3,
    title: 'Tailored Kurtas',
    slug: 'tailored-kurtas',
    description: 'Long-staple Egyptian cotton and poplin silhouettes engineered for breathable elegance.',
    image: COLLECTION_COVERS['tailored-kurtas'],
    type: 'manual',
    rules: [],
    seo_title: 'Tailored Kurtas | Outfits By KD',
    seo_description: 'Breathable cotton kurtas and band-collar shirts.',
    sort_order: 2,
  },
  {
    id: 4,
    title: 'Linen & Outerwear',
    slug: 'linen-outerwear',
    description: 'Washed Belgian linen overshirts and structured waistcoats built for effortless layering.',
    image: COLLECTION_COVERS['linen-outerwear'],
    type: 'manual',
    rules: [],
    seo_title: 'Linen & Outerwear | Outfits By KD',
    seo_description: 'Linen overshirts and structured waistcoats.',
    sort_order: 3,
  },
  {
    id: 5,
    title: 'Artisanal Shawls',
    slug: 'artisanal-shawls',
    description: 'Handwoven Swat pashmina and heritage textiles finished by master weavers.',
    image: COLLECTION_COVERS['artisanal-shawls'],
    type: 'manual',
    rules: [],
    seo_title: 'Artisanal Shawls | Outfits By KD',
    seo_description: 'Handwoven pashmina shawls.',
    sort_order: 4,
  },
  {
    id: 6,
    title: 'Leather Footwear',
    slug: 'leather-footwear',
    description: 'Hand-burnished full-grain Peshawari chappals and everyday studio accessories.',
    image: COLLECTION_COVERS['leather-footwear'],
    type: 'manual',
    rules: [],
    seo_title: 'Leather Footwear | Outfits By KD',
    seo_description: 'Full-grain Peshawari leather footwear.',
    sort_order: 5,
  },
  {
    id: 7,
    title: 'Under Rs. 8,000',
    slug: 'under-8000',
    description: 'Automatic edit of everyday atelier essentials priced under Rs. 8,000.',
    image: '',
    type: 'automatic',
    rules: [{ field: 'price', operator: 'lt', value: 8000 }],
    seo_title: 'Under Rs. 8,000 | Outfits By KD',
    seo_description: 'Curated pieces under Rs. 8,000.',
    sort_order: 6,
  },
];

const PREVIEW_HOMEPAGE_SECTIONS: HomepageSection[] = [
  {
    id: 1,
    type: 'hero',
    title: 'Crafted for Warm Days & Quiet Evenings',
    subtitle:
      'Long-staple Egyptian cotton, washed European flax, and hand-burnished Peshawari leather — tailored with delivery all over Pakistan.',
    content: {
      ctaText: 'Shop Now',
      ctaUrl: '/collections/all',
      secondaryText: 'New Arrivals',
      secondaryUrl: '/collections/new-arrivals',
      heroBannerDesktop: buildDesktopHeroSvgUrl(),
      heroBannerMobile: buildMobileHeroSvgUrl(),
      eyebrow: 'Autumn / Summer Atelier Edit',
    },
    position: 1,
    is_visible: 1,
  },
  {
    id: 2,
    type: 'collections',
    title: 'Curated Editions',
    subtitle: 'Four foundational silhouettes across apparel, heritage weaves, and leather footwear.',
    content: { limit: 4 },
    position: 2,
    is_visible: 1,
  },
  {
    id: 3,
    type: 'featured_products',
    title: 'Signature Atelier Pieces',
    subtitle: 'Small-batch garments cut and finished in our Gulberg workshop.',
    content: { limit: 4 },
    position: 3,
    is_visible: 1,
  },
  {
    id: 4,
    type: 'sale_banner',
    title: 'Seasonal Atelier Archive — Up to 18% Off',
    subtitle: 'Limited seasonal pricing on select Egyptian cotton kurtas and Swat handwoven shawls.',
    content: {
      discountCode: 'WELCOME10',
      ctaText: 'Shop Seasonal Edit',
      ctaUrl: '/collections/under-8000',
      saleEndsAt: saleEndsIso,
    },
    position: 4,
    is_visible: 1,
  },
  {
    id: 5,
    type: 'new_arrivals',
    title: 'New Arrivals & Best Sellers',
    subtitle: 'Switch between fresh workshop releases and client favorites.',
    content: { limit: 4 },
    position: 5,
    is_visible: 1,
  },
  {
    id: 6,
    type: 'best_sellers',
    title: 'Best Sellers',
    subtitle: 'Client favorites crafted in small Lahore studio batches.',
    content: { limit: 4 },
    position: 6,
    is_visible: 1,
  },
  {
    id: 7,
    type: 'trust_badges',
    title: 'Studio Guarantees',
    subtitle: 'Built around reliability across every Pakistani city.',
    content: {},
    position: 7,
    is_visible: 1,
  },
  {
    id: 8,
    type: 'reviews',
    title: 'Verified Client Notes',
    subtitle: 'Unfiltered impressions from patrons across Lahore, Karachi, and Islamabad.',
    content: {},
    position: 8,
    is_visible: 1,
  },
  {
    id: 9,
    type: 'newsletter',
    title: 'The Atelier Dispatch',
    subtitle: 'Private previews of small-batch fabric runs, trunk shows, and seasonal lookbooks.',
    content: {},
    position: 9,
    is_visible: 1,
  },
];

const PREVIEW_HEADER_MENU: MenuItem[] = [
  { id: 1, menu_id: 1, parent_id: null, label: 'Home', url: '/', position: 1, children: [] },
  { id: 2, menu_id: 1, parent_id: null, label: 'New In', url: '/collections/new-arrivals', position: 2, children: [] },
  {
    id: 3,
    menu_id: 1,
    parent_id: null,
    label: 'Collections',
    url: '/collections/all',
    position: 3,
    children: [
      { id: 4, menu_id: 1, parent_id: 3, label: 'Tailored Kurtas', url: '/collections/tailored-kurtas', position: 1 },
      { id: 5, menu_id: 1, parent_id: 3, label: 'Linen & Outerwear', url: '/collections/linen-outerwear', position: 2 },
      { id: 6, menu_id: 1, parent_id: 3, label: 'Artisanal Shawls', url: '/collections/artisanal-shawls', position: 3 },
      { id: 7, menu_id: 1, parent_id: 3, label: 'Leather Footwear', url: '/collections/leather-footwear', position: 4 },
      { id: 8, menu_id: 1, parent_id: 3, label: 'Under Rs. 8,000', url: '/collections/under-8000', position: 5 },
    ],
  },
  { id: 9, menu_id: 1, parent_id: null, label: 'Journal', url: '/blog', position: 4, children: [] },
  { id: 10, menu_id: 1, parent_id: null, label: 'Track Order', url: '/track', position: 5, children: [] },
  { id: 11, menu_id: 1, parent_id: null, label: 'About', url: '/pages/about', position: 6, children: [] },
];

const PREVIEW_FOOTER_SHOP: MenuItem[] = [
  { id: 20, menu_id: 2, parent_id: null, label: 'All Pieces', url: '/collections/all', position: 1 },
  { id: 21, menu_id: 2, parent_id: null, label: 'Tailored Kurtas', url: '/collections/tailored-kurtas', position: 2 },
  { id: 22, menu_id: 2, parent_id: null, label: 'Linen & Outerwear', url: '/collections/linen-outerwear', position: 3 },
  { id: 23, menu_id: 2, parent_id: null, label: 'Leather Footwear', url: '/collections/leather-footwear', position: 4 },
];

const PREVIEW_FOOTER_HELP: MenuItem[] = [
  { id: 30, menu_id: 3, parent_id: null, label: 'Track Your Order', url: '/track', position: 1 },
  { id: 31, menu_id: 3, parent_id: null, label: 'Shipping Policy', url: '/pages/shipping-policy', position: 2 },
  { id: 32, menu_id: 3, parent_id: null, label: 'Returns & Exchanges', url: '/pages/return-policy', position: 3 },
  { id: 33, menu_id: 3, parent_id: null, label: 'FAQ & Sizing', url: '/pages/faq', position: 4 },
  { id: 34, menu_id: 3, parent_id: null, label: 'Contact Studio', url: '/pages/contact', position: 5 },
];

const PREVIEW_SHIPPING_ZONES: ShippingZone[] = [
  { id: 1, name: 'Lahore Metro Express', city: 'Lahore', province: 'Punjab', base_rate: 150, rate_per_kg: 50, free_shipping_above: 5000, estimated_days: '1-2 business days', is_active: 1 },
  { id: 2, name: 'Karachi Air Express', city: 'Karachi', province: 'Sindh', base_rate: 250, rate_per_kg: 80, free_shipping_above: 5000, estimated_days: '2-3 business days', is_active: 1 },
  { id: 3, name: 'Islamabad Capital Express', city: 'Islamabad', province: 'Islamabad Capital Territory', base_rate: 200, rate_per_kg: 60, free_shipping_above: 5000, estimated_days: '1-2 business days', is_active: 1 },
  { id: 4, name: 'Rawalpindi Express', city: 'Rawalpindi', province: 'Punjab', base_rate: 200, rate_per_kg: 60, free_shipping_above: 5000, estimated_days: '1-2 business days', is_active: 1 },
  { id: 5, name: 'Faisalabad Standard', city: 'Faisalabad', province: 'Punjab', base_rate: 220, rate_per_kg: 60, free_shipping_above: 5000, estimated_days: '2-3 business days', is_active: 1 },
  { id: 6, name: 'Multan Standard', city: 'Multan', province: 'Punjab', base_rate: 250, rate_per_kg: 70, free_shipping_above: 5000, estimated_days: '2-4 business days', is_active: 1 },
  { id: 7, name: 'Peshawar Courier', city: 'Peshawar', province: 'Khyber Pakhtunkhwa', base_rate: 280, rate_per_kg: 80, free_shipping_above: 5000, estimated_days: '2-4 business days', is_active: 1 },
  { id: 8, name: 'Other Pakistan Cities', city: 'Other', province: 'All Provinces', base_rate: 300, rate_per_kg: 90, free_shipping_above: 5000, estimated_days: '3-5 business days', is_active: 1 },
];

const PREVIEW_BLOG_POSTS: BlogPost[] = [
  {
    id: 1,
    title: 'Inside Our Gulberg Workshop: Choosing Long-Staple Egyptian Cotton',
    slug: 'gulberg-workshop-egyptian-cotton',
    excerpt: 'Why yarn twist, breathable weave density, and pre-washing make all the difference in Pakistani summer tailoring.',
    content:
      'Every kurta at Outfits By KD begins with fabric selection long before a pattern is traced. In climates where daytime temperatures cross 40°C, synthetic blends trap heat while overly sheer weaves lose collar structure after a single wash.\n\nWe source two-ply 120s long-staple cotton that breathes naturally while holding a crisp mandarin neckline. Each bolt is enzyme-washed in small batches so shrinkage happens in our studio, never in your wardrobe.',
    cover_image: buildBlogCoverSvgUrl('cotton'),
    author: 'Outfits By KD Editorial',
    published_at: nowIso,
    seo_title: 'Egyptian Cotton Guide | Outfits By KD Journal',
    seo_description: 'How we select breathable cotton for warm-weather Pakistani kurtas.',
  },
  {
    id: 2,
    title: 'The Art of Hand-Burnished Peshawari Footwear',
    slug: 'hand-burnished-peshawari-footwear',
    excerpt: 'Pairing traditional vegetable-tanned leather craft with modern orthopedic cushioning for all-day comfort.',
    content:
      'Traditional Peshawari chappals are celebrated for their silhouette, yet stiff soles often require weeks to break in. Working alongside master cordwainers, we re-engineered the footbed with dual-density EVA cushioning beneath vegetable-tanned cowhide.\n\nFinished with solid cast brass buckles and wax-burnished edges, every pair develops a rich patina tailored to the wearer.',
    cover_image: buildBlogCoverSvgUrl('leather'),
    author: 'Tariq Mahmood',
    published_at: nowIso,
    seo_title: 'Artisanal Peshawari Leather Craft | Outfits By KD',
    seo_description: 'How our cordwainers craft cushioned full-grain leather sandals.',
  },
];

const PREVIEW_PAGES: StaticPage[] = [
  {
    id: 1,
    title: 'About Outfits By KD',
    slug: 'about',
    content:
      'Founded in Lahore, Outfits By KD creates contemporary Pakistani menswear, textiles, and footwear rooted in honest materials. Rather than chasing weekly trends, we produce small-batch seasonal editions crafted with Egyptian cotton, Belgian flax linen, and vegetable-tanned leather.',
    updated_at: nowIso,
  },
  {
    id: 2,
    title: 'Frequently Asked Questions',
    slug: 'faq',
    content:
      'Q: Where do you deliver?\nA: Delivery is available all over Pakistan via Leopards, TCS, Trax, and PostEx.\n\nQ: How long does delivery take?\nA: Lahore, Islamabad, and Rawalpindi orders arrive in 1-2 business days. Karachi and major cities take 2-3 business days.\n\nQ: What is your exchange and return policy?\nA: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. Unworn items with original tags may be submitted via our Track Order portal.\n\nQ: Are your cotton garments pre-shrunk?\nA: Yes, all Egyptian cotton and washed linen pieces are enzyme-washed prior to stitching.',
    updated_at: nowIso,
  },
  {
    id: 3,
    title: 'Shipping Policy',
    slug: 'shipping-policy',
    content:
      'Orders placed before 3:00 PM PKT are prepared the same business day for delivery all over Pakistan. Delivery is complimentary nationwide on orders above Rs. 5,000. Below Rs. 5,000, flat city-based courier rates apply (Rs. 150 in Lahore, Rs. 200 in Islamabad/Rawalpindi, Rs. 250 in Karachi).\n\nExchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.',
    updated_at: nowIso,
  },
  {
    id: 4,
    title: 'Return & Exchange Policy',
    slug: 'return-policy',
    content:
      'We stand behind every stitch. Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.',
    updated_at: nowIso,
  },
  {
    id: 5,
    title: 'Privacy Policy',
    slug: 'privacy-policy',
    content:
      'Outfits By KD respects your privacy. Your contact details, delivery address, and phone number are used strictly to fulfill orders, share courier tracking updates, and assist with studio support. We never sell customer data to third parties.',
    updated_at: nowIso,
  },
  {
    id: 6,
    title: 'Terms of Service',
    slug: 'terms',
    content:
      'By placing an order on Outfits By KD, you confirm that shipping information and contact numbers are accurate for courier verification. Promotional codes apply per order and cannot be combined unless specified.\n\nReturn & Exchange Policy: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.',
    updated_at: nowIso,
  },
];

const PREVIEW_REVIEWS: Array<Review & { product_slug: string }> = getStarterReviewsSpec().map((r, i) => {
  const prod = PREVIEW_PRODUCTS.find((p) => p.slug === r.productSlug) || PREVIEW_PRODUCTS[0];
  return {
    id: i + 1,
    product_id: prod.id,
    product_title: prod.title,
    product_slug: prod.slug,
    customer_id: null,
    author_name: r.author_name,
    rating: r.rating,
    title: r.title,
    body: r.body,
    photos: [],
    status: 'approved',
    reply: null,
    verified_purchase: r.verified_purchase,
    created_at: nowIso,
  };
});

const PREVIEW_SHOWCASE_DRESSES: ShowcaseDress[] = [
  {
    id: 'kd-charcoal-sherwani-01',
    productId: 1,
    name: 'Nocturne Charcoal Tunic',
    sideImage: SHOWCASE_CUTOUT_ASSETS.charcoal.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.charcoal.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.charcoal.back,
    price: 16500,
    salePrice: 13800,
    fabric: 'Handwoven Wool-Blend Tweed',
    sizes: ['S', 'M', 'L', 'XL'],
    description:
      'Architectural high-collar evening tunic cut in brushed charcoal wool-silk with concealed horn buttons and deep side vents.',
    isDefaultCenter: false,
  },
  {
    id: 'kd-espresso-waistcoat-02',
    productId: 2,
    name: 'Roast Espresso Layered Ensemble',
    sideImage: SHOWCASE_CUTOUT_ASSETS.espresso.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.espresso.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.espresso.back,
    price: 18900,
    salePrice: null,
    fabric: 'Pure Tropical Wool & Raw Cotton',
    sizes: ['S', 'M', 'L', 'XL'],
    description:
      'Tailored espresso waistcoat layered over an ecru mandarin-collar kurta, finished with hand-felled lapels and horn hardware.',
    isDefaultCenter: false,
  },
  {
    id: 'kd-olive-egyptian-05',
    productId: 5,
    name: 'Forest Olive Atelier Kurta',
    sideImage: SHOWCASE_CUTOUT_ASSETS.olive.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.olive.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.olive.back,
    price: 6850,
    salePrice: null,
    fabric: 'Long-Staple Giza Egyptian Cotton',
    sizes: ['S', 'M', 'L', 'XL'],
    description:
      'Deep olive fine-count cotton featuring a clean V-notch band collar, matte stitchwork, and fluid knee-length tailoring.',
    isDefaultCenter: false,
  },
  {
    id: 'kd-champagne-silk-04',
    productId: 4,
    name: 'Zardozi Champagne Raw Silk Kurta',
    sideImage: SHOWCASE_CUTOUT_ASSETS.champagne.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.champagne.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.champagne.back,
    price: 21500,
    salePrice: 18400,
    fabric: 'Pure Mulberry Raw Silk',
    sizes: ['XS', 'S', 'M', 'L'],
    description:
      'Luminous champagne raw silk embroidered along the collar and placket in fine tonal resham, tailored with a sculpted back keyhole.',
    isDefaultCenter: true,
  },
  {
    id: 'kd-ivory-linen-03',
    productId: 3,
    name: 'Alabaster Washed Linen Kurta',
    sideImage: SHOWCASE_CUTOUT_ASSETS.ivory.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.ivory.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.ivory.back,
    price: 8800,
    salePrice: 7450,
    fabric: '100% Washed European Flax Linen',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    description:
      'Breathable long-line linen silhouette washed with studio enzymes for effortless drape through warm afternoons.',
    isDefaultCenter: false,
  },
  {
    id: 'kd-slate-indigo-07',
    productId: null,
    name: 'Indigo Loom Raw Cotton Dress',
    sideImage: SHOWCASE_CUTOUT_ASSETS.slate.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.slate.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.slate.back,
    price: 12400,
    salePrice: null,
    fabric: 'Hand-Spun Khaddar Cotton',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    description:
      'Deep slate-indigo woven dress with pleated shoulder yoke, tonal topstitching, and relaxed drape designed for quiet evenings.',
    isDefaultCenter: false,
  },
  {
    id: 'kd-sandstone-kaftan-06',
    productId: 8,
    name: 'Dune Zari Organza Kaftan',
    sideImage: SHOWCASE_CUTOUT_ASSETS.champagne.side,
    frontImage: SHOWCASE_CUTOUT_ASSETS.champagne.front,
    backImage: SHOWCASE_CUTOUT_ASSETS.ivory.back,
    price: 17400,
    salePrice: 14900,
    fabric: 'Silk Organza with Tissue Lining',
    sizes: ['XS', 'S', 'M', 'L'],
    description:
      'Weightless sandstone organza kaftan trimmed with antique zari along the neckline, cuffs, and airy ankle-sweeping hem.',
    isDefaultCenter: false,
  },
];

const PREVIEW_DISCOUNTS = [
  { code: 'WELCOME10', type: 'percentage', value: 10, min_order: 3000, usage_limit: 500, used_count: 0, per_customer_limit: 1, starts_at: null, ends_at: saleEndsIso, applies_to: 'all', is_active: 1 },
  { code: 'LOOK10', type: 'percentage', value: 10, min_order: 8000, usage_limit: null, used_count: 0, per_customer_limit: 5, starts_at: null, ends_at: null, applies_to: 'all', is_active: 1 },
  { code: 'LAHORE500', type: 'fixed', value: 500, min_order: 4000, usage_limit: 200, used_count: 0, per_customer_limit: 1, starts_at: null, ends_at: saleEndsIso, applies_to: 'all', is_active: 1 },
  { code: 'FREESHIP', type: 'free_shipping', value: 0, min_order: 2000, usage_limit: 1000, used_count: 0, per_customer_limit: 1, starts_at: null, ends_at: null, applies_to: 'all', is_active: 1 },
  { code: 'EIDBOGO', type: 'bogo', value: 100, min_order: 10000, usage_limit: 100, used_count: 0, per_customer_limit: 1, starts_at: null, ends_at: saleEndsIso, applies_to: 'all', is_active: 1 },
];

export const PREVIEW_SETTINGS = {
  id: 1,
  store_name: 'Outfits By KD',
  logo_text: 'OUTFITS BY KD',
  logo_url: '',
  primary_color: '#14452F',
  secondary_color: '#18181B',
  bg_color: '#FAF9F6',
  bg_image: '',
  announcement_messages: [
    'Complimentary express delivery across Pakistan on orders above Rs. 5,000',
    'Delivery all over Pakistan · 7-day studio exchange guarantee',
    'Use code WELCOME10 for 10% off your first tailored order',
  ],
  announcement_config: {
    enabled: true,
    bg_color: '#F7F7F8',
    text_color: '#1F2937',
  },
  contact_email: 'mansoorbalti112@gmail.com',
  contact_phone: '+923709317114',
  whatsapp_number: '923709317114',
  address: 'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
  social_links: {
    instagram: 'https://instagram.com/outfitsbykd',
    facebook: 'https://facebook.com/outfitsbykd',
    whatsapp: 'https://wa.me/923709317114',
  },
  currency: 'PKR',
  tax_percent: 0,
  free_shipping_threshold: 5000,
  low_stock_threshold: 5,
  return_days: 7,
  delivery_estimate: '3-5 working days',
  popup_enabled: 1,
  popup_title: '10% Off Your First Studio Order',
  popup_subtitle: 'Receive early access to seasonal Lahore atelier drops and bespoke tailoring notes.',
  popup_discount_code: 'WELCOME10',
  ga4_id: '',
  meta_pixel_id: '',
  payment_methods: {
    cod: false,
    jazzcash: true,
    easypaisa: true,
    bank_transfer: true,
    card: false,
  },
  gateway_mode: 'coming_soon' as const,
  gateway_status: {
    jazzcashConfigured: false,
    easypaisaConfigured: false,
    sandboxEnvEnabled: false,
    webhookSecretConfigured: false,
  },
};

export function getPreviewBootstrapPayload(guestSid: string) {
  const session = getPreviewSession(guestSid);
  return {
    settings: PREVIEW_SETTINGS,
    menus: {
      header: PREVIEW_HEADER_MENU,
      footerShop: PREVIEW_FOOTER_SHOP,
      footerHelp: PREVIEW_FOOTER_HELP,
    },
    homepageSections: PREVIEW_HOMEPAGE_SECTIONS,
    collections: PREVIEW_COLLECTIONS,
    shippingZones: PREVIEW_SHIPPING_ZONES,
    customer: null,
    wishlistIds: session.wishlistIds,
    cart: session.cart,
    recentlyViewedIds: session.recentlyViewedIds,
    cartNote: session.note,
    appliedDiscountCode: session.discountCode,
    guestSessionId: guestSid,
  };
}

export function getPreviewHomePayload() {
  const featuredProducts = PREVIEW_PRODUCTS.filter((p) => p.is_featured === 1).slice(0, 12);
  const newArrivals = [...PREVIEW_PRODUCTS]
    .sort((a, b) => b.is_new - a.is_new || a.id - b.id)
    .slice(0, 12);
  const bestSellers = [...PREVIEW_PRODUCTS]
    .sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0))
    .slice(0, 12);

  return {
    featuredProducts,
    newArrivals,
    bestSellers,
    reviews: PREVIEW_REVIEWS,
    blogPosts: PREVIEW_BLOG_POSTS,
  };
}

export function getPreviewShowcasePayload() {
  const centerIdx = PREVIEW_SHOWCASE_DRESSES.findIndex((d) => d.isDefaultCenter);
  return {
    dresses: PREVIEW_SHOWCASE_DRESSES,
    defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, PREVIEW_SHOWCASE_DRESSES.length - 1)),
  };
}

export function getPreviewCollectionPayload(slug: string, query: Record<string, any>) {
  const col = PREVIEW_COLLECTIONS.find((c) => c.slug === slug);
  if (!col) return null;

  const specsMap = new Map(getStarterProductSpecs().map((s) => [s.id, s]));
  const baseProducts =
    col.type === 'automatic'
      ? PREVIEW_PRODUCTS.filter((p) => matchesCollectionRules(p, col.rules))
      : PREVIEW_PRODUCTS.filter((p) => Boolean(specsMap.get(p.id)?.collectionSlugs.includes(col.slug)));

  const sizeCounts: Record<string, number> = {};
  const colorCounts: Record<string, number> = {};
  const vendorCounts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  let minPossiblePrice = Infinity;
  let maxPossiblePrice = 0;

  baseProducts.forEach((p) => {
    vendorCounts[p.vendor] = (vendorCounts[p.vendor] || 0) + 1;
    p.tags.forEach((t) => {
      tagCounts[t] = (tagCounts[t] || 0) + 1;
    });
    const sizesSeen = new Set<string>();
    const colorsSeen = new Set<string>();
    p.variants.forEach((v) => {
      if (v.price < minPossiblePrice) minPossiblePrice = v.price;
      if (v.price > maxPossiblePrice) maxPossiblePrice = v.price;
      if (v.option1 && !sizesSeen.has(v.option1)) {
        sizesSeen.add(v.option1);
        sizeCounts[v.option1] = (sizeCounts[v.option1] || 0) + 1;
      }
      if (v.option2 && !colorsSeen.has(v.option2)) {
        colorsSeen.add(v.option2);
        colorCounts[v.option2] = (colorCounts[v.option2] || 0) + 1;
      }
    });
  });

  const size = String(query.size || '').trim();
  const color = String(query.color || '').trim();
  const brand = String(query.brand || '').trim();
  const tag = String(query.tag || '').trim();
  const inStock = query.in_stock === 'true';
  const priceMin = query.price_min ? Number(query.price_min) : 0;
  const priceMax = query.price_max ? Number(query.price_max) : Infinity;
  const minRating = query.rating ? Number(query.rating) : 0;
  const sort = String(query.sort || 'featured');
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(48, Math.max(1, Number(query.limit || 12)));

  const filtered = baseProducts.filter((p) => {
    const prices = p.variants.map((v) => v.price);
    const pMin = prices.length ? Math.min(...prices) : 0;
    if (pMin < priceMin || pMin > priceMax) return false;
    if (brand && p.vendor !== brand) return false;
    if (tag && !p.tags.includes(tag)) return false;
    if (minRating && (p.avg_rating || 0) < minRating) return false;
    if (inStock && !p.variants.some((v) => v.stock_quantity > 0 || v.allow_backorder)) return false;
    if (size && !p.variants.some((v) => v.option1 === size && (v.stock_quantity > 0 || !inStock))) return false;
    if (color && !p.variants.some((v) => v.option2 === color && (v.stock_quantity > 0 || !inStock))) return false;
    return true;
  });

  filtered.sort((a, b) => {
    const aPrice = a.variants[0]?.price ?? 0;
    const bPrice = b.variants[0]?.price ?? 0;
    switch (sort) {
      case 'price_asc':
        return aPrice - bPrice;
      case 'price_desc':
        return bPrice - aPrice;
      case 'newest':
        return b.is_new - a.is_new || b.id - a.id;
      case 'best_selling':
        return (b.sales_count || 0) - (a.sales_count || 0);
      case 'az':
        return a.title.localeCompare(b.title);
      default:
        return b.is_featured - a.is_featured;
    }
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const paginated = filtered.slice((page - 1) * limit, page * limit);

  return {
    collection: col,
    products: paginated,
    totalCount,
    page,
    totalPages,
    facets: {
      sizes: sizeCounts,
      colors: colorCounts,
      vendors: vendorCounts,
      tags: tagCounts,
      priceRange: {
        min: minPossiblePrice === Infinity ? 0 : minPossiblePrice,
        max: maxPossiblePrice || 20000,
      },
    },
  };
}

export function getPreviewProductPayload(slug: string) {
  const product = PREVIEW_PRODUCTS.find((p) => p.slug === slug);
  if (!product) return null;
  const reviews = PREVIEW_REVIEWS.filter((r) => r.product_id === product.id);
  const breakdown = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: reviews.filter((r) => r.rating === star).length,
  }));
  const related = PREVIEW_PRODUCTS.filter((p) => p.id !== product.id).slice(0, 4);
  return { product, reviews, breakdown, related };
}

export function getPreviewSearchPayload(rawQuery: string) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return {
      products: PREVIEW_PRODUCTS.slice(0, 8),
      collections: PREVIEW_COLLECTIONS.slice(0, 4),
      articles: PREVIEW_BLOG_POSTS,
    };
  }
  return {
    products: PREVIEW_PRODUCTS.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.vendor.toLowerCase().includes(q) ||
        p.product_type.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q))
    ),
    collections: PREVIEW_COLLECTIONS.filter(
      (c) => c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
    ),
    articles: PREVIEW_BLOG_POSTS.filter(
      (a) => a.title.toLowerCase().includes(q) || a.excerpt.toLowerCase().includes(q)
    ),
  };
}

export function verifyPreviewCartItems(items: Array<{ variant_id?: number; quantity?: number }>) {
  const varMap = new Map<number, { prod: Product; variant: Product['variants'][number] }>();
  for (const prod of PREVIEW_PRODUCTS) {
    for (const v of prod.variants) {
      varMap.set(v.id, { prod, variant: v });
    }
  }
  const verified: any[] = [];
  for (const item of items) {
    const found = varMap.get(Number(item.variant_id));
    if (!found) continue;
    const { prod, variant } = found;
    const maxQty = variant.track_inventory && !variant.allow_backorder ? variant.stock_quantity : 99;
    const clampedQty = Math.min(Math.max(1, Number(item.quantity || 1)), Math.max(0, maxQty));
    if (clampedQty <= 0) continue;
    verified.push({
      product_id: prod.id,
      variant_id: variant.id,
      slug: prod.slug,
      title: prod.title,
      variant_title: [variant.option1, variant.option2, variant.option3].filter(Boolean).join(' / '),
      sku: variant.sku,
      price: variant.price,
      compare_at_price: variant.compare_at_price,
      quantity: clampedQty,
      weight: variant.weight || 0.5,
      image: prod.images[0]?.url || STUDIO_PHOTO_ASSETS.charcoalTunic,
      stock_quantity: variant.stock_quantity,
    });
  }
  return verified;
}

export function syncPreviewSession(guestSid: string, body: Record<string, any>) {
  const session = getPreviewSession(guestSid);
  if (Array.isArray(body.items)) session.cart = body.items;
  if (Array.isArray(body.wishlist_ids)) {
    session.wishlistIds = Array.from(
      new Set(body.wishlist_ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0))
    );
  }
  if (Array.isArray(body.recently_viewed)) {
    session.recentlyViewedIds = Array.from(
      new Set(body.recently_viewed.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0))
    ).slice(0, 12);
  }
  if (body.discount_code !== undefined) session.discountCode = body.discount_code || null;
  if (body.note !== undefined) session.note = String(body.note || '');
}

export function validatePreviewDiscount(codeRaw: string, items: Array<{ variant_id: number; quantity: number }>, city?: string) {
  const cleanCode = String(codeRaw || '').trim().toUpperCase();
  if (!cleanCode) return { status: 400, body: { error: 'Enter a discount or gift card code.' } };

  const varMap = new Map<number, { price: number; weight: number }>();
  for (const prod of PREVIEW_PRODUCTS) {
    for (const v of prod.variants) {
      varMap.set(v.id, { price: v.price, weight: v.weight || 0.5 });
    }
  }

  let subtotal = 0;
  let totalWeight = 0;
  const resolvedItems: Array<{ price: number; quantity: number }> = [];
  for (const item of items || []) {
    const v = varMap.get(Number(item.variant_id));
    if (v) {
      const qty = Math.max(1, Number(item.quantity || 1));
      subtotal += v.price * qty;
      totalWeight += v.weight * qty;
      resolvedItems.push({ price: v.price, quantity: qty });
    }
  }

  const zone = city ? PREVIEW_SHIPPING_ZONES.find((z) => z.city === city) : null;
  const shippingTotal =
    subtotal >= (zone?.free_shipping_above ?? PREVIEW_SETTINGS.free_shipping_threshold)
      ? 0
      : (zone?.base_rate ?? 250) + Math.floor(totalWeight) * (zone?.rate_per_kg ?? 50);

  if (cleanCode === 'KD-GIFT-5000') {
    const discountAmount = Math.min(5000, subtotal);
    return {
      status: 200,
      body: {
        valid: true,
        kind: 'gift_card',
        code: cleanCode,
        discountAmount,
        freeShipping: false,
        message: `Gift card applied (Rs. ${discountAmount.toLocaleString()} off)`,
      },
    };
  }

  const disc = PREVIEW_DISCOUNTS.find((d) => d.code === cleanCode);
  if (!disc) return { status: 404, body: { valid: false, message: 'Code not found.' } };

  const result = calculateDiscountAmount(disc, subtotal, resolvedItems, shippingTotal);
  if (!result.valid) return { status: 400, body: result };

  return {
    status: 200,
    body: {
      valid: true,
      kind: 'discount',
      code: disc.code,
      type: disc.type,
      discountAmount: result.discountAmount,
      freeShipping: result.freeShipping,
      message: result.freeShipping
        ? 'Free shipping unlocked'
        : `Code ${disc.code} applied (Rs. ${result.discountAmount.toLocaleString()} off)`,
    },
  };
}

export function getPreviewBlogPosts() {
  return PREVIEW_BLOG_POSTS;
}

export function getPreviewBlogPost(slug: string) {
  const post = PREVIEW_BLOG_POSTS.find((p) => p.slug === slug);
  if (!post) return null;
  const related = PREVIEW_BLOG_POSTS.filter((p) => p.slug !== slug);
  return { post, related };
}

export function getPreviewStaticPage(slug: string) {
  return PREVIEW_PAGES.find((p) => p.slug === slug) || null;
}
