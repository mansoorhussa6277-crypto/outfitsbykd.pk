import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  ImagePlus,
  Link2,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, getAdminAuthHeaders } from '../../utils/api';
import { compressFileToWebP, canvasToCompressedWebP } from '../../utils/themeDefaults';
import { formatMoney } from '../../utils/format';
import type { AdminCategory, Product } from '../../types/store';
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminConfirmDialog,
  AdminInput,
  AdminModal,
  AdminSectionHeader,
  AdminSelect,
  AdminSwitch,
  AdminTextarea,
} from './AdminUI';

interface AdminProductsManagerProps {
  products: Product[];
  categories: AdminCategory[];
  lowStockThreshold: number;
  globalSearch?: string;
  onRefresh: () => Promise<void>;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}

const STANDARD_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

interface ProductFormState {
  id: number | null;
  title: string;
  slug: string;
  frontImage: string;
  sideImage: string;
  extraImages: string[];
  price: string;
  salePrice: string;
  category: string;
  sizes: string[];
  fabric: string;
  colors: string[];
  description: string;
  inStock: boolean;
  stockQty: string;
  status: 'active' | 'draft';
  showInShowcase: boolean;
  sku: string;
  fitNote: string;
  careInstructions: string;
  imageFit: 'cover' | 'contain';
  isFeatured: boolean;
  isNew: boolean;
}

function emptyProductForm(defaultCategory = 'Women'): ProductFormState {
  return {
    id: null,
    title: '',
    slug: '',
    frontImage: '',
    sideImage: '',
    extraImages: [],
    price: '',
    salePrice: '',
    category: defaultCategory,
    sizes: ['S', 'M', 'L'],
    fabric: '',
    colors: [],
    description: '',
    inStock: true,
    stockQty: '10',
    status: 'active',
    showInShowcase: false,
    sku: '',
    fitNote: '',
    careInstructions: '',
    imageFit: 'contain',
    isFeatured: false,
    isNew: true,
  };
}

function productToFormState(p: Product): ProductFormState {
  const firstVar = p.variants[0];
  const rawPrice = Number(firstVar?.price || 0);
  const rawCompare = firstVar?.compare_at_price ? Number(firstVar.compare_at_price) : null;
  const hasRealSale = Boolean(rawCompare && rawCompare > rawPrice && rawPrice > 0);
  const regularPrice = hasRealSale ? String(rawCompare) : rawPrice > 0 ? String(rawPrice) : '';
  const salePrice = hasRealSale ? String(rawPrice) : '';

  const totalStock = p.variants.reduce((sum, v) => sum + Number(v.stock_quantity || 0), 0);
  const sizeOpt = p.options.find((o) => o.name.toLowerCase() === 'size');
  const extractedSizes =
    sizeOpt && sizeOpt.values.length > 0
      ? sizeOpt.values
      : Array.from(new Set(p.variants.map((v) => String(v.option1 || '').trim()).filter(Boolean)));

  const frontImg = p.images[0]?.url || '';
  const rawSideImg = p.side_image || p.back_image || p.images[1]?.url || '';
  const sideImg = rawSideImg && rawSideImg !== frontImg ? rawSideImg : '';
  const gallerySet = p.images.map((im) => im.url).filter((u) => u && u !== frontImg && u !== sideImg);

  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    frontImage: frontImg,
    sideImage: sideImg,
    extraImages: gallerySet,
    price: regularPrice,
    salePrice,
    category: p.product_type || 'Women',
    sizes: extractedSizes.length > 0 ? extractedSizes : ['S', 'M', 'L'],
    fabric: p.fabric || '',
    colors: Array.isArray(p.colors) ? p.colors : [],
    description: p.description || '',
    inStock: totalStock > 0,
    stockQty: String(Math.max(0, firstVar?.stock_quantity ?? totalStock)),
    status: p.status === 'draft' ? 'draft' : 'active',
    showInShowcase: Boolean(p.show_in_showcase),
    sku: firstVar?.sku || '',
    fitNote: p.fit_note || '',
    careInstructions: p.care_instructions || '',
    imageFit: p.image_fit === 'cover' ? 'cover' : 'contain',
    isFeatured: Boolean(p.is_featured),
    isNew: Boolean(p.is_new),
  };
}

/**
 * Checks whether an image file / dataUrl has transparent background pixels using an offscreen Canvas.
 * Returns true if transparency exists, false if the image is a solid opaque rectangle.
 */
async function checkImageHasTransparency(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.min(96, Math.max(16, img.naturalWidth || 64));
        const h = Math.min(96, Math.max(16, img.naturalHeight || 64));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(true);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        let transparentPixels = 0;
        const total = w * h;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 245) transparentPixels++;
        }
        resolve(transparentPixels / Math.max(1, total) > 0.03);
      } catch {
        resolve(true);
      }
    };
    img.onerror = () => resolve(true);
    img.src = src;
  });
}

async function compressPreservingAlpha(file: File): Promise<{ dataUrl: string; hasTransparency: boolean }> {
  const raw = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Could not read file.'));
    r.readAsDataURL(file);
  });

  if (file.type === 'image/gif') {
    return { dataUrl: raw, hasTransparency: false };
  }

  const hasAlpha = await checkImageHasTransparency(raw);
  if (hasAlpha) {
    // Draw cleanly without filling dark backdrop so PNG alpha converts into WebP alpha
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = raw;
    });
    const maxW = 1200;
    const maxH = 1600;
    let { width, height } = img;
    if (width > maxW || height > maxH) {
      const ratio = Math.min(maxW / width, maxH / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const out = await canvasToCompressedWebP(canvas, 100 * 1024);
      return { dataUrl: out.dataUrl, hasTransparency: true };
    }
  }

  const compressed = await compressFileToWebP(file, { maxWidth: 1200, maxHeight: 1600, maxBytes: 100 * 1024 });
  return { dataUrl: compressed.dataUrl, hasTransparency: hasAlpha };
}

export function AdminProductsManager({
  products,
  categories,
  lowStockThreshold,
  globalSearch = '',
  onRefresh,
  showToast,
}: AdminProductsManagerProps) {
  const [viewMode, setViewMode] = useState<'active' | 'trash'>('active');
  const [trashProducts, setTrashProducts] = useState<Product[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft'>('all');

  // Form Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(() => emptyProductForm());
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<'front' | 'side' | 'extra' | null>(null);
  const [frontOpaqueWarning, setFrontOpaqueWarning] = useState(false);
  const [sideOpaqueWarning, setSideOpaqueWarning] = useState(false);
  const [previewFront, setPreviewFront] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [colorInput, setColorInput] = useState('');
  const [showCustomSizeInput, setShowCustomSizeInput] = useState(false);
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  // Delete / Undo state
  const [deleteTarget, setDeleteTarget] = useState<{ product: Product; permanent: boolean } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [undoBanner, setUndoBanner] = useState<{ id: number; title: string } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const frontFileRef = useRef<HTMLInputElement>(null);
  const sideFileRef = useRef<HTMLInputElement>(null);
  const extraFileRef = useRef<HTMLInputElement>(null);

  const combinedSearch = (search || globalSearch).trim().toLowerCase();

  const loadTrash = useCallback(async () => {
    setLoadingTrash(true);
    try {
      const res = await apiFetch<{ products: Product[] }>('/api/admin/products/trash', { authScope: 'admin' });
      setTrashProducts(res.products || []);
    } catch {
      // ignore
    } finally {
      setLoadingTrash(false);
    }
  }, []);

  useEffect(() => {
    if (viewMode === 'trash') {
      loadTrash();
    }
  }, [viewMode, loadTrash]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const categoryOptions = useMemo(() => {
    const names = categories.map((c) => c.name);
    for (const def of ['Women', 'Men', 'New In']) {
      if (!names.some((n) => n.toLowerCase() === def.toLowerCase())) names.push(def);
    }
    return names;
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const base = viewMode === 'trash' ? trashProducts : products;
    return base.filter((p) => {
      const totalStock = p.variants.reduce((s, v) => s + Number(v.stock_quantity || 0), 0);
      if (combinedSearch) {
        const hay = `${p.title} ${p.product_type} ${p.fabric || ''} ${p.variants[0]?.sku || ''}`.toLowerCase();
        if (!hay.includes(combinedSearch)) return false;
      }
      if (catFilter !== 'all' && p.product_type.toLowerCase() !== catFilter.toLowerCase()) return false;
      if (stockFilter === 'in_stock' && totalStock <= 0) return false;
      if (stockFilter === 'out_of_stock' && totalStock > 0) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [viewMode, trashProducts, products, combinedSearch, catFilter, stockFilter, statusFilter]);

  const isDirty = useMemo(() => {
    if (!modalOpen) return false;
    return JSON.stringify(form) !== initialFormSnapshot;
  }, [form, initialFormSnapshot, modalOpen]);

  const openAddModal = () => {
    const fresh = emptyProductForm(categoryOptions[0] || 'Women');
    setForm(fresh);
    setInitialFormSnapshot(JSON.stringify(fresh));
    setFrontOpaqueWarning(false);
    setSideOpaqueWarning(false);
    setPreviewFront(false);
    setShowAdvanced(false);
    setColorInput('');
    setModalOpen(true);
  };

  const openEditModal = async (p: Product) => {
    const mapped = productToFormState(p);
    setForm(mapped);
    setInitialFormSnapshot(JSON.stringify(mapped));
    setPreviewFront(false);
    setShowAdvanced(false);
    setColorInput('');
    setFrontOpaqueWarning(false);
    setSideOpaqueWarning(false);
    setModalOpen(true);

    if (mapped.frontImage) {
      checkImageHasTransparency(mapped.frontImage).then((hasAlpha) => setFrontOpaqueWarning(!hasAlpha));
    }
    if (mapped.sideImage) {
      checkImageHasTransparency(mapped.sideImage).then((hasAlpha) => setSideOpaqueWarning(!hasAlpha));
    }
  };

  const requestCloseModal = () => {
    if (saving) return;
    if (isDirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    setModalOpen(false);
  };

  const uploadSingleImage = async (file: File, slot: 'front' | 'side' | 'extra') => {
    setUploadingSlot(slot);
    try {
      const { dataUrl, hasTransparency } = await compressPreservingAlpha(file);
      const res = await apiFetch<{ url: string; hasTransparency?: boolean }>('/api/admin/upload', {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify({ dataUrl, category: 'product' }),
      });
      const finalAlpha = res.hasTransparency ?? hasTransparency;
      if (slot === 'front') {
        setForm((prev) => ({ ...prev, frontImage: res.url }));
        setFrontOpaqueWarning(!finalAlpha);
      } else if (slot === 'side') {
        setForm((prev) => ({ ...prev, sideImage: res.url }));
        setSideOpaqueWarning(!finalAlpha);
      } else {
        setForm((prev) => ({ ...prev, extraImages: [...prev.extraImages, res.url] }));
      }
      showToast('Image converted to WebP & uploaded', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to upload image', 'error');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleToggleShowcaseInline = async (p: Product, nextVal: boolean) => {
    try {
      await apiFetch(`/api/admin/products/${p.id}`, {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ show_in_showcase: nextVal }),
      });
      showToast(nextVal ? `${p.title} added to Collection Showcase` : `${p.title} removed from Collection Showcase`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to update Showcase flag', 'error');
    }
  };

  const [copiedProductId, setCopiedProductId] = useState<number | null>(null);
  const [copiedImageSlot, setCopiedImageSlot] = useState<'side' | 'front' | null>(null);

  const copyTextWithFallback = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to textarea fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyImageUrl = async (url: string, slot: 'side' | 'front') => {
    const clean = url.trim();
    if (!clean) return;
    const copied = await copyTextWithFallback(clean);
    if (copied) {
      setCopiedImageSlot(slot);
      window.setTimeout(() => setCopiedImageSlot((curr) => (curr === slot ? null : curr)), 2000);
      showToast(`${slot === 'side' ? 'Side' : 'Front'} image link copied`, 'success');
    } else {
      showToast('Unable to copy image link', 'error');
    }
  };

  const handleCopyLink = async (p: Product) => {
    const shareUrl = `${window.location.origin}/product/${encodeURIComponent(p.slug)}`;
    const copied = await copyTextWithFallback(shareUrl);
    if (copied) {
      setCopiedProductId(p.id);
      window.setTimeout(() => setCopiedProductId((curr) => (curr === p.id ? null : curr)), 2000);
      showToast(`Link copied for "${p.title}"`, 'success');
    } else {
      showToast('Unable to copy link', 'error');
    }
  };

  const handleDuplicate = async (p: Product) => {
    try {
      await apiFetch(`/api/admin/products/${p.id}/duplicate`, {
        method: 'POST',
        authScope: 'admin',
      });
      showToast(`Duplicated "${p.title}"`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to duplicate product', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { product, permanent } = deleteTarget;
      await apiFetch(`/api/admin/products/${product.id}${permanent ? '?permanent=1' : ''}`, {
        method: 'DELETE',
        authScope: 'admin',
      });
      setDeleteTarget(null);

      if (!permanent) {
        if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
        setUndoBanner({ id: product.id, title: product.title });
        undoTimerRef.current = window.setTimeout(() => setUndoBanner(null), 9000);
        showToast(`Moved "${product.title}" to Trash`, 'neutral');
      } else {
        showToast(`Permanently deleted "${product.title}"`, 'success');
      }
      await onRefresh();
      if (viewMode === 'trash') await loadTrash();
    } catch (err: any) {
      showToast(err?.message || 'Unable to delete product', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleRestore = async (id: number, title?: string) => {
    try {
      await apiFetch(`/api/admin/products/${id}/restore`, {
        method: 'POST',
        authScope: 'admin',
      });
      if (undoBanner?.id === id) setUndoBanner(null);
      showToast(`Restored "${title || 'Product'}"`, 'success');
      await onRefresh();
      if (viewMode === 'trash') await loadTrash();
    } catch (err: any) {
      showToast(err?.message || 'Unable to restore product', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/admin/products/export/csv', {
        credentials: 'include',
        headers: getAdminAuthHeaders(),
      });
      if (!res.ok) throw new Error('Unable to export CSV');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `outfitsbykd-products-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Products exported as CSV', 'success');
    } catch (err: any) {
      showToast(err?.message || 'CSV export failed', 'error');
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      showToast('Product name is required', 'error');
      return;
    }
    if (!form.frontImage.trim()) {
      showToast('FRONT image is required', 'error');
      return;
    }

    const basePrice = Math.round(Number(form.price));
    if (!Number.isFinite(basePrice) || basePrice <= 0) {
      showToast('Enter a valid positive Price in PKR', 'error');
      return;
    }

    const rawSale = form.salePrice.trim() ? Math.round(Number(form.salePrice)) : null;
    if (rawSale !== null && (!Number.isFinite(rawSale) || rawSale <= 0 || rawSale >= basePrice)) {
      showToast('Sale Price must be less than regular Price (or leave blank)', 'error');
      return;
    }

    const sellingPrice = rawSale !== null ? rawSale : basePrice;
    const compareAtPrice = rawSale !== null ? basePrice : null;
    const qty = form.inStock ? Math.max(1, Math.round(Number(form.stockQty) || 10)) : 0;
    const sizesList = form.sizes.length > 0 ? form.sizes : ['M'];

    const slug =
      form.slug.trim() ||
      form.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') ||
      `piece-${Date.now()}`;

    const frontUrl = form.frontImage.trim();
    const rawSide = form.sideImage.trim();
    const effectiveSide = rawSide || frontUrl;
    const hasDistinctSide = Boolean(rawSide && rawSide !== frontUrl);

    const allImages = [
      { url: frontUrl, alt_text: `${form.title.trim()} Front`, focal_x: 50, focal_y: 15 },
      ...(hasDistinctSide
        ? [{ url: rawSide, alt_text: `${form.title.trim()} Side`, focal_x: 50, focal_y: 15 }]
        : []),
      ...form.extraImages
        .filter((u) => u && u !== frontUrl && u !== rawSide)
        .map((u, idx) => ({
          url: u,
          alt_text: `${form.title.trim()} Photo ${idx + (hasDistinctSide ? 3 : 2)}`,
          focal_x: 50,
          focal_y: 15,
        })),
    ];

    const baseSku =
      form.sku.trim() ||
      slug
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 6) ||
      'KD';

    const variants = sizesList.map((size) => ({
      sku: `${baseSku}-${size}`,
      price: sellingPrice,
      compare_at_price: compareAtPrice,
      stock_quantity: qty,
      weight: 0.5,
      option1: size,
      track_inventory: 1,
      allow_backorder: 0,
    }));

    const payload = {
      title: form.title.trim(),
      slug,
      description: form.description.trim(),
      vendor: 'Outfits By KD',
      product_type: form.category || 'Women',
      status: form.status,
      fabric: form.fabric.trim(),
      colors: form.colors,
      side_image: effectiveSide,
      back_image: effectiveSide,
      show_in_showcase: form.showInShowcase,
      fit_note: form.fitNote.trim(),
      care_instructions: form.careInstructions.trim(),
      image_fit: form.imageFit,
      is_featured: form.isFeatured,
      is_new: form.isNew,
      tags: form.category === 'New In' ? ['New In'] : [],
      images: allImages,
      options: [{ name: 'Size', values: sizesList }],
      variants,
    };

    setSaving(true);
    try {
      if (form.id) {
        await apiFetch(`/api/admin/products/${form.id}`, {
          method: 'PUT',
          authScope: 'admin',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          authScope: 'admin',
          body: JSON.stringify(payload),
        });
      }
      setInitialFormSnapshot(JSON.stringify(form));
      setModalOpen(false);
      showToast('Saved successfully', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to save product', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Live Preview derived values (exact prices only, never fake!)
  const previewRegularPrice = Number(form.price) > 0 ? Math.round(Number(form.price)) : 0;
  const previewSalePrice =
    form.salePrice.trim() && Number(form.salePrice) > 0 && Number(form.salePrice) < previewRegularPrice
      ? Math.round(Number(form.salePrice))
      : null;
  const previewDiscountPct =
    previewSalePrice && previewRegularPrice > 0
      ? Math.round(((previewRegularPrice - previewSalePrice) / previewRegularPrice) * 100)
      : 0;

  return (
    <div className="space-y-6 admin-fade-in">
      <AdminSectionHeader
        eyebrow="Catalog"
        title="Products"
        subtitle="Manage your store dresses, front & side photography, inventory, and Collection Showcase visibility."
        actions={
          <>
            <AdminButton variant="outline" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </AdminButton>
            <AdminButton size="sm" onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Product</span>
            </AdminButton>
          </>
        }
      />

      {/* Undo Toast Banner for immediate soft-delete restoration */}
      {undoBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E8E8] bg-white px-4 py-3 text-[#1F2937] shadow-md animate-[adminFadeIn_150ms_ease-out]">
          <p className="text-xs sm:text-sm">
            Moved <strong>{undoBanner.title}</strong> to Trash (kept for 30 days).
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleRestore(undoBanner.id, undoBanner.title)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F2937] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#374151] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={() => setUndoBanner(null)}
              className="p-1 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filter & View Bar */}
      <AdminCard className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 w-fit">
            <button
              type="button"
              onClick={() => setViewMode('active')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                viewMode === 'active' ? 'bg-white text-[#1F2937] shadow-xs' : 'text-[#6B7280] hover:text-[#1F2937]'
              }`}
            >
              All Products ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('trash')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                viewMode === 'trash' ? 'bg-white text-[#1F2937] shadow-xs' : 'text-[#6B7280] hover:text-[#1F2937]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Trash</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
            <div className="relative flex-1 lg:max-w-xs">
              <Search className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products, fabric, SKU..."
                className="w-full min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white pl-9 pr-3 text-xs sm:text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
              />
            </div>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              aria-label="Filter by category"
              className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs sm:text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
            >
              <option value="all">All Categories</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as any)}
              aria-label="Filter by stock"
              className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs sm:text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
            >
              <option value="all">All Stock</option>
              <option value="in_stock">In Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </select>

            {viewMode === 'active' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                aria-label="Filter by status"
                className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs sm:text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="active">Published</option>
                <option value="draft">Draft</option>
              </select>
            )}
          </div>
        </div>
      </AdminCard>

      {/* Trash Info Notice */}
      {viewMode === 'trash' && (
        <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] px-4 py-3 text-xs text-[#4B5563] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-[#6B7280]" />
          <span>Deleted products remain in Trash for 30 days so you can restore them anytime before permanent removal.</span>
        </div>
      )}

      {/* Product List */}
      {viewMode === 'trash' && loadingTrash ? (
        <AdminCard className="p-10 text-center text-sm text-[#6B7280]">Loading Trash...</AdminCard>
      ) : filteredProducts.length === 0 ? (
        <AdminCard className="p-12 text-center space-y-3">
          <p className="text-sm font-medium text-[#1F2937]">
            {viewMode === 'trash' ? 'Trash is empty' : 'No products match your filters'}
          </p>
          <p className="text-xs text-[#6B7280]">
            {viewMode === 'trash'
              ? 'Soft-deleted products appear here for 30 days.'
              : 'Add a dress or clear your active search filters to see your catalog.'}
          </p>
          {viewMode === 'active' && (
            <div className="pt-1">
              <AdminButton size="sm" onClick={openAddModal}>
                <Plus className="h-3.5 w-3.5" />
                <span>Add Product</span>
              </AdminButton>
            </div>
          )}
        </AdminCard>
      ) : (
        <>
          {/* Desktop Table View (matching clean Collection card aesthetic) */}
          <AdminCard className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                    <th className="py-3.5 px-5">Product</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Price</th>
                    <th className="py-3.5 px-4">Stock</th>
                    <th className="py-3.5 px-4">Status</th>
                    {viewMode === 'active' && <th className="py-3.5 px-4">Show in Showcase</th>}
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E8] text-sm">
                  {filteredProducts.map((p) => {
                    const v = p.variants[0];
                    const price = Number(v?.price || 0);
                    const compareAt = v?.compare_at_price && v.compare_at_price > price ? Number(v.compare_at_price) : null;
                    const totalStock = p.variants.reduce((sum, vr) => sum + Number(vr.stock_quantity || 0), 0);
                    const isLowStock = totalStock > 0 && totalStock <= lowStockThreshold;
                    const thumb = p.images[0]?.url;

                    return (
                      <tr key={p.id} className="hover:bg-[#F7F7F8]/80 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3.5">
                            <div className="h-14 w-11 shrink-0 overflow-hidden rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] flex items-center justify-center">
                              {thumb && !thumb.startsWith('svg:') ? (
                                <img src={thumb} alt={p.title} className="h-full w-full object-contain" />
                              ) : (
                                <ImagePlus className="h-4 w-4 text-[#9CA3AF]" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-[#1F2937] truncate max-w-[240px]">{p.title}</p>
                              <p className="text-xs text-[#6B7280] truncate max-w-[240px]">
                                {p.fabric || p.variants[0]?.sku || p.slug}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#4B5563]">{p.product_type}</td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <div className="flex flex-col">
                            <span className="font-medium text-[#1F2937]">{formatMoney(price, 'PKR')}</span>
                            {compareAt && (
                              <span className="text-[11px] text-[#6B7280] line-through">{formatMoney(compareAt, 'PKR')}</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {totalStock <= 0 ? (
                            <AdminBadge tone="danger">Out of Stock</AdminBadge>
                          ) : isLowStock ? (
                            <AdminBadge tone="neutral">Low Stock · {totalStock}</AdminBadge>
                          ) : (
                            <AdminBadge tone="success">In Stock · {totalStock}</AdminBadge>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {viewMode === 'trash' ? (
                            <AdminBadge tone="danger">In Trash</AdminBadge>
                          ) : p.status === 'active' ? (
                            <AdminBadge tone="success">Published</AdminBadge>
                          ) : (
                            <AdminBadge tone="neutral">Draft</AdminBadge>
                          )}
                        </td>
                        {viewMode === 'active' && (
                          <td className="py-3.5 px-4">
                            <AdminSwitch
                              checked={Boolean(p.show_in_showcase)}
                              label={`Toggle ${p.title} in Collection Showcase`}
                              onChange={(next) => handleToggleShowcaseInline(p, next)}
                            />
                          </td>
                        )}
                        <td className="py-3.5 px-5 text-right">
                          {viewMode === 'trash' ? (
                            <div className="inline-flex items-center gap-2">
                              <AdminButton size="sm" variant="outline" onClick={() => handleRestore(p.id, p.title)}>
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Restore</span>
                              </AdminButton>
                              <AdminButton
                                size="sm"
                                variant="danger"
                                onClick={() => setDeleteTarget({ product: p, permanent: true })}
                              >
                                Delete Forever
                              </AdminButton>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <AdminButton
                                size="sm"
                                variant="outline"
                                title={`Copy link to ${p.title}`}
                                aria-label={`Copy link to ${p.title}`}
                                onClick={() => handleCopyLink(p)}
                              >
                                {copiedProductId === p.id ? (
                                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                                ) : (
                                  <Link2 className="h-3.5 w-3.5" />
                                )}
                                <span>{copiedProductId === p.id ? 'Copied' : 'Copy link'}</span>
                              </AdminButton>
                              <AdminButton size="sm" variant="outline" onClick={() => openEditModal(p)}>
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </AdminButton>
                              <AdminButton
                                size="sm"
                                variant="ghost"
                                title="Duplicate product"
                                aria-label={`Duplicate ${p.title}`}
                                onClick={() => handleDuplicate(p)}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </AdminButton>
                              <AdminButton
                                size="sm"
                                variant="ghost"
                                title="Delete product"
                                aria-label={`Delete ${p.title}`}
                                className="!text-[#DC2626] hover:!bg-[#FEF2F2]"
                                onClick={() => setDeleteTarget({ product: p, permanent: false })}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </AdminButton>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AdminCard>

          {/* Mobile Card Layout */}
          <div className="grid grid-cols-1 gap-3.5 md:hidden">
            {filteredProducts.map((p) => {
              const v = p.variants[0];
              const price = Number(v?.price || 0);
              const compareAt = v?.compare_at_price && v.compare_at_price > price ? Number(v.compare_at_price) : null;
              const totalStock = p.variants.reduce((sum, vr) => sum + Number(vr.stock_quantity || 0), 0);
              const thumb = p.images[0]?.url;

              return (
                <AdminCard key={p.id} hoverable className="p-4 space-y-3.5">
                  <div className="flex items-start gap-3.5">
                    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] flex items-center justify-center">
                      {thumb && !thumb.startsWith('svg:') ? (
                        <img src={thumb} alt={p.title} className="h-full w-full object-contain" />
                      ) : (
                        <ImagePlus className="h-5 w-5 text-[#9CA3AF]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-sm text-[#1F2937] leading-snug">{p.title}</h3>
                        {p.status === 'active' ? (
                          <AdminBadge tone="success">Published</AdminBadge>
                        ) : (
                          <AdminBadge tone="neutral">Draft</AdminBadge>
                        )}
                      </div>
                      <p className="text-xs text-[#6B7280]">{p.product_type}{p.fabric ? ` · ${p.fabric}` : ''}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-sm font-semibold text-[#1F2937] tabular-nums">{formatMoney(price, 'PKR')}</span>
                        {compareAt && (
                          <span className="text-xs text-[#6B7280] line-through tabular-nums">{formatMoney(compareAt, 'PKR')}</span>
                        )}
                        {totalStock <= 0 ? (
                          <AdminBadge tone="danger">Out of Stock</AdminBadge>
                        ) : (
                          <AdminBadge tone="success">In Stock · {totalStock}</AdminBadge>
                        )}
                      </div>
                    </div>
                  </div>

                  {viewMode === 'active' ? (
                    <div className="flex flex-col gap-3 pt-2 border-t border-[#E8E8E8]">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[#374151]">Show in Showcase</span>
                        <AdminSwitch
                          checked={Boolean(p.show_in_showcase)}
                          onChange={(next) => handleToggleShowcaseInline(p, next)}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <AdminButton size="sm" variant="outline" onClick={() => handleCopyLink(p)}>
                          {copiedProductId === p.id ? (
                            <Check className="h-3.5 w-3.5 text-[#15803D]" />
                          ) : (
                            <Link2 className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedProductId === p.id ? 'Copied' : 'Copy link'}</span>
                        </AdminButton>
                        <AdminButton size="sm" variant="outline" onClick={() => openEditModal(p)}>
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </AdminButton>
                        <AdminButton size="sm" variant="outline" onClick={() => handleDuplicate(p)}>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Duplicate</span>
                        </AdminButton>
                        <AdminButton
                          size="sm"
                          variant="danger"
                          onClick={() => setDeleteTarget({ product: p, permanent: false })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </AdminButton>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8E8E8]">
                      <AdminButton size="sm" variant="outline" onClick={() => handleRestore(p.id, p.title)}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore</span>
                      </AdminButton>
                      <AdminButton size="sm" variant="danger" onClick={() => setDeleteTarget({ product: p, permanent: true })}>
                        Delete Forever
                      </AdminButton>
                    </div>
                  )}
                </AdminCard>
              );
            })}
          </div>
        </>
      )}

      {/* Add / Edit Product Modal with Live Hanging Dress Preview */}
      <AdminModal
        open={modalOpen}
        onClose={requestCloseModal}
        title={form.id ? `Edit Product — ${form.title}` : 'Add New Product'}
        subtitle="Upload Side & Front dress photos (auto-converted to WebP) and preview the hanging boutique display live."
        maxWidth="max-w-6xl"
      >
        <form onSubmit={handleSaveForm} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Form Controls */}
          <div className="lg:col-span-7 space-y-5">
            {/* Hidden file inputs */}
            <input
              ref={frontFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) uploadSingleImage(file, 'front');
              }}
            />
            <input
              ref={sideFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) uploadSingleImage(file, 'side');
              }}
            />
            <input
              ref={extraFileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = '';
                for (const file of files) {
                  await uploadSingleImage(file, 'extra');
                }
              }}
            />

            {/* SIDE & FRONT Required Image Uploads */}
            <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#1F2937]">
                    Garment Photos (Front Required, Side Optional)
                  </h4>
                  <p className="text-[11px] text-[#6B7280] mt-0.5">
                    Side image shows normally on the hanging rail. If left empty, the Front image is used automatically.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* SIDE SLOT */}
                <div className="rounded-xl border border-[#E8E8E8] bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1F2937]">
                      SIDE Image <span className="text-[#6B7280] font-normal">(Optional)</span>
                    </span>
                    {form.sideImage && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, sideImage: '' });
                          setSideOpaqueWarning(false);
                        }}
                        className="text-[11px] text-[#DC2626] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#6B7280] -mt-1">Optional — uses Front image if left empty</p>
                  <div
                    onClick={() => sideFileRef.current?.click()}
                    className="aspect-[3/4] w-full rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F7F8] flex flex-col items-center justify-center overflow-hidden cursor-pointer hover:border-[#1F2937] transition-colors relative"
                  >
                    {form.sideImage ? (
                      <img src={form.sideImage} alt="Side dress preview" className="h-full w-full object-contain p-2" />
                    ) : (
                      <div className="text-center p-4 space-y-1.5">
                        <Upload className="h-5 w-5 text-[#6B7280] mx-auto" />
                        <p className="text-xs font-medium text-[#1F2937]">
                          {uploadingSlot === 'side' ? 'Compressing WebP...' : 'Upload Side Photo'}
                        </p>
                        <p className="text-[11px] text-[#6B7280]">Optional · PNG / WebP / JPG</p>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      value={form.sideImage}
                      onChange={(e) => setForm({ ...form, sideImage: e.target.value })}
                      placeholder="Side image link (https://...)"
                      aria-label="Side image link"
                      className="flex-1 min-w-0 rounded-md border border-[#E8E8E8] bg-[#F9FAFB] px-2 py-1.5 text-[11px] text-[#374151] font-mono placeholder:font-sans placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:bg-white focus:outline-none"
                    />
                    {form.sideImage && (
                      <button
                        type="button"
                        title="Copy side image link"
                        aria-label="Copy side image link"
                        onClick={() => handleCopyImageUrl(form.sideImage, 'side')}
                        className="shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E8E8E8] bg-white text-[#4B5563] hover:border-[#1F2937] hover:text-[#1F2937] cursor-pointer"
                      >
                        {copiedImageSlot === 'side' ? (
                          <Check className="h-3.5 w-3.5 text-[#15803D]" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                  {sideOpaqueWarning && (
                    <div className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-2.5 py-2 text-[11px] text-[#4B5563] flex items-start gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>This image has a background; it will look better as a transparent PNG.</span>
                    </div>
                  )}
                </div>

                {/* FRONT SLOT */}
                <div className="rounded-xl border border-[#E8E8E8] bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1F2937]">
                      FRONT Image <span className="text-[#DC2626]">*</span>
                    </span>
                    {form.frontImage && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, frontImage: '' });
                          setFrontOpaqueWarning(false);
                        }}
                        className="text-[11px] text-[#DC2626] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#6B7280] -mt-1">Shown on tap / arrow</p>
                  <div
                    onClick={() => frontFileRef.current?.click()}
                    className="aspect-[3/4] w-full rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F7F8] flex flex-col items-center justify-center overflow-hidden cursor-pointer hover:border-[#1F2937] transition-colors relative"
                  >
                    {form.frontImage ? (
                      <img src={form.frontImage} alt="Front dress preview" className="h-full w-full object-contain p-2" />
                    ) : (
                      <div className="text-center p-4 space-y-1.5">
                        <Upload className="h-5 w-5 text-[#6B7280] mx-auto" />
                        <p className="text-xs font-medium text-[#1F2937]">
                          {uploadingSlot === 'front' ? 'Compressing WebP...' : 'Upload Front Photo'}
                        </p>
                        <p className="text-[11px] text-[#6B7280]">PNG / WebP / JPG</p>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      value={form.frontImage}
                      onChange={(e) => setForm({ ...form, frontImage: e.target.value })}
                      placeholder="Front image link (https://...)"
                      aria-label="Front image link"
                      className="flex-1 min-w-0 rounded-md border border-[#E8E8E8] bg-[#F9FAFB] px-2 py-1.5 text-[11px] text-[#374151] font-mono placeholder:font-sans placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:bg-white focus:outline-none"
                    />
                    {form.frontImage && (
                      <button
                        type="button"
                        title="Copy front image link"
                        aria-label="Copy front image link"
                        onClick={() => handleCopyImageUrl(form.frontImage, 'front')}
                        className="shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E8E8E8] bg-white text-[#4B5563] hover:border-[#1F2937] hover:text-[#1F2937] cursor-pointer"
                      >
                        {copiedImageSlot === 'front' ? (
                          <Check className="h-3.5 w-3.5 text-[#15803D]" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                  {frontOpaqueWarning && (
                    <div className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-2.5 py-2 text-[11px] text-[#4B5563] flex items-start gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>This image has a background; it will look better as a transparent PNG.</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Extra Photos */}
              <div className="pt-2 border-t border-[#E8E8E8] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#4B5563]">Optional Extra Gallery Photos ({form.extraImages.length})</span>
                  <AdminButton
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={uploadingSlot === 'extra'}
                    onClick={() => extraFileRef.current?.click()}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{uploadingSlot === 'extra' ? 'Uploading...' : 'Add Extra Photo'}</span>
                  </AdminButton>
                </div>
                {form.extraImages.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {form.extraImages.map((url, idx) => (
                      <div key={`${url}-${idx}`} className="relative h-16 w-14 rounded-lg border border-[#E8E8E8] bg-white overflow-hidden">
                        <img src={url} alt={`Extra ${idx + 1}`} className="h-full w-full object-contain" />
                        <button
                          type="button"
                          aria-label="Remove extra photo"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              extraImages: prev.extraImages.filter((_, i) => i !== idx),
                            }))
                          }
                          className="absolute top-0.5 right-0.5 rounded-full bg-white/90 p-0.5 text-[#DC2626] shadow-xs cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Core Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <AdminInput
                  label="Product Name *"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Zardozi Champagne Raw Silk Kurta"
                />
              </div>

              <AdminInput
                label="Price (PKR) *"
                type="number"
                min={1}
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="e.g. 14500"
              />

              <AdminInput
                label="Sale Price (PKR, Optional)"
                type="number"
                min={1}
                value={form.salePrice}
                onChange={(e) => setForm({ ...form, salePrice: e.target.value })}
                placeholder="Leave blank if not on sale"
                hint="Only enter if discounted — no automatic markup is applied."
              />

              <AdminSelect
                label="Category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </AdminSelect>

              <AdminInput
                label="Fabric"
                value={form.fabric}
                onChange={(e) => setForm({ ...form, fabric: e.target.value })}
                placeholder="e.g. Pure Raw Silk / 100% Linen"
              />
            </div>

            {/* Sizes Checkboxes + Custom Size Adder */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#374151]">Available Sizes</span>
              <div className="flex flex-wrap items-center gap-2">
                {STANDARD_SIZES.map((sz) => {
                  const active = form.sizes.includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          sizes: active ? prev.sizes.filter((s) => s !== sz) : [...prev.sizes, sz],
                        }))
                      }
                      className={`min-h-[40px] min-w-[48px] px-3.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                        active
                          ? 'bg-[#1F2937] text-white border-[#1F2937]'
                          : 'bg-white text-[#4B5563] border-[#E8E8E8] hover:border-[#1F2937]'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{sz}</span>
                    </button>
                  );
                })}
                {form.sizes
                  .filter((sz) => !STANDARD_SIZES.includes(sz))
                  .map((sz) => (
                    <span
                      key={sz}
                      className="min-h-[40px] pl-3 pr-1.5 rounded-lg border border-[#1F2937] bg-[#1F2937] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Check className="h-3 w-3" />
                      <span>{sz}</span>
                      <button
                        type="button"
                        aria-label={`Remove size ${sz}`}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            sizes: prev.sizes.filter((s) => s !== sz),
                          }))
                        }
                        className="flex h-5 w-5 items-center justify-center rounded hover:bg-white/20 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomSizeInput((prev) => !prev);
                    setCustomSizeInput('');
                  }}
                  className="min-h-[40px] px-3.5 rounded-lg border border-dashed border-[#9CA3AF] bg-[#F9FAFB] text-xs font-semibold text-[#374151] hover:border-[#1F2937] hover:bg-white hover:text-[#1F2937] transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Size</span>
                </button>
              </div>
              {showCustomSizeInput && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    autoFocus
                    value={customSizeInput}
                    onChange={(e) => setCustomSizeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const tokens = customSizeInput
                          .split(',')
                          .map((t) => t.trim())
                          .filter(Boolean);
                        if (tokens.length > 0) {
                          setForm((prev) => {
                            const merged = [...prev.sizes];
                            for (const tk of tokens) {
                              if (!merged.some((existing) => existing.toLowerCase() === tk.toLowerCase())) {
                                merged.push(tk);
                              }
                            }
                            return { ...prev, sizes: merged };
                          });
                          setCustomSizeInput('');
                          setShowCustomSizeInput(false);
                        }
                      } else if (e.key === 'Escape') {
                        setShowCustomSizeInput(false);
                        setCustomSizeInput('');
                      }
                    }}
                    placeholder="e.g. XS, 36, 40, Free Size (use comma for multiple)"
                    className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                  />
                  <AdminButton
                    type="button"
                    size="sm"
                    onClick={() => {
                      const tokens = customSizeInput
                        .split(',')
                        .map((t) => t.trim())
                        .filter(Boolean);
                      if (tokens.length === 0) {
                        showToast('Enter a size first', 'error');
                        return;
                      }
                      setForm((prev) => {
                        const merged = [...prev.sizes];
                        for (const tk of tokens) {
                          if (!merged.some((existing) => existing.toLowerCase() === tk.toLowerCase())) {
                            merged.push(tk);
                          }
                        }
                        return { ...prev, sizes: merged };
                      });
                      setCustomSizeInput('');
                      setShowCustomSizeInput(false);
                    }}
                  >
                    Add
                  </AdminButton>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCustomSizeInput(false);
                      setCustomSizeInput('');
                    }}
                    className="min-h-[36px] px-2.5 text-xs font-medium text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {/* Colors (Optional) */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#374151]">Colors (Optional)</span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={colorInput}
                  onChange={(e) => setColorInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const val = colorInput.trim();
                      if (val && !form.colors.includes(val)) {
                        setForm((prev) => ({ ...prev, colors: [...prev.colors, val] }));
                        setColorInput('');
                      }
                    }
                  }}
                  placeholder="Type color (e.g. Ivory, Olive) and press Add"
                  className="flex-1 min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                />
                <AdminButton
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const val = colorInput.trim();
                    if (val && !form.colors.includes(val)) {
                      setForm((prev) => ({ ...prev, colors: [...prev.colors, val] }));
                      setColorInput('');
                    }
                  }}
                >
                  Add
                </AdminButton>
              </div>
              {form.colors.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {form.colors.map((c) => (
                    <span
                      key={c}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E8E8E8] bg-[#F7F7F8] px-2.5 py-1 text-xs text-[#1F2937]"
                    >
                      {c}
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, colors: prev.colors.filter((x) => x !== c) }))}
                        className="text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <AdminTextarea
              label="Description"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Cut, craftsmanship details, stitching finish..."
            />

            {/* Stock, Status & Showcase Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4">
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#374151]">Stock Status</span>
                <div className="flex items-center gap-2.5">
                  <AdminSwitch
                    checked={form.inStock}
                    onChange={(next) => setForm({ ...form, inStock: next, stockQty: next ? (Number(form.stockQty) > 0 ? form.stockQty : '10') : '0' })}
                  />
                  <span className="text-xs font-medium text-[#1F2937]">{form.inStock ? 'In Stock' : 'Out of Stock'}</span>
                </div>
                {form.inStock && (
                  <input
                    type="number"
                    min={1}
                    value={form.stockQty}
                    onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
                    className="w-24 min-h-[34px] rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-xs text-[#1F2937]"
                    placeholder="Qty"
                  />
                )}
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#374151]">Visibility</span>
                <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, status: 'active' })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                      form.status === 'active' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280]'
                    }`}
                  >
                    Published
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, status: 'draft' })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                      form.status === 'draft' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280]'
                    }`}
                  >
                    Draft
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#374151]">Show in Showcase</span>
                <div className="flex items-center gap-2.5 pt-0.5">
                  <AdminSwitch
                    checked={form.showInShowcase}
                    onChange={(next) => setForm({ ...form, showInShowcase: next })}
                  />
                  <span className="text-xs text-[#4B5563]">{form.showInShowcase ? 'On Rail' : 'Hidden'}</span>
                </div>
              </div>
            </div>

            {/* Optional Advanced Fields */}
            <div className="rounded-xl border border-[#E8E8E8] bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs font-medium text-[#4B5563] hover:bg-[#F7F7F8] cursor-pointer"
              >
                <span>Optional Details (SKU, URL Slug, Fit Note, Care Instructions)</span>
                {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showAdvanced && (
                <div className="p-4 pt-2 border-t border-[#E8E8E8] grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <AdminInput
                    label="SKU Prefix"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="Auto-generated if empty"
                  />
                  <AdminInput
                    label="URL Slug"
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value })}
                    placeholder="auto-from-name"
                  />
                  <AdminInput
                    label="Fit Note"
                    value={form.fitNote}
                    onChange={(e) => setForm({ ...form, fitNote: e.target.value })}
                    placeholder="e.g. Relaxed tailored cut"
                  />
                  <AdminInput
                    label="Care Instructions"
                    value={form.careInstructions}
                    onChange={(e) => setForm({ ...form, careInstructions: e.target.value })}
                    placeholder="e.g. Dry clean only"
                  />
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Live Hanging Dress Preview */}
          <div className="lg:col-span-5 lg:sticky lg:top-2 space-y-4">
            <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280] block">
                    Live Showcase Preview
                  </span>
                  <p className="text-xs text-[#6B7280]">Side shows normally; click to reveal Front</p>
                </div>
                <AdminButton
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPreviewFront((v) => !v)}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>{previewFront ? 'Show Side' : 'Show Front'}</span>
                </AdminButton>
              </div>

              {/* Boutique Hanger Stage */}
              <div className="relative rounded-xl border border-[#E8E8E8] bg-white pt-6 pb-5 px-4 overflow-hidden">
                {/* Sleek Rail Bar */}
                <div className="relative mx-auto w-3/4 flex items-center justify-center mb-1">
                  <div className="h-[2px] w-full bg-[#1F2937]/75 rounded-full" />
                </div>
                {/* Center Hook */}
                <div className="mx-auto flex flex-col items-center pointer-events-none">
                  <span className="h-2 w-2 rounded-full border border-[#1F2937] bg-white -mt-1.5" />
                  <span className="h-3 w-[1.5px] bg-[#1F2937]" />
                </div>

                {/* 3D Flip Dress Container (default shows Side, click flips to Front — matching Collection Showcase) */}
                <div
                  onClick={() => setPreviewFront((v) => !v)}
                  className="showcase-3d-stage mx-auto w-full max-w-[230px] aspect-[3/4] cursor-pointer select-none"
                  title="Click dress to flip Side / Front"
                >
                  <div
                    className="relative h-full w-full showcase-3d-card"
                    style={{
                      transform: previewFront ? 'rotateY(180deg)' : 'rotateY(0deg)',
                    }}
                  >
                    {/* SIDE FACE (default visible on rail) */}
                    <div className="showcase-face showcase-face-front absolute inset-0 flex items-center justify-center">
                      {form.sideImage || form.frontImage ? (
                        <img
                          src={form.sideImage || form.frontImage}
                          alt="Live Side Preview"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-center p-4 text-[#9CA3AF]">
                          <ImagePlus className="h-7 w-7 mb-1.5" />
                          <span className="text-xs">Side Photo</span>
                        </div>
                      )}
                    </div>

                    {/* FRONT FACE (revealed on tap / arrow) */}
                    <div className="showcase-face showcase-face-back absolute inset-0 flex items-center justify-center">
                      {form.frontImage || form.sideImage ? (
                        <img
                          src={form.frontImage || form.sideImage}
                          alt="Live Front Preview"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-center p-4 text-[#9CA3AF]">
                          <RotateCw className="h-7 w-7 mb-1.5" />
                          <span className="text-xs">Front Photo</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 text-center space-y-1.5">
                  <div className="flex items-center justify-center gap-1.5">
                    <AdminBadge tone="neutral">{previewFront ? 'Front View' : 'Side View'}</AdminBadge>
                    {form.showInShowcase && <AdminBadge tone="dark">In Showcase</AdminBadge>}
                    {!form.inStock && <AdminBadge tone="danger">Out of Stock</AdminBadge>}
                  </div>
                  <p className="text-[11px] uppercase tracking-wider text-[#6B7280] pt-1">
                    {form.fabric || form.category || 'Atelier Piece'}
                  </p>
                  <h4 className="text-base font-semibold text-[#1F2937] truncate">
                    {form.title || 'Dress Title Preview'}
                  </h4>
                  <div className="flex items-center justify-center gap-2 text-sm tabular-nums">
                    {previewSalePrice ? (
                      <>
                        <span className="font-semibold text-[#1F2937]">{formatMoney(previewSalePrice, 'PKR')}</span>
                        <span className="text-xs text-[#6B7280] line-through">{formatMoney(previewRegularPrice, 'PKR')}</span>
                        <AdminBadge tone="success">-{previewDiscountPct}%</AdminBadge>
                      </>
                    ) : previewRegularPrice > 0 ? (
                      <span className="font-semibold text-[#1F2937]">{formatMoney(previewRegularPrice, 'PKR')}</span>
                    ) : (
                      <span className="text-xs text-[#9CA3AF]">Enter price</span>
                    )}
                  </div>
                  {form.sizes.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-1 pt-1">
                      {form.sizes.map((s) => (
                        <span
                          key={s}
                          className="rounded border border-[#E8E8E8] bg-[#F7F7F8] px-2 py-0.5 text-[10px] font-medium text-[#4B5563]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Sticky Form Save Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <AdminButton type="button" variant="outline" className="sm:flex-1" onClick={requestCloseModal}>
                  Cancel
                </AdminButton>
                <AdminButton type="submit" className="sm:flex-[2]" disabled={saving || uploadingSlot !== null}>
                  <Check className="h-4 w-4" />
                  <span>{saving ? 'Saving...' : form.id ? 'Save Changes' : 'Save Product'}</span>
                </AdminButton>
              </div>
            </div>
          </div>
        </form>
      </AdminModal>

      {/* Unsaved Changes Guard Dialog */}
      <AdminConfirmDialog
        open={discardConfirmOpen}
        title="Unsaved Changes"
        message="You have unsaved changes in this product form. Are you sure you want to close without saving?"
        confirmLabel="Discard Changes"
        cancelLabel="Keep Editing"
        tone="danger"
        onConfirm={() => {
          setDiscardConfirmOpen(false);
          setModalOpen(false);
        }}
        onCancel={() => setDiscardConfirmOpen(false)}
      />

      {/* Delete / Permanent Delete Confirmation Dialog */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.permanent ? 'Delete Forever?' : 'Move Product to Trash?'}
        message={
          deleteTarget?.permanent
            ? `Permanently delete "${deleteTarget.product.title}"? This action cannot be undone.`
            : `Move "${deleteTarget?.product.title}" to Trash? You can undo right away or restore it from Trash within 30 days.`
        }
        confirmLabel={deleteTarget?.permanent ? 'Delete Forever' : 'Move to Trash'}
        cancelLabel="Cancel"
        tone="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
