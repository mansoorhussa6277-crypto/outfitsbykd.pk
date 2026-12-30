import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Filter, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { formatMoney } from '../utils/format';
import {
  Button,
  Drawer,
  ProductCard,
  ProductCardSkeleton,
  ProductImage,
  Skeleton,
  isBagKeyword,
  isFootwearImageUrl,
  isFootwearKeyword,
  resolveCleanProductImageUrl,
} from '../components/ui/DesignSystem';
import type { Collection, CurrencyCode, Product } from '../types/store';

interface CollectionFacets {
  sizes: Record<string, number>;
  colors: Record<string, number>;
  vendors: Record<string, number>;
  tags: Record<string, number>;
  priceRange: { min: number; max: number };
}

interface CachedCollectionEntry {
  collection: Collection | null;
  products: Product[];
  totalCount: number;
  totalPages: number;
  facets: CollectionFacets;
  fetchedAt: number;
}

const COLLECTION_CACHE_TTL_MS = 5 * 60 * 1000;
const collectionCache = new Map<string, CachedCollectionEntry>();
const EMPTY_FACETS: CollectionFacets = { sizes: {}, colors: {}, vendors: {}, tags: {}, priceRange: { min: 0, max: 20000 } };

function getProductPrice(product: Product): number {
  const val = Number(product?.variants?.[0]?.price ?? 0);
  return Number.isFinite(val) ? val : 0;
}

function computeClientFacets(products: Product[]): CollectionFacets {
  const sizes: Record<string, number> = {};
  const colors: Record<string, number> = {};
  const vendors: Record<string, number> = {};
  const tags: Record<string, number> = {};
  let minP = Infinity;
  let maxP = 0;

  for (const p of products) {
    const seenSizes = new Set<string>();
    const seenColors = new Set<string>();
    for (const v of p.variants || []) {
      const vp = Number(v.price ?? 0);
      if (Number.isFinite(vp) && vp > 0) {
        if (vp < minP) minP = vp;
        if (vp > maxP) maxP = vp;
      }
      const s = String(v.option1 || '').trim();
      if (s && !seenSizes.has(s)) {
        seenSizes.add(s);
        sizes[s] = (sizes[s] || 0) + 1;
      }
      const c = String(v.option2 || '').trim();
      if (c && !seenColors.has(c)) {
        seenColors.add(c);
        colors[c] = (colors[c] || 0) + 1;
      }
    }
    const vendor = String(p.vendor || '').trim();
    if (vendor) vendors[vendor] = (vendors[vendor] || 0) + 1;
    const rawTags = Array.isArray(p.tags)
      ? p.tags
      : typeof p.tags === 'string'
        ? (p.tags as string).split(',').map((t) => t.trim()).filter(Boolean)
        : [];
    for (const tg of rawTags) {
      if (tg) tags[tg] = (tags[tg] || 0) + 1;
    }
  }

  return {
    sizes,
    colors,
    vendors,
    tags,
    priceRange: {
      min: Number.isFinite(minP) ? Math.floor(minP) : 0,
      max: maxP > 0 ? Math.ceil(maxP) : 20000,
    },
  };
}

interface FilterPanelProps {
  currency: CurrencyCode;
  size: string;
  color: string;
  brand: string;
  tag: string;
  inStock: boolean;
  rating: string;
  sliderMin: number;
  sliderMax: number;
  draftPriceMax: number | null;
  hasActiveFilters: boolean;
  facets: CollectionFacets;
  onUpdateParam: (key: string, val: string) => void;
  onClearFilters: () => void;
  onDraftPriceChange: (val: number) => void;
  onDraftPriceCommit: (val: number) => void;
}

const FilterPanel = React.memo(function FilterPanel({
  currency,
  size,
  color,
  brand,
  tag,
  inStock,
  rating,
  sliderMin,
  sliderMax,
  draftPriceMax,
  hasActiveFilters,
  facets,
  onUpdateParam,
  onClearFilters,
  onDraftPriceChange,
  onDraftPriceCommit,
}: FilterPanelProps) {
  const effectiveMaxValue = draftPriceMax !== null ? Math.min(Math.max(draftPriceMax, sliderMin), sliderMax) : sliderMax;
  const showingAny = effectiveMaxValue >= sliderMax;

  return (
    <div className="space-y-6 text-sm text-[var(--text)] store-card p-5">
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
        <span className="font-semibold text-[var(--text)] flex items-center gap-2 uppercase text-xs tracking-[0.12em]">
          <Filter className="h-4 w-4 text-[var(--dark)]" />
          Filters
        </span>
        {hasActiveFilters && (
          <button type="button" onClick={onClearFilters} className="text-xs font-medium text-[var(--text)] hover:underline cursor-pointer">
            Reset All
          </button>
        )}
      </div>

      {/* Availability */}
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={inStock}
          onChange={(e) => onUpdateParam('in_stock', e.target.checked ? 'true' : '')}
          className="h-4 w-4 accent-[var(--dark)]"
        />
        <span className="text-sm text-[var(--text-muted)]">In Stock Only</span>
      </label>

      {/* Price Ceiling Slider (smooth local drag, commits cleanly without jumping page) */}
      <div className="space-y-2">
        <div className="flex justify-between text-xs font-medium text-[var(--text-muted)]">
          <span>Max Price</span>
          <span className="tabular-nums text-[var(--text)] font-bold">{showingAny ? 'Any' : formatMoney(effectiveMaxValue, currency)}</span>
        </div>
        <input
          type="range"
          min={sliderMin}
          max={sliderMax}
          step={500}
          value={effectiveMaxValue}
          onChange={(e) => onDraftPriceChange(Number(e.target.value))}
          onPointerUp={(e) => onDraftPriceCommit(Number((e.target as HTMLInputElement).value))}
          onMouseUp={(e) => onDraftPriceCommit(Number((e.target as HTMLInputElement).value))}
          onTouchEnd={(e) => onDraftPriceCommit(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => onDraftPriceCommit(Number((e.target as HTMLInputElement).value))}
          className="w-full accent-[var(--dark)] cursor-pointer"
        />
        <div className="flex justify-between text-[11px] tabular-nums text-[var(--text-muted)]">
          <span>{formatMoney(sliderMin, currency)}</span>
          <span>{formatMoney(sliderMax, currency)}</span>
        </div>
      </div>

      {/* Size Filter */}
      {Object.keys(facets?.sizes || {}).length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Size</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(facets?.sizes || {}).map(([s, cnt]) => (
              <button
                key={s}
                type="button"
                onClick={() => onUpdateParam('size', size === s ? '' : s)}
                className={`rounded-[var(--radius)] px-2.5 py-1 text-xs border cursor-pointer tabular-nums transition-colors ${
                  size === s ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)] font-medium' : 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                }`}
              >
                {s} ({cnt})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Color Swatches */}
      {Object.keys(facets?.colors || {}).length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Color</p>
          <div className="space-y-1.5">
            {Object.entries(facets?.colors || {}).map(([c, cnt]) => (
              <button
                key={c}
                type="button"
                onClick={() => onUpdateParam('color', color === c ? '' : c)}
                className={`flex w-full items-center justify-between rounded-[var(--radius)] px-2.5 py-1.5 text-xs border cursor-pointer transition-colors ${
                  color === c ? 'border-[var(--dark)] bg-[var(--off-white)] font-medium text-[var(--text)]' : 'border-transparent hover:bg-[var(--off-white)] text-[var(--text-muted)]'
                }`}
              >
                <span>{c}</span>
                <span className="tabular-nums text-[var(--text-muted)]">({cnt})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Brand */}
      {Object.keys(facets?.vendors || {}).length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Brand</p>
          <div className="space-y-1">
            {Object.entries(facets?.vendors || {}).map(([v, cnt]) => (
              <button
                key={v}
                type="button"
                onClick={() => onUpdateParam('brand', brand === v ? '' : v)}
                className={`flex w-full items-center justify-between rounded-[var(--radius)] px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                  brand === v ? 'bg-[var(--dark)] text-[var(--white)] font-medium' : 'text-[var(--text-muted)] hover:bg-[var(--off-white)]'
                }`}
              >
                <span>{v}</span>
                <span className="tabular-nums opacity-75">({cnt})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Rating */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Minimum Rating</p>
        <div className="flex gap-1.5">
          {['4', '3'].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onUpdateParam('rating', rating === r ? '' : r)}
              className={`rounded-[var(--radius)] px-2.5 py-1 text-xs border cursor-pointer transition-colors ${
                rating === r ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)] font-medium' : 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
              }`}
            >
              {r}★ &amp; up
            </button>
          ))}
        </div>
      </div>

      {/* Tags */}
      {Object.keys(facets?.tags || {}).length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Tags</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(facets?.tags || {}).map(([tg]) => (
              <button
                key={tg}
                type="button"
                onClick={() => onUpdateParam('tag', tag === tg ? '' : tg)}
                className={`rounded-[var(--radius)] px-2.5 py-1 text-xs border cursor-pointer transition-colors ${
                  tag === tg ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)]' : 'border-[var(--border)] bg-[var(--white)] text-[var(--text-muted)] hover:border-[var(--dark)]'
                }`}
              >
                {tg}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

export function CollectionPage({ slug, isSearch = false, isActive = true }: { slug: string; isSearch?: boolean; isActive?: boolean }) {
  const { navigate, routePath, currency } = useStore();
  const [activeQuery, setActiveQuery] = useState<string>(() => (routePath.includes('?') ? routePath.split('?')[1] : ''));
  useEffect(() => {
    if (!isActive) return;
    setActiveQuery(routePath.includes('?') ? routePath.split('?')[1] : '');
  }, [isActive, routePath]);

  const cacheKey = `${isSearch ? 'search' : 'col'}:${slug}:${activeQuery}`;
  const cachedInitial = collectionCache.get(cacheKey);
  const isInitialFresh = Boolean(cachedInitial && Date.now() - cachedInitial.fetchedAt < COLLECTION_CACHE_TTL_MS);

  const [loading, setLoading] = useState(!isInitialFresh);
  const [collection, setCollection] = useState<Collection | null>(() => cachedInitial?.collection ?? null);
  const [products, setProducts] = useState<Product[]>(() => cachedInitial?.products ?? []);
  const [totalCount, setTotalCount] = useState(() => cachedInitial?.totalCount ?? 0);
  const [totalPages, setTotalPages] = useState(() => cachedInitial?.totalPages ?? 1);
  const [facets, setFacets] = useState<CollectionFacets>(() => cachedInitial?.facets ?? EMPTY_FACETS);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    const onCatalogUpdated = () => {
      collectionCache.clear();
      setRefreshNonce((n) => n + 1);
    };
    window.addEventListener('obkd:catalog-updated', onCatalogUpdated);
    return () => window.removeEventListener('obkd:catalog-updated', onCatalogUpdated);
  }, []);

  const searchParams = useMemo(() => new URLSearchParams(activeQuery), [activeQuery]);
  const q = searchParams.get('q') || '';
  const size = searchParams.get('size') || '';
  const color = searchParams.get('color') || '';
  const brand = searchParams.get('brand') || '';
  const tag = searchParams.get('tag') || '';
  const inStock = searchParams.get('in_stock') === 'true';
  const priceMax = searchParams.get('price_max') || '';
  const rating = searchParams.get('rating') || '';
  const sort = searchParams.get('sort') || 'featured';
  const page = Number(searchParams.get('page') || 1);

  const sliderMin = 0;
  const sliderMax = useMemo(() => {
    const rawMax = Number(facets?.priceRange?.max ?? 20000);
    const rounded = Math.ceil(Math.max(5000, rawMax) / 500) * 500;
    return Math.max(20000, rounded);
  }, [facets?.priceRange?.max]);

  const [draftPriceMax, setDraftPriceMax] = useState<number | null>(() => (priceMax ? Number(priceMax) : null));
  const priceCommitTimerRef = useRef<number | null>(null);
  const collectionIdentity = `${isSearch ? 'search' : 'col'}:${slug}`;
  const lastCollectionIdRef = useRef<string>(collectionIdentity);
  const hasLoadedOnceRef = useRef<boolean>(isInitialFresh);

  useEffect(() => {
    setDraftPriceMax(priceMax ? Number(priceMax) : null);
  }, [priceMax, collectionIdentity]);

  useEffect(() => {
    return () => {
      if (priceCommitTimerRef.current !== null) {
        window.clearTimeout(priceCommitTimerRef.current);
      }
    };
  }, []);

  const baseRoutePath = React.useMemo(() => {
    if (isSearch) return '/search';
    const currentPath = (routePath.split('?')[0] || '/').replace(/\/+$/, '') || '/';
    if (currentPath === '/shop') return '/shop';
    if (currentPath.startsWith('/collections/')) return `/collections/${encodeURIComponent(slug)}`;
    return `/collection/${encodeURIComponent(slug)}`;
  }, [isSearch, routePath, slug]);

  const updateParam = useCallback(
    (key: string, val: string) => {
      const next = new URLSearchParams(activeQuery);
      if (!val) next.delete(key);
      else next.set(key, val);
      if (key !== 'page') next.delete('page');
      const qs = next.toString();
      const targetUrl = qs ? `${baseRoutePath}?${qs}` : baseRoutePath;
      // Preserve scroll position & replace history so clicking filters or sliding min/max never jumps to the top
      navigate(targetUrl, { replace: key !== 'page', preserveScroll: key !== 'page' });
    },
    [activeQuery, baseRoutePath, navigate]
  );

  const handleDraftPriceChange = useCallback(
    (val: number) => {
      setDraftPriceMax(val);
      if (priceCommitTimerRef.current !== null) {
        window.clearTimeout(priceCommitTimerRef.current);
      }
      priceCommitTimerRef.current = window.setTimeout(() => {
        priceCommitTimerRef.current = null;
        updateParam('price_max', val >= sliderMax ? '' : String(val));
      }, 220);
    },
    [updateParam, sliderMax]
  );

  const handleDraftPriceCommit = useCallback(
    (val: number) => {
      if (priceCommitTimerRef.current !== null) {
        window.clearTimeout(priceCommitTimerRef.current);
        priceCommitTimerRef.current = null;
      }
      const nextVal = val >= sliderMax ? '' : String(val);
      if (nextVal !== priceMax) {
        updateParam('price_max', nextVal);
      }
    },
    [sliderMax, priceMax, updateParam]
  );

  const clearFilters = useCallback(() => {
    if (priceCommitTimerRef.current !== null) {
      window.clearTimeout(priceCommitTimerRef.current);
      priceCommitTimerRef.current = null;
    }
    setDraftPriceMax(null);
    const targetUrl = isSearch && q ? `/search?q=${encodeURIComponent(q)}` : baseRoutePath;
    navigate(targetUrl, { replace: true, preserveScroll: true });
  }, [isSearch, q, baseRoutePath, navigate]);

  const ITEMS_PER_PAGE = 12;

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    const isNewCollection = lastCollectionIdRef.current !== collectionIdentity;
    if (isNewCollection) {
      lastCollectionIdRef.current = collectionIdentity;
      hasLoadedOnceRef.current = false;
    }

    const hit = collectionCache.get(cacheKey);
    if (hit && Date.now() - hit.fetchedAt < COLLECTION_CACHE_TTL_MS) {
      setCollection(hit.collection);
      setProducts(hit.products);
      setTotalCount(hit.totalCount);
      setTotalPages(hit.totalPages);
      setFacets(hit.facets);
      setLoading(false);
      hasLoadedOnceRef.current = true;
      return;
    }

    // Only flash skeletons when first opening a collection; keep existing grid calm during filter tweaks
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }

    if (isSearch) {
      apiFetch<{ products?: Product[] }>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          if (cancelled) return;
          const rawList = Array.isArray(res?.products) ? res.products : [];
          const computedFacets = computeClientFacets(rawList);
          let list = [...rawList];
          if (size) list = list.filter((p) => (p.variants || []).some((v) => v.option1 === size));
          if (color) list = list.filter((p) => (p.variants || []).some((v) => v.option2 === color));
          if (brand) list = list.filter((p) => String(p.vendor || '').trim() === brand);
          if (tag) {
            list = list.filter((p) => {
              const rawTags = Array.isArray(p.tags)
                ? p.tags
                : typeof p.tags === 'string'
                  ? (p.tags as string).split(',').map((t) => t.trim())
                  : [];
              return rawTags.includes(tag);
            });
          }
          if (inStock) list = list.filter((p) => (p.variants || []).some((v) => Number(v.stock_quantity || 0) > 0));
          if (priceMax) list = list.filter((p) => getProductPrice(p) <= Number(priceMax));
          if (rating) list = list.filter((p) => Number(p.avg_rating || 0) >= Number(rating));
          if (sort === 'price_asc') list.sort((a, b) => getProductPrice(a) - getProductPrice(b) || Number(b.id || 0) - Number(a.id || 0));
          if (sort === 'price_desc') list.sort((a, b) => getProductPrice(b) - getProductPrice(a) || Number(b.id || 0) - Number(a.id || 0));
          if (sort === 'az') list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')) || Number(b.id || 0) - Number(a.id || 0));
          const computedPages = Math.max(1, Math.ceil(list.length / ITEMS_PER_PAGE));
          const safePage = Math.min(Math.max(1, page), computedPages);
          const colObj: Collection = {
            id: 0,
            title: q ? `Search Results for "${q}"` : 'Search Catalog',
            slug: 'search',
            description: 'Filter and explore matching atelier garments and footwear.',
            image: '',
            type: 'automatic',
            rules: [],
            sort_order: 0,
          };
          const paged = list.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
          collectionCache.set(cacheKey, {
            collection: colObj,
            products: paged,
            totalCount: list.length,
            totalPages: computedPages,
            facets: computedFacets,
            fetchedAt: Date.now(),
          });
          setCollection(colObj);
          setTotalCount(list.length);
          setTotalPages(computedPages);
          setProducts(paged);
          setFacets(computedFacets);
          hasLoadedOnceRef.current = true;
        })
        .catch(() => {
          if (cancelled) return;
          setProducts([]);
          setTotalCount(0);
          setTotalPages(1);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    const reqParams = new URLSearchParams(activeQuery);
    if (!reqParams.has('limit')) {
      reqParams.set('limit', String(ITEMS_PER_PAGE));
    }
    reqParams.set('_t', String(Date.now()));
    apiFetch<any>(`/api/collections/${slug}?${reqParams.toString()}`, { cache: 'no-store' })
      .then((res) => {
        if (cancelled) return;
        const nextCol = res?.collection ?? null;
        const nextProducts = Array.isArray(res?.products) ? res.products : [];
        const nextTotal = Number(res?.totalCount ?? res?.total ?? nextProducts.length);
        const nextPages = Math.max(1, Number(res?.totalPages ?? 1));
        const nextFacets: CollectionFacets = res?.facets?.priceRange
          ? {
              sizes: res.facets.sizes || {},
              colors: res.facets.colors || {},
              vendors: res.facets.vendors || {},
              tags: res.facets.tags || {},
              priceRange: res.facets.priceRange,
            }
          : computeClientFacets(nextProducts);
        collectionCache.set(cacheKey, {
          collection: nextCol,
          products: nextProducts,
          totalCount: nextTotal,
          totalPages: nextPages,
          facets: nextFacets,
          fetchedAt: Date.now(),
        });
        setCollection(nextCol);
        setProducts(nextProducts);
        setTotalCount(nextTotal);
        setTotalPages(nextPages);
        setFacets((prev) =>
          res?.facets?.priceRange || Object.keys(nextFacets.sizes).length > 0 || !hasLoadedOnceRef.current
            ? nextFacets
            : prev
        );
        hasLoadedOnceRef.current = true;
      })
      .catch(() => {
        if (cancelled) return;
        if (!hasLoadedOnceRef.current) {
          setCollection(null);
          setProducts([]);
          setTotalCount(0);
          setTotalPages(1);
          setFacets(EMPTY_FACETS);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isActive, slug, collectionIdentity, activeQuery, cacheKey, isSearch, q, size, color, brand, tag, inStock, priceMax, rating, sort, page, refreshNonce]);

  const hasActiveFilters = Boolean(size || color || brand || tag || inStock || priceMax || rating);

  const filterPanelProps: FilterPanelProps = {
    currency,
    size,
    color,
    brand,
    tag,
    inStock,
    rating,
    sliderMin,
    sliderMax,
    draftPriceMax,
    hasActiveFilters,
    facets,
    onUpdateParam: updateParam,
    onClearFilters: clearFilters,
    onDraftPriceChange: handleDraftPriceChange,
    onDraftPriceCommit: handleDraftPriceCommit,
  };

  return (
    <div className="w-full bg-[var(--off-white)] min-h-[70vh] border-b border-[var(--border)]">
      <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] store-section space-y-8">
        {/* Collection Banner */}
        {loading && !collection ? (
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] p-6 sm:p-10 space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-full max-w-xl" />
          </div>
        ) : (
          collection && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-8 p-6 sm:p-10 flex flex-col justify-center space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  {collection.type === 'automatic' ? 'Curated Edit' : 'Atelier Collection'}
                </p>
                <h1 className="text-3xl sm:text-4xl font-semibold text-[var(--text)]">{collection.title}</h1>
                <p className="text-sm text-[var(--text-muted)] max-w-2xl leading-relaxed">{collection.description}</p>
              </div>
              {collection.image && (() => {
                const cleanBannerImg = resolveCleanProductImageUrl(collection.image);
                const isFootwearCol =
                  isFootwearKeyword(collection.slug) ||
                  isFootwearKeyword(collection.title) ||
                  isFootwearImageUrl(cleanBannerImg);
                const isBagCol =
                  isBagKeyword(collection.slug) ||
                  isBagKeyword(collection.title) ||
                  isBagKeyword(cleanBannerImg);
                const isContainedCol = isFootwearCol || isBagCol;
                return (
                  <div className="md:col-span-4 flex items-center justify-center p-4 sm:p-5 bg-[var(--beige)]">
                    <div className="relative aspect-[3/4] w-full max-w-[220px] sm:max-w-[240px] shrink-0 overflow-hidden rounded-[var(--radius)] bg-[var(--beige)]">
                      <ProductImage
                        src={collection.image}
                        alt={collection.title}
                        fit={isContainedCol ? 'contain' : 'cover'}
                        isFootwear={isFootwearCol}
                        autoContainWide
                        objectPosition={isContainedCol ? '50% 50%' : '50% 0%'}
                        className="h-full w-full"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          )
        )}

        {/* Toolbar: Count, Mobile Filter Button & Sorting */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileFilterOpen(true)}
              className="lg:hidden inline-flex items-center gap-2 rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3.5 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--white)] cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--dark)]" />
              <span>Filters</span>
            </button>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">{totalCount} pieces</span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="sort-select" className="text-xs text-[var(--text-muted)]">
              Sort by:
            </label>
            <select
              id="sort-select"
              value={sort}
              onChange={(e) => updateParam('sort', e.target.value)}
              className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-1.5 text-xs font-medium text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
            >
              <option value="featured">Featured</option>
              <option value="best_selling">Best Selling</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="newest">Newest</option>
              <option value="az">Alphabetical, A-Z</option>
            </select>
          </div>
        </div>

        {/* Main Content Split: Sidebar + Product Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <aside className="hidden lg:block lg:col-span-3">
            <FilterPanel {...filterPanelProps} />
          </aside>

          <div className="lg:col-span-9 space-y-8">
            {loading ? (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-[12px] md:gap-[20px]">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <ProductCardSkeleton key={i} />
                ))}
              </div>
            ) : (products || []).length === 0 ? (
              <div className="store-card p-12 text-center space-y-3">
                {hasActiveFilters || q ? (
                  <>
                    <p className="text-xl font-semibold text-[var(--text)]">No pieces match those filters</p>
                    <p className="text-sm text-[var(--text-muted)]">Try adjusting your price range, size, or clearing active filters.</p>
                    <Button variant="outline" onClick={clearFilters}>
                      Clear Filters
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-xl font-semibold text-[var(--text)]">Collection Coming Soon</p>
                    <p className="text-sm text-[var(--text-muted)]">New pieces are currently being added to this collection.</p>
                  </>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-[12px] md:gap-[20px]">
                {(products || []).map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-4">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => updateParam('page', String(pNum))}
                    className={`h-9 min-w-[36px] rounded-[var(--radius)] px-3 border text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                      page === pNum ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)]' : 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                    }`}
                  >
                    {pNum}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Filters Drawer */}
        <Drawer open={mobileFilterOpen} onClose={() => setMobileFilterOpen(false)} title="Filter Collection" side="left">
          <div className="p-6">
            <FilterPanel {...filterPanelProps} />
            <div className="mt-6 pt-4 border-t border-[var(--border)]">
              <Button className="w-full" onClick={() => setMobileFilterOpen(false)}>
                Show {totalCount} Pieces
              </Button>
            </div>
          </div>
        </Drawer>
      </div>
    </div>
  );
}
