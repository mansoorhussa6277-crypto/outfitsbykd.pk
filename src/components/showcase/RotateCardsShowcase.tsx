import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import type { Product, ProductVariant, ShowcaseConfig } from '../../types/store';
import { DetailDrawerShell } from './DetailDrawerShell';
import { ZoomableFrontImage } from './ZoomableFrontImage';
import { buildImageSrcSet } from '../../utils/imageOptimize';
import { ShopifyCheckoutModal, type ExpressCheckoutItem } from './ShopifyCheckoutModal';
import {
  BagDropAnimationOverlay,
  getBagDropTier,
  prefersReducedMotionNow,
  type BagDropSnapshot,
} from './BagDropAnimationOverlay';
import {
  buildVariantSummary,
  findMatchingVariant,
  isLightSwatch,
  resolveColorSwatch,
  resolveShowcaseOptions,
} from './showcaseOptions';
import { useFullSectionReveal } from './useFullSectionReveal';
import {
  fetchShowcasePayload,
  getCachedShowcasePayload,
  invalidateShowcaseCache,
} from '../../utils/showcaseData';

import fallbackCharcoalImg from '../../assets/images/garment_charcoal_tunic_1796932376341.webp';
import fallbackChampagneImg from '../../assets/images/garment_champagne_silk_1796932375685.webp';
import fallbackEspressoImg from '../../assets/images/garment_espresso_waistcoat_1796932377177.webp';
import fallbackIvoryImg from '../../assets/images/garment_ivory_olive_kurta_1796932377024.webp';
import fallbackCraftImg from '../../assets/images/artisanal_leather_shawl_craft_1796932377362.webp';

export interface RotateCardItem {
  id: string;
  productId?: number | null;
  productType?: string;
  name: string;
  image: string;
  price: number;
  compareAtPrice?: number | null;
  colorName: string;
  colorHex: string;
  rating: number;
  reviewCount: number;
  sizes: string[];
  colors?: string[];
  options?: Product['options'];
  variants?: ProductVariant[];
  description?: string;
}

export interface RotateCardsShowcaseProps {
  items?: RotateCardItem[];
  eyebrow?: string;
  heading?: string;
  subtitle?: string;
  effectsEnabled?: boolean;
  previewMode?: boolean;
}

export const DEFAULT_ROTATE_EYEBROW = 'Outfits By KD · Hoodie Studio';
export const DEFAULT_ROTATE_HEADING = 'The Collection.';
export const DEFAULT_ROTATE_SUBTITLE = 'Tap any card — it rotates to the front.';

export const STARTER_ROTATE_CARDS: RotateCardItem[] = [
  {
    id: 'kd-rotate-black-hoodie',
    name: 'Premium Black Hoodie',
    image: fallbackCharcoalImg,
    price: 2999,
    compareAtPrice: 4999,
    colorName: 'Black',
    colorHex: '#18181B',
    rating: 4.9,
    reviewCount: 2340,
    sizes: ['S', 'M', 'L', 'XL'],
    description: 'Heavyweight brushed fleece hoodie with clean drop shoulders.',
  },
  {
    id: 'kd-rotate-maroon-hoodie',
    name: 'Premium Maroon Hoodie',
    image: fallbackEspressoImg,
    price: 3199,
    compareAtPrice: 4999,
    colorName: 'Maroon',
    colorHex: '#5C1E2B',
    rating: 4.9,
    reviewCount: 1620,
    sizes: ['S', 'M', 'L', 'XL'],
    description: 'Deep burgundy heavyweight cotton fleece tailored for everyday drape.',
  },
  {
    id: 'kd-rotate-olive-hoodie',
    name: 'Premium Olive Hoodie',
    image: fallbackIvoryImg,
    price: 3199,
    compareAtPrice: 4999,
    colorName: 'Olive',
    colorHex: '#5E6648',
    rating: 4.8,
    reviewCount: 1180,
    sizes: ['S', 'M', 'L', 'XL'],
    description: 'Muted moss green fleece crafted with a structured double hood.',
  },
  {
    id: 'kd-rotate-grey-hoodie',
    name: 'Premium Grey Hoodie',
    image: fallbackCraftImg,
    price: 2999,
    compareAtPrice: 4999,
    colorName: 'Grey',
    colorHex: '#9CA3AF',
    rating: 4.9,
    reviewCount: 1845,
    sizes: ['S', 'M', 'L', 'XL'],
    description: 'Heather ash cotton fleece with a relaxed minimal silhouette.',
  },
  {
    id: 'kd-rotate-beige-hoodie',
    name: 'Premium Beige Hoodie',
    image: fallbackChampagneImg,
    price: 2999,
    compareAtPrice: 4999,
    colorName: 'Beige',
    colorHex: '#D2C2AA',
    rating: 4.9,
    reviewCount: 1990,
    sizes: ['S', 'M', 'L', 'XL'],
    description: 'Warm sand fleece finished with tonal ribbing and soft brushed lining.',
  },
];

const FALLBACK_SWATCHES = [
  { name: 'Black', hex: '#18181B' },
  { name: 'Beige', hex: '#D2C2AA' },
  { name: 'Maroon', hex: '#5C1E2B' },
  { name: 'Olive', hex: '#5E6648' },
  { name: 'Grey', hex: '#9CA3AF' },
];

type ViewportTier = 'mobile' | 'tablet' | 'desktop';

function getViewportTier(width: number): ViewportTier {
  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

function inferSwatch(title: string, idx: number): { colorName: string; colorHex: string } {
  const lower = title.toLowerCase();
  if (lower.includes('black') || lower.includes('charcoal') || lower.includes('noir')) {
    return { colorName: 'Black', colorHex: '#18181B' };
  }
  if (lower.includes('beige') || lower.includes('sand') || lower.includes('cream') || lower.includes('ivory')) {
    return { colorName: 'Beige', colorHex: '#D2C2AA' };
  }
  if (lower.includes('maroon') || lower.includes('burgundy') || lower.includes('wine') || lower.includes('red')) {
    return { colorName: 'Maroon', colorHex: '#5C1E2B' };
  }
  if (lower.includes('olive') || lower.includes('green') || lower.includes('sage') || lower.includes('moss')) {
    return { colorName: 'Olive', colorHex: '#5E6648' };
  }
  if (lower.includes('grey') || lower.includes('gray') || lower.includes('ash') || lower.includes('silver')) {
    return { colorName: 'Grey', colorHex: '#9CA3AF' };
  }
  if (lower.includes('navy') || lower.includes('blue')) {
    return { colorName: 'Navy', colorHex: '#1E293B' };
  }
  if (lower.includes('brown') || lower.includes('espresso') || lower.includes('coffee')) {
    return { colorName: 'Brown', colorHex: '#5C4033' };
  }
  const fb = FALLBACK_SWATCHES[idx % FALLBACK_SWATCHES.length];
  return { colorName: fb.name, colorHex: fb.hex };
}

function mapApiRowToRotateCard(row: any, idx: number): RotateCardItem {
  const title = String(row.name || row.title || `Hoodie ${idx + 1}`);
  const swatch = inferSwatch(title, idx);
  const rawPrice = Number(row.price || 0);
  const rawSale =
    row.salePrice !== null && row.salePrice !== undefined && Number(row.salePrice) > 0 && Number(row.salePrice) < rawPrice
      ? Number(row.salePrice)
      : null;
  const sizesRaw = Array.isArray(row.sizes) ? row.sizes.map(String).filter(Boolean) : [];
  const starterMatch = STARTER_ROTATE_CARDS[idx % STARTER_ROTATE_CARDS.length];
  return {
    id: String(row.id || `kd-rotate-${idx}`),
    productId: row.productId ?? null,
    productType: row.productType ? String(row.productType) : '',
    name: title,
    image: String(row.frontImage || row.image || starterMatch.image),
    price: rawSale ?? (rawPrice > 0 ? rawPrice : starterMatch.price),
    compareAtPrice: rawSale !== null ? rawPrice : rawPrice > 0 ? null : starterMatch.compareAtPrice,
    colorName: swatch.colorName,
    colorHex: swatch.colorHex,
    rating: 4.9,
    reviewCount: 1200 + ((idx * 317) % 1200),
    sizes: sizesRaw,
    colors: Array.isArray(row.colors) ? row.colors.map(String).filter(Boolean) : [],
    options: Array.isArray(row.options) ? row.options : [],
    variants: Array.isArray(row.variants) ? row.variants : [],
    description: String(row.description || ''),
  };
}

function wrappedDelta(index: number, active: number, total: number): number {
  if (total <= 1) return 0;
  let d = (index - active) % total;
  if (d > total / 2) d -= total;
  if (d < -total / 2) d += total;
  return d;
}

const CARD_DIMENSIONS_BY_TIER: Record<ViewportTier, { w: number; h: number; radius: number; border: number }> = {
  mobile: { w: 184, h: 274, radius: 22, border: 3 },
  tablet: { w: 248, h: 368, radius: 26, border: 4 },
  desktop: { w: 306, h: 454, radius: 30, border: 5 },
};

const SLOT_OFFSET_BY_TIER: Record<ViewportTier, { inner: number; outer: number }> = {
  mobile: { inner: 104, outer: 162 },
  tablet: { inner: 186, outer: 314 },
  desktop: { inner: 238, outer: 404 },
};

function hashRotateCardId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.max(1, Math.abs(h) % 900000);
}

export function RotateCardsShowcase({
  items: itemsProp,
  eyebrow,
  heading,
  subtitle,
  effectsEnabled: effectsProp,
  previewMode = false,
}: RotateCardsShowcaseProps) {
  const { addToCart, currency, settings, showToast, guestSessionId } = useStore();
  const initialShared = itemsProp === undefined ? getCachedShowcasePayload() : null;

  const [liveItems, setLiveItems] = useState<RotateCardItem[]>(() =>
    initialShared && initialShared.rotateCards.length > 0
      ? initialShared.rotateCards.map(mapApiRowToRotateCard)
      : []
  );
  const [liveConfig, setLiveConfig] = useState<Partial<ShowcaseConfig>>(
    () => initialShared?.config ?? {}
  );
  const [loaded, setLoaded] = useState<boolean>(itemsProp !== undefined || initialShared !== null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [extraSelections, setExtraSelections] = useState<Record<string, string>>({});
  const [sizePrompt, setSizePrompt] = useState(false);
  const [colorPrompt, setColorPrompt] = useState(false);
  const [extraPrompts, setExtraPrompts] = useState<Record<string, boolean>>({});
  const [buyingCardId, setBuyingCardId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [checkoutItem, setCheckoutItem] = useState<ExpressCheckoutItem | null>(null);
  const [bagSnapshot, setBagSnapshot] = useState<BagDropSnapshot | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [tier, setTier] = useState<ViewportTier>(() =>
    typeof window === 'undefined' ? 'desktop' : getViewportTier(window.innerWidth)
  );
  const [inView, setInView] = useState<boolean>(true);
  const [dragOffset, setDragOffset] = useState<number>(0);

  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    moved: boolean;
    didDrag: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    moved: false,
    didDrag: false,
  });

  useEffect(() => {
    if (itemsProp !== undefined) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    const loadData = async (forceFresh: boolean) => {
      try {
        const data = await fetchShowcasePayload({ forceFresh, usePrefetch: !forceFresh });
        if (cancelled) return;
        if (data) {
          if (Array.isArray(data.rotateCards) && data.rotateCards.length > 0) {
            setLiveItems(data.rotateCards.map(mapApiRowToRotateCard));
          } else {
            setLiveItems([]);
          }
          setLiveConfig(data.config || {});
        }
      } catch {
        // Keep starter showcase items seamlessly on network issues
      } finally {
        if (!cancelled) setLoaded(true);
      }
    };
    loadData(false);
    const onUpdated = () => {
      invalidateShowcaseCache();
      loadData(true);
    };
    window.addEventListener('obkd:showcase-updated', onUpdated);
    window.addEventListener('obkd:catalog-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('obkd:showcase-updated', onUpdated);
      window.removeEventListener('obkd:catalog-updated', onUpdated);
    };
  }, [itemsProp]);

  useEffect(() => {
    const el = sectionRef.current;
    const updateTier = () => {
      const w = el?.clientWidth || window.innerWidth;
      if (w > 0) setTier(getViewportTier(w));
    };
    updateTier();
    if (el && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateTier);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateTier, { passive: true });
    return () => window.removeEventListener('resize', updateTier);
  }, []);

  // Pause subtle floating animation whenever the showcase is off-screen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((e) => e.isIntersecting));
      },
      { rootMargin: '80px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const cards = useMemo(() => {
    if (itemsProp && itemsProp.length > 0) return itemsProp;
    if (liveItems.length > 0) return liveItems;
    return STARTER_ROTATE_CARDS;
  }, [itemsProp, liveItems]);

  const total = cards.length;

  useEffect(() => {
    if (activeIndex >= total && total > 0) setActiveIndex(0);
  }, [total, activeIndex]);

  const resolvedEyebrow = (eyebrow !== undefined ? eyebrow : liveConfig.rotateEyebrow) || DEFAULT_ROTATE_EYEBROW;
  const resolvedHeading = (heading !== undefined ? heading : liveConfig.rotateHeading) || DEFAULT_ROTATE_HEADING;
  const resolvedSubtitle = (subtitle !== undefined ? subtitle : liveConfig.rotateSubtitle) || DEFAULT_ROTATE_SUBTITLE;
  const effectsEnabled =
    effectsProp !== undefined
      ? effectsProp
      : liveConfig.rotateEffectsEnabled !== undefined
        ? Boolean(liveConfig.rotateEffectsEnabled)
        : true;
  const useEffects = effectsEnabled;

  const {
    hasEntered,
    settled: entranceSettled,
    enterCycle,
    forceSettle,
  } = useFullSectionReveal(sectionRef, {
    immediate: previewMode,
    disabled: !useEffects,
    settleMs: 1650,
    readyKey: `${loaded}-${total}`,
    replay: true,
  });

  const activeCard = cards[activeIndex] || cards[0];

  const activeOptionSet = useMemo(
    () =>
      activeCard
        ? resolveShowcaseOptions({
            sizes: activeCard.sizes,
            colors: activeCard.colors,
            options: activeCard.options,
            productType: activeCard.productType,
            name: activeCard.name,
          })
        : {
            sizes: [] as string[],
            colors: [] as string[],
            extraOptions: [] as Array<{ name: string; values: string[] }>,
            isFootwearSizing: false,
          },
    [activeCard]
  );

  useEffect(() => {
    setSelectedSize('');
    setSelectedColor('');
    setExtraSelections({});
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
  }, [activeCard?.id]);

  const validateCardOptions = () => {
    const needSize = activeOptionSet.sizes.length > 0 && !selectedSize;
    const needColor = activeOptionSet.colors.length > 0 && !selectedColor;
    const missingExtras: Record<string, boolean> = {};
    let hasMissingExtra = false;
    for (const opt of activeOptionSet.extraOptions) {
      if (!extraSelections[opt.name]) {
        missingExtras[opt.name] = true;
        hasMissingExtra = true;
      }
    }
    setSizePrompt(needSize);
    setColorPrompt(needColor);
    setExtraPrompts(missingExtras);
    if (needSize || needColor || hasMissingExtra) {
      const missing: string[] = [];
      if (needSize) missing.push('size');
      if (needColor) missing.push('color');
      for (const opt of activeOptionSet.extraOptions) {
        if (missingExtras[opt.name]) missing.push(opt.name.toLowerCase());
      }
      showToast(`Please select ${missing.join(' and ')} first`, 'error');
      return false;
    }
    return true;
  };

  const openWhatsappTab = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const matchedVariant = useMemo(() => {
    if (!activeCard) return null;
    return findMatchingVariant(activeCard.variants, selectedSize, selectedColor, extraSelections) || null;
  }, [activeCard, selectedSize, selectedColor, extraSelections]);

  const activeEffectivePrice = useMemo(() => {
    if (matchedVariant && Number(matchedVariant.price) > 0) return Number(matchedVariant.price);
    return activeCard?.price || 0;
  }, [matchedVariant, activeCard]);

  const activeComparePrice = useMemo(() => {
    if (matchedVariant && Number(matchedVariant.compare_at_price || 0) > activeEffectivePrice) {
      return Number(matchedVariant.compare_at_price);
    }
    if (activeCard?.compareAtPrice && activeCard.compareAtPrice > activeEffectivePrice) {
      return activeCard.compareAtPrice;
    }
    return null;
  }, [matchedVariant, activeCard, activeEffectivePrice]);

  const rotateBy = useCallback(
    (step: number) => {
      if (total <= 1) return;
      forceSettle();
      setActiveIndex((prev) => (prev + step + total) % total);
    },
    [total, forceSettle]
  );

  const rotateTo = useCallback(
    (targetIdx: number) => {
      if (total <= 0) return;
      const next = ((targetIdx % total) + total) % total;
      if (next === activeIndex) return;
      forceSettle();
      setActiveIndex(next);
    },
    [total, activeIndex, forceSettle]
  );

  const handleCardClick = (idx: number, isFront: boolean) => {
    if (dragRef.current.didDrag) return;
    if (!isFront) {
      rotateTo(idx);
      return;
    }
    setActiveIndex(idx);
    setSelectedSize('');
    setSelectedColor('');
    setExtraSelections({});
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
    setDetailsOpen(true);
  };

  const buildActiveSummary = () =>
    buildVariantSummary(selectedSize, selectedColor, extraSelections, activeOptionSet.isFootwearSizing);

  const handleAddToCart = async () => {
    if (!activeCard) return;
    if (!validateCardOptions()) return;
    const summary = buildActiveSummary();
    const realProdId = activeCard.productId ? Number(activeCard.productId) : -hashRotateCardId(`${activeCard.id}-${summary}`);
    const realVariantId = matchedVariant?.id ?? -hashRotateCardId(`${activeCard.id}-${summary}`);
    const variantTitle = summary || 'Standard';

    const syntheticProduct: Product = {
      id: realProdId,
      title: activeCard.name,
      slug: activeCard.id,
      description: activeCard.description || 'Heavyweight brushed fleece hoodie.',
      vendor: 'Outfits By KD',
      product_type: activeCard.productType || 'Apparel',
      tags: ['hoodie', 'showcase'],
      status: 'active',
      is_featured: 1,
      is_new: 1,
      fabric: 'Heavyweight Fleece',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      images: activeCard.image
        ? [{ id: realProdId, product_id: realProdId, url: activeCard.image, alt_text: activeCard.name, position: 0 }]
        : [],
      options: activeCard.options?.length
        ? activeCard.options
        : activeOptionSet.sizes.length
          ? [{ id: realProdId, product_id: realProdId, name: 'Size', position: 0, values: activeOptionSet.sizes }]
          : [],
      variants: activeCard.variants || [],
    };
    const syntheticVariant: ProductVariant = matchedVariant || {
      id: realVariantId,
      product_id: realProdId,
      sku: `KD-RC-${Math.abs(realVariantId)}`,
      price: activeEffectivePrice,
      compare_at_price: activeComparePrice,
      stock_quantity: 12,
      weight: 0.7,
      option1: selectedSize || selectedColor || 'Standard',
      option2: selectedSize && selectedColor ? selectedColor : null,
      allow_backorder: 1,
      track_inventory: 0,
    };

    try {
      await addToCart(syntheticProduct, syntheticVariant, 1, false);
    } catch {
      // non-blocking
    }
    apiFetch('/api/cart/sync', {
      method: 'POST',
      body: JSON.stringify({
        session_id: guestSessionId || `guest_${Date.now()}`,
        subtotal: activeEffectivePrice,
        items: [{ title: activeCard.name, variant_title: variantTitle, price: activeEffectivePrice, quantity: 1, image: activeCard.image }],
      }),
    }).catch(() => {});
    showToast(`${activeCard.name}${summary ? ` (${summary})` : ''} added to cart`, 'success');
    setDetailsOpen(false);
  };

  const handleBuyNow = () => {
    if (!activeCard || bagSnapshot) return;
    if (!validateCardOptions()) return;
    const summary = buildActiveSummary();
    const realProdId = activeCard.productId ? Number(activeCard.productId) : -hashRotateCardId(`${activeCard.id}-${summary}`);
    const realVariantId = matchedVariant?.id ?? -hashRotateCardId(`${activeCard.id}-${summary}`);
    const expressItem: ExpressCheckoutItem = {
      product_id: realProdId,
      variant_id: realVariantId,
      title: activeCard.name,
      variant_title: summary || 'Standard',
      sku: matchedVariant?.sku || `KD-RC-${Math.abs(realVariantId)}`,
      price: activeEffectivePrice,
      quantity: 1,
      image: activeCard.image,
      weight: matchedVariant?.weight || 0.7,
    };

    const cardEl = cardRefs.current[activeCard.id];
    const rect = cardEl?.getBoundingClientRect();
    const fallbackDims = CARD_DIMENSIONS_BY_TIER[tier];
    const startRect = rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      : { left: window.innerWidth / 2 - fallbackDims.w / 2, top: 180, width: fallbackDims.w, height: fallbackDims.h };

    const cardSnap = activeCard;
    const effPrice = activeEffectivePrice;
    const cmpPrice = activeComparePrice;
    const sz = selectedSize;
    const col = selectedColor;
    const optSizes = activeOptionSet.sizes;
    const mVar = matchedVariant;

    setDetailsOpen(false);
    setBuyingCardId(cardSnap.id);
    setBagSnapshot({
      runId: Date.now(),
      imageUrl: cardSnap.image,
      startRect,
      tier: getBagDropTier(),
      reducedMotion: prefersReducedMotionNow(),
      imgFitClass: 'object-cover object-top',
      imgExtraClass: 'rounded-[20px]',
      cardFrameClass: 'overflow-hidden rounded-[22px] bg-transparent',
      onCommit: () => {
        const syntheticProduct: Product = {
          id: realProdId,
          title: cardSnap.name,
          slug: cardSnap.id,
          description: cardSnap.description || 'Heavyweight brushed fleece hoodie.',
          vendor: 'Outfits By KD',
          product_type: cardSnap.productType || 'Apparel',
          tags: ['hoodie', 'showcase'],
          status: 'active',
          is_featured: 1,
          is_new: 1,
          fabric: 'Heavyweight Fleece',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          images: cardSnap.image
            ? [{ id: realProdId, product_id: realProdId, url: cardSnap.image, alt_text: cardSnap.name, position: 0 }]
            : [],
          options: cardSnap.options?.length
            ? cardSnap.options
            : optSizes.length
              ? [{ id: realProdId, product_id: realProdId, name: 'Size', position: 0, values: optSizes }]
              : [],
          variants: cardSnap.variants || [],
        };
        const syntheticVariant: ProductVariant = mVar || {
          id: realVariantId,
          product_id: realProdId,
          sku: `KD-RC-${Math.abs(realVariantId)}`,
          price: effPrice,
          compare_at_price: cmpPrice,
          stock_quantity: 12,
          weight: 0.7,
          option1: sz || col || 'Standard',
          option2: sz && col ? col : null,
          allow_backorder: 1,
          track_inventory: 0,
        };
        Promise.resolve(addToCart(syntheticProduct, syntheticVariant, 1, false)).catch(() => {});
      },
      onComplete: () => {
        setBuyingCardId(null);
        setBagSnapshot(null);
        setCheckoutItem(expressItem);
      },
    });
  };

  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const whatsappUrl = useMemo(() => {
    if (!activeCard) return '#';
    const summary = buildVariantSummary(selectedSize, selectedColor, extraSelections, activeOptionSet.isFootwearSizing);
    const detailPart = summary ? ` (${summary})` : '';
    const msg = `Assalam-o-Alaikum Outfits By KD, I would like to order "${activeCard.name}"${detailPart} — ${formatMoney(activeEffectivePrice, currency)}.`;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
  }, [activeCard, activeOptionSet.isFootwearSizing, selectedSize, selectedColor, extraSelections, activeEffectivePrice, currency, whatsappNumber]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest('[data-no-drag="true"]')) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      didDrag: false,
    };
    setDragOffset(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (!dragRef.current.moved) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        dragRef.current.active = false;
        setDragOffset(0);
        return;
      }
      if (Math.abs(dx) > 6) {
        dragRef.current.moved = true;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    }
    if (dragRef.current.moved) {
      dragRef.current.didDrag = true;
      setDragOffset(Math.max(-90, Math.min(90, dx * 0.45)));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    setDragOffset(0);
    if (wasMoved && Math.abs(dx) >= 34) {
      rotateBy(dx < 0 ? 1 : -1);
    }
    window.setTimeout(() => {
      dragRef.current.didDrag = false;
    }, 60);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      rotateBy(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      rotateBy(-1);
    }
  };

  const cardDims = CARD_DIMENSIONS_BY_TIER[tier];
  const stageHeight = tier === 'mobile' ? 310 : tier === 'tablet' ? 426 : 518;
  const offsets = SLOT_OFFSET_BY_TIER[tier];

  if (!previewMode && liveConfig.showRotateShowcase === false) return null;
  if (total === 0) return null;

  return (
    <section
      ref={sectionRef}
      aria-label={resolvedHeading}
      data-reveal-cycle={enterCycle}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="relative w-full overflow-hidden bg-transparent text-[#1F2937] pt-8 md:pt-12 pb-12 md:pb-16 select-none focus:outline-none"
    >
      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] text-center mb-4 md:mb-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#6B7280]">
          {resolvedEyebrow}
        </p>
        <h2 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1F2937] [text-wrap:balance]">
          {resolvedHeading}
        </h2>
        <p className="mt-1.5 text-xs text-[#6B7280]">{resolvedSubtitle}</p>
      </div>

      <div className="relative z-10 w-full">
        {/* Soft edge-only white fades strictly on mobile (and Admin mobile preview) — well clear of the center card */}
        {tier === 'mobile' && (
          <>
            <div
              aria-hidden="true"
              style={{
                width: 'clamp(34px, 14%, 62px)',
                background:
                  'linear-gradient(to right, #FFFFFF 0%, rgba(255, 255, 255, 0.84) 30%, rgba(255, 255, 255, 0.28) 68%, rgba(255, 255, 255, 0) 100%)',
              }}
              className="pointer-events-none absolute inset-y-0 left-0 z-[60]"
            />
            <div
              aria-hidden="true"
              style={{
                width: 'clamp(34px, 14%, 62px)',
                background:
                  'linear-gradient(to left, #FFFFFF 0%, rgba(255, 255, 255, 0.84) 30%, rgba(255, 255, 255, 0.28) 68%, rgba(255, 255, 255, 0) 100%)',
              }}
              className="pointer-events-none absolute inset-y-0 right-0 z-[60]"
            />
          </>
        )}
        <div className="relative mx-auto w-full max-w-[1320px] px-2 sm:px-6">
          <div>
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              style={{
                height: `${stageHeight}px`,
                perspective: useEffects ? '1150px' : 'none',
                touchAction: 'pan-y',
              }}
              className="relative w-full flex items-center justify-center cursor-grab active:cursor-grabbing"
            >
            {cards.map((card, idx) => {
              const delta = wrappedDelta(idx, activeIndex, total);
              const absDelta = Math.abs(delta);
              const isFront = delta === 0;
              const isVisibleSlot = absDelta <= 2;

              let targetX = 0;
              let targetY = 0;
              let targetScale = 1;
              let targetRotateY = 0;
              let targetOpacity = 1;
              let zIndex = 50;

              if (delta === -1) {
                targetX = -offsets.inner;
                targetY = tier === 'mobile' ? 4 : 6;
                targetScale = tier === 'mobile' ? 0.8 : 0.81;
                targetRotateY = useEffects ? -26 : 0;
                targetOpacity = 1;
                zIndex = 36;
              } else if (delta === 1) {
                targetX = offsets.inner;
                targetY = tier === 'mobile' ? 4 : 6;
                targetScale = tier === 'mobile' ? 0.8 : 0.81;
                targetRotateY = useEffects ? 26 : 0;
                targetOpacity = 1;
                zIndex = 36;
              } else if (delta === -2) {
                targetX = -offsets.outer;
                targetY = tier === 'mobile' ? 8 : 12;
                targetScale = tier === 'mobile' ? 0.62 : 0.64;
                targetRotateY = useEffects ? -34 : 0;
                targetOpacity = tier === 'mobile' ? 0.72 : 0.92;
                zIndex = 20;
              } else if (delta === 2) {
                targetX = offsets.outer;
                targetY = tier === 'mobile' ? 8 : 12;
                targetScale = tier === 'mobile' ? 0.62 : 0.64;
                targetRotateY = useEffects ? 34 : 0;
                targetOpacity = tier === 'mobile' ? 0.72 : 0.92;
                zIndex = 20;
              } else if (!isFront) {
                targetX = delta > 0 ? offsets.outer + 60 : -(offsets.outer + 60);
                targetY = 16;
                targetScale = 0.52;
                targetRotateY = useEffects ? (delta > 0 ? 40 : -40) : 0;
                targetOpacity = 0;
                zIndex = 10;
              }

              const tuckedBehind = useEffects && !hasEntered && !isFront;
              const isEntrancePhase = useEffects && hasEntered && !entranceSettled && isVisibleSlot && dragOffset === 0;
              const tx = tuckedBehind ? 0 : targetX + dragOffset * (isFront ? 0.85 : 0.45);
              const ty = tuckedBehind ? 4 : targetY;
              const tz = isFront ? 0 : -absDelta * 40;
              const tuckedScale = absDelta === 1 ? 0.84 : 0.74;
              const tuckedOp = 0;
              const scale = tuckedBehind
                ? tuckedScale
                : useEffects && !hasEntered && isFront
                  ? 0.92
                  : targetScale;
              const rotateY = tuckedBehind ? 0 : targetRotateY;
              const opacity = tuckedBehind ? tuckedOp : targetOpacity;

              // Mask away the inner/back portion of side cards tucked behind the card in front of them
              // so transparent garments never show the back card bleeding through, while keeping the
              // outer part visibly emerging from behind the front card.
              let backEdgeMask: string | undefined;
              if (!isFront && isVisibleSlot && !tuckedBehind) {
                const safeScale = Math.max(0.4, scale);
                const scaledHalfW = (cardDims.w * safeScale) / 2;
                const innerScale = tier === 'mobile' ? 0.8 : 0.81;
                const frontDragShift = dragOffset * 0.85;
                const innerDragShift = dragOffset * 0.45;
                if (delta > 0) {
                  const blockerRight =
                    absDelta === 1
                      ? frontDragShift + cardDims.w * 0.5 * 0.94
                      : offsets.inner + innerDragShift + cardDims.w * innerScale * 0.5 * 0.94;
                  const screenLeft = tx - scaledHalfW;
                  const overlapScreenPx = Math.max(0, blockerRight - screenLeft);
                  const hideLocalPx = Math.min(cardDims.w * 0.82, overlapScreenPx / safeScale);
                  if (hideLocalPx > 0.5) {
                    const fadeEndPx = Math.min(cardDims.w, hideLocalPx + 10);
                    backEdgeMask = `linear-gradient(to right, transparent 0px, transparent ${hideLocalPx.toFixed(1)}px, #000 ${fadeEndPx.toFixed(1)}px, #000 100%)`;
                  }
                } else {
                  const blockerLeft =
                    absDelta === 1
                      ? frontDragShift - cardDims.w * 0.5 * 0.94
                      : -offsets.inner + innerDragShift - cardDims.w * innerScale * 0.5 * 0.94;
                  const screenRight = tx + scaledHalfW;
                  const overlapScreenPx = Math.max(0, screenRight - blockerLeft);
                  const hideLocalPx = Math.min(cardDims.w * 0.82, overlapScreenPx / safeScale);
                  if (hideLocalPx > 0.5) {
                    const fadeEndPx = Math.min(cardDims.w, hideLocalPx + 10);
                    backEdgeMask = `linear-gradient(to left, transparent 0px, transparent ${hideLocalPx.toFixed(1)}px, #000 ${fadeEndPx.toFixed(1)}px, #000 100%)`;
                  }
                }
              }

              const cardShadow = useEffects
                ? tier === 'mobile'
                  ? isFront
                    ? '0 10px 22px -8px rgba(15, 23, 42, 0.16)'
                    : '0 6px 14px -6px rgba(15, 23, 42, 0.12)'
                  : isFront
                    ? '0 26px 56px -14px rgba(15, 23, 42, 0.22), 0 8px 20px -8px rgba(15, 23, 42, 0.12)'
                    : absDelta === 1
                      ? '0 18px 36px -12px rgba(15, 23, 42, 0.18), 0 4px 12px -6px rgba(15, 23, 42, 0.10)'
                      : '0 12px 24px -10px rgba(15, 23, 42, 0.14)'
                : 'none';

              const entranceAnim = isEntrancePhase
                ? isFront
                  ? 'rotateCardCenterPop 950ms cubic-bezier(0.22, 1, 0.36, 1) both'
                  : `rotateCardFanOut ${absDelta === 2 ? 1350 : 1150}ms cubic-bezier(0.22, 1, 0.36, 1) ${absDelta === 2 ? 180 : 80}ms both`
                : 'none';

              const transitionValue =
                dragOffset !== 0 || isEntrancePhase
                  ? 'none'
                  : useEffects
                    ? 'transform 640ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'transform 260ms ease-out, opacity 220ms ease-out';

              const imgFailed = failedImages[card.id] || !card.image;

              const cardStyle: React.CSSProperties & Record<string, string | number> = {
                width: `${cardDims.w}px`,
                height: `${cardDims.h}px`,
                borderRadius: `${cardDims.radius}px`,
                borderWidth: `${cardDims.border}px`,
                zIndex,
                opacity: isVisibleSlot ? opacity : 0,
                visibility: isVisibleSlot && !tuckedBehind ? 'visible' : 'hidden',
                transform: useEffects
                  ? `translate3d(${tx}px, ${ty}px, ${tz}px) rotateY(${rotateY}deg) scale(${scale})`
                  : `translate3d(${tx}px, 0, 0) scale(${scale})`,
                boxShadow: cardShadow,
                transition: transitionValue,
                animation: entranceAnim,
                willChange: 'transform, opacity',
                pointerEvents: isVisibleSlot ? 'auto' : 'none',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                '--rc-tx': `${targetX}px`,
                '--rc-ty': `${targetY}px`,
                '--rc-tz': `${tz}px`,
                '--rc-ry': `${targetRotateY}deg`,
                '--rc-scale': targetScale,
                '--rc-scale-start': tuckedScale,
                '--rc-op': targetOpacity,
                '--rc-op-start': 0,
                '--rc-dir': delta >= 0 ? 1 : -1,
              };

              const enableSway = useEffects && entranceSettled && isVisibleSlot && dragOffset === 0;
              const swayDuration = isFront ? 5.2 : absDelta === 1 ? 5.8 : 6.4;
              const swayDelay = -((idx * 1.15) % 5.2);

              const isBuyingThis = buyingCardId === card.id;

              return (
                <div
                  key={card.id}
                  style={{
                    ...cardStyle,
                    borderWidth: 0,
                    background: 'transparent',
                    boxShadow: 'none',
                    overflow: 'visible',
                    ...(isBuyingThis
                      ? {
                          opacity: 0,
                          visibility: 'hidden',
                          pointerEvents: 'none',
                          transition: 'none',
                        }
                      : {}),
                  }}
                  className="absolute pointer-events-none"
                >
                  <div
                    style={
                      enableSway
                        ? {
                            animationName: 'rotateCardGentleSway',
                            animationDuration: `${swayDuration}s`,
                            animationTimingFunction: 'ease-in-out',
                            animationDelay: `${swayDelay.toFixed(2)}s`,
                            animationIterationCount: 'infinite',
                            animationPlayState: inView ? 'running' : 'paused',
                            willChange: 'transform',
                          }
                        : undefined
                    }
                    className={`h-full w-full ${enableSway ? 'rotate-card-gentle-sway' : ''}`}
                  >
                    <button
                      ref={(el) => {
                        cardRefs.current[card.id] = el;
                      }}
                      type="button"
                      aria-label={isFront ? `Open details for ${card.name}` : `Rotate ${card.name} to front`}
                      aria-pressed={isFront}
                      onClick={() => handleCardClick(idx, isFront)}
                      style={{
                        borderRadius: `${cardDims.radius}px`,
                        borderWidth: 0,
                        pointerEvents: isVisibleSlot ? 'auto' : 'none',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        ...(backEdgeMask
                          ? {
                              maskImage: backEdgeMask,
                              WebkitMaskImage: backEdgeMask,
                            }
                          : {}),
                      }}
                      className="h-full w-full overflow-hidden bg-transparent p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2937] focus-visible:ring-offset-2"
                    >
                      {imgFailed ? (
                        <span
                          className="block h-full w-full"
                          style={{ backgroundColor: card.colorHex }}
                          aria-hidden="true"
                        />
                      ) : (
                        <img
                          src={card.image}
                          srcSet={buildImageSrcSet(card.image)}
                          sizes="(max-width: 639px) 184px, (max-width: 1023px) 248px, 306px"
                          alt={card.name}
                          width={cardDims.w}
                          height={cardDims.h}
                          draggable={false}
                          loading={isVisibleSlot ? 'eager' : 'lazy'}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() => setFailedImages((prev) => ({ ...prev, [card.id]: true }))}
                          className="h-full w-full object-cover object-top select-none pointer-events-none"
                        />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        </div>
      </div>

      {activeCard && (
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] mt-6 sm:mt-8 flex flex-col items-center gap-4">
          <div className="inline-flex items-baseline gap-2.5 tabular-nums">
            <p className="text-lg sm:text-xl font-semibold text-[#1F2937]">
              {formatMoney(activeEffectivePrice, currency)}
            </p>
            {activeComparePrice && (
              <span className="text-xs sm:text-sm text-[#6B7280] line-through">
                {formatMoney(activeComparePrice, currency)}
              </span>
            )}
          </div>

          {total > 1 && (
            <div className="flex items-center justify-center gap-2" role="tablist" aria-label="Choose featured item">
              {cards.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  aria-label={`Show ${c.name}`}
                  onClick={() => rotateTo(idx)}
                  className={`h-1.5 rounded-full transition-[transform,opacity,background-color] duration-300 cursor-pointer ${
                    idx === activeIndex
                      ? 'w-7 bg-[#1F2937]'
                      : 'w-2 bg-[#D1D5DB] hover:bg-[#6B7280]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <DetailDrawerShell
        open={Boolean(detailsOpen && activeCard)}
        onClose={() => setDetailsOpen(false)}
        eyebrow={resolvedEyebrow}
        title={activeCard?.name || ''}
      >
        {activeCard && (
          <>
            <ZoomableFrontImage
              src={failedImages[activeCard.id] ? '' : activeCard.image}
              alt={activeCard.name}
              shadowFilter="none"
              surfaceClassName="border-0 bg-transparent"
              paddingClassName="px-4 py-4"
              containerClassName="h-[260px] sm:h-[300px] max-w-[400px]"
            />

            <div className="flex items-baseline justify-between gap-4 border-b border-[#E8E8E8] pb-4">
              <div className="inline-flex items-baseline gap-2.5 tabular-nums">
                <span className="text-2xl font-semibold text-[#1F2937]">
                  {formatMoney(activeEffectivePrice, currency)}
                </span>
                {activeComparePrice && (
                  <span className="text-sm text-[#6B7280] line-through">
                    {formatMoney(activeComparePrice, currency)}
                  </span>
                )}
              </div>
            </div>

            {activeOptionSet.colors.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                    Select Color{selectedColor ? ` · ${selectedColor}` : ''}
                  </span>
                  {colorPrompt && <span className="text-[#DC2626] font-medium">Please select a color</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeOptionSet.colors.map((colorName) => {
                    const active = selectedColor === colorName;
                    const hex = resolveColorSwatch(colorName);
                    const light = hex ? isLightSwatch(hex) : false;
                    return (
                      <button
                        key={colorName}
                        type="button"
                        onClick={() => {
                          setSelectedColor(colorName);
                          setColorPrompt(false);
                        }}
                        className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors inline-flex items-center gap-2 cursor-pointer ${
                          active
                            ? 'border-[#1F2937] bg-[#1F2937] text-white'
                            : colorPrompt
                            ? 'border-[#DC2626] bg-white text-[#1F2937]'
                            : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                        }`}
                      >
                        {hex && (
                          <span
                            className={`h-3.5 w-3.5 rounded-full shrink-0 border ${
                              light || active ? 'border-white/50' : 'border-black/15'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        )}
                        <span>{colorName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeOptionSet.sizes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                    Select Size{selectedSize ? ` · ${selectedSize}` : ''}
                  </span>
                  {sizePrompt && <span className="text-[#DC2626] font-medium">Please select a size</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeOptionSet.sizes.map((size) => {
                    const active = selectedSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => {
                          setSelectedSize(size);
                          setSizePrompt(false);
                        }}
                        className={`min-w-[50px] min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold tabular-nums border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'border-[#1F2937] bg-[#1F2937] text-white'
                            : sizePrompt
                            ? 'border-[#DC2626] bg-white text-[#1F2937]'
                            : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeOptionSet.extraOptions.map((opt) => {
              const showExtraPrompt = Boolean(extraPrompts[opt.name]);
              return (
                <div key={opt.name} className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                      Select {opt.name}{extraSelections[opt.name] ? ` · ${extraSelections[opt.name]}` : ''}
                    </span>
                    {showExtraPrompt && (
                      <span className="text-[#DC2626] font-medium">Please select {opt.name.toLowerCase()}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opt.values.map((val) => {
                      const active = extraSelections[opt.name] === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setExtraSelections((prev) => ({ ...prev, [opt.name]: val }));
                            setExtraPrompts((prev) => ({ ...prev, [opt.name]: false }));
                          }}
                          className={`min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#1F2937] bg-[#1F2937] text-white'
                              : showExtraPrompt
                              ? 'border-[#DC2626] bg-white text-[#1F2937]'
                              : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="border-t border-[#E8E8E8] pt-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(bagSnapshot)}
                  onClick={handleBuyNow}
                  className="w-full min-h-[46px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-white hover:bg-[#374151] hover:border-[#374151] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {bagSnapshot ? 'Packing...' : 'Buy Now'}
                </button>

                <button
                  type="button"
                  disabled={Boolean(bagSnapshot)}
                  onClick={handleAddToCart}
                  className="w-full min-h-[46px] rounded-lg border border-[#1F2937] bg-white px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937] hover:bg-[#F7F7F8] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>Add to Cart</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!validateCardOptions()) return;
                  openWhatsappTab(whatsappUrl);
                }}
                className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-2 border border-[#E8E8E8] bg-white px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#1F2937] hover:bg-[#F7F7F8] hover:border-[#D1D5DB] transition-colors cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[#15803D]" />
                <span>Order on WhatsApp</span>
              </button>
            </div>

            {activeCard.description && (
              <p className="border-t border-[#E8E8E8] pt-4 text-xs leading-relaxed text-[#6B7280]">
                {activeCard.description}
              </p>
            )}
          </>
        )}
      </DetailDrawerShell>

      <BagDropAnimationOverlay snapshot={bagSnapshot} />

      <ShopifyCheckoutModal
        open={Boolean(checkoutItem)}
        item={checkoutItem}
        onClose={() => setCheckoutItem(null)}
      />
    </section>
  );
}
