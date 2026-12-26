import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  GripVertical,
  Monitor,
  Plus,
  Save,
  Search,
  Smartphone,
  Star,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import { compressFileToWebP, inspectImageTransparency } from '../../utils/themeDefaults';
import type { AdminShowcaseItem, Product, ShowcaseConfig, ShowcaseDress } from '../../types/store';
import { CollectionShowcase } from '../storefront/CollectionShowcase';
import { ShoeShowcase3D } from '../showcase/ShoeShowcase3D';
import type { ShoeItem } from '../showcase/shoesData';
import {
  DEFAULT_ROTATE_EYEBROW,
  DEFAULT_ROTATE_HEADING,
  DEFAULT_ROTATE_SUBTITLE,
  RotateCardsShowcase,
  STARTER_ROTATE_CARDS,
  type RotateCardItem,
} from '../showcase/RotateCardsShowcase';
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

interface AdminCollectionOption {
  id: number;
  title: string;
  slug: string;
  product_ids?: number[];
}

interface AdminShowcaseManagerProps {
  items: AdminShowcaseItem[];
  products: Product[];
  collections?: AdminCollectionOption[];
  config?: ShowcaseConfig;
  onRefresh: () => Promise<void>;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}

const DEFAULT_CONFIG: ShowcaseConfig = {
  dressEyebrow: 'Outfits By KD · Atelier Lineup',
  dressHeading: 'Collection Showcase',
  dressSubtitle: 'Hover any piece to open · Drag to shake · Click for details',
  shoeEyebrow: 'Outfits By KD · Footwear Studio',
  shoeHeading: 'Footwear Collection',
  shoeSubtitle: 'Drag, swipe or hover to inspect · Click the front pair for details',
  rotateEyebrow: DEFAULT_ROTATE_EYEBROW,
  rotateHeading: DEFAULT_ROTATE_HEADING,
  rotateSubtitle: DEFAULT_ROTATE_SUBTITLE,
  rotateEffectsEnabled: true,
  showDressShowcase: true,
  showShoeShowcase: true,
  showRotateShowcase: true,
};

const DRESS_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const SHOE_SIZES = ['38', '39', '40', '41', '42', '43', '44', '45'];
const MAX_ACTIVE_SHOWCASE = 50;

export function AdminShowcaseManager({
  items: serverItems,
  products,
  collections = [],
  config: serverConfig,
  onRefresh,
  showToast,
}: AdminShowcaseManagerProps) {
  const [section, setSection] = useState<'dress' | 'shoe' | 'rotate'>('dress');
  const [items, setItems] = useState<AdminShowcaseItem[]>(serverItems);
  const [config, setConfig] = useState<ShowcaseConfig>(() => ({ ...DEFAULT_CONFIG, ...(serverConfig || {}) }));
  const [hasUnsavedItems, setHasUnsavedItems] = useState(false);
  const [hasUnsavedConfig, setHasUnsavedConfig] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [limitError, setLimitError] = useState('');

  // Picker modal to add any product from catalog / collections
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCollectionId, setPickerCollectionId] = useState<string>('all');
  const [addingProductId, setAddingProductId] = useState<number | null>(null);

  // Edit / Create custom showcase look modal
  const [editingLook, setEditingLook] = useState<AdminShowcaseItem | null>(null);
  const [lookUploading, setLookUploading] = useState<'side' | 'front' | null>(null);
  const [sideTransparencyWarn, setSideTransparencyWarn] = useState(false);
  const [frontTransparencyWarn, setFrontTransparencyWarn] = useState(false);
  const [showCustomSizeInput, setShowCustomSizeInput] = useState(false);
  const [customSizeInput, setCustomSizeInput] = useState('');
  const sideInputRef = useRef<HTMLInputElement>(null);
  const frontInputRef = useRef<HTMLInputElement>(null);
  const hasUnsavedConfigRef = useRef(false);

  const [deletingItem, setDeletingItem] = useState<AdminShowcaseItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setItems(serverItems);
    setHasUnsavedItems(false);
  }, [serverItems]);

  useEffect(() => {
    hasUnsavedConfigRef.current = hasUnsavedConfig;
  }, [hasUnsavedConfig]);

  useEffect(() => {
    if (serverConfig && !hasUnsavedConfigRef.current) {
      setConfig({ ...DEFAULT_CONFIG, ...serverConfig });
      setHasUnsavedConfig(false);
    }
  }, [serverConfig]);

  const isShoe = section === 'shoe';
  const isRotate = section === 'rotate';
  const isShoeItem = (it: AdminShowcaseItem) => String(it.key || '').startsWith('kd-shoe-');
  const isRotateItem = (it: AdminShowcaseItem) => String(it.key || '').startsWith('kd-rotate-');
  const isDressItem = (it: AdminShowcaseItem) => !isShoeItem(it) && !isRotateItem(it);

  const sectionItems = useMemo(
    () =>
      items.filter((it) =>
        isShoe ? isShoeItem(it) : isRotate ? isRotateItem(it) : isDressItem(it)
      ),
    [items, isShoe, isRotate]
  );

  const activeSectionItems = useMemo(
    () => sectionItems.filter((it) => Boolean(it.is_active)),
    [sectionItems]
  );
  const activeCount = activeSectionItems.length;

  const previewDresses: ShowcaseDress[] = useMemo(
    () =>
      items
        .filter((it) => isDressItem(it) && Boolean(it.is_active))
        .map((it) => {
          const front = String(it.front_image || '').trim();
          const sideRaw = String(it.side_image || '').trim();
          const backRaw = String(it.back_image || '').trim();
          const resolvedSide =
            sideRaw && sideRaw !== front
              ? sideRaw
              : backRaw && backRaw !== front
                ? backRaw
                : sideRaw || backRaw || front;
          return {
            id: it.key || `show-${it.id}`,
            productId: it.product_id ?? null,
            productType: it.product_type || '',
            name: it.title,
            sideImage: resolvedSide,
            frontImage: front,
            backImage: backRaw && backRaw !== front ? backRaw : resolvedSide,
            price: Number(it.price || 0),
            salePrice:
              it.sale_price !== null && it.sale_price !== undefined && Number(it.sale_price) > 0 && Number(it.sale_price) < Number(it.price)
                ? Number(it.sale_price)
                : null,
            fabric: it.fabric || '',
            sizes: Array.isArray(it.sizes) ? it.sizes : [],
            colors: Array.isArray(it.colors) ? it.colors : [],
            options: Array.isArray(it.options) ? it.options : [],
            variants: Array.isArray(it.variants) ? it.variants : [],
            description: it.description || '',
            isDefaultCenter: Boolean(it.is_center),
          };
        }),
    [items]
  );

  const previewShoes: ShoeItem[] = useMemo(
    () =>
      items
        .filter((it) => isShoeItem(it) && Boolean(it.is_active))
        .map((it) => {
          const regularPrice = Number(it.price || 0);
          const salePrice =
            it.sale_price !== null && it.sale_price !== undefined && Number(it.sale_price) > 0 && Number(it.sale_price) < regularPrice
              ? Number(it.sale_price)
              : null;
          const rawFinish = String(it.fabric || '').toLowerCase();
          const materialFinish: ShoeItem['materialFinish'] = rawFinish.includes('suede')
            ? 'suede'
            : rawFinish.includes('knit') || rawFinish.includes('mesh')
              ? 'knit'
              : 'leather';
          return {
            id: it.key || `kd-shoe-${it.id}`,
            productId: it.product_id ?? null,
            productType: it.product_type || '',
            name: it.title,
            tagline: it.fabric || '',
            fabric: it.fabric || '',
            description: it.description || '',
            price: regularPrice,
            salePrice,
            modelUrl: '',
            color: '#1F2937',
            image: it.front_image,
            sizes: Array.isArray(it.sizes) ? it.sizes : [],
            colors: Array.isArray(it.colors) ? it.colors : [],
            options: Array.isArray(it.options) ? it.options : [],
            variants: Array.isArray(it.variants) ? it.variants : [],
            accentColor: '#1F2937',
            materialFinish,
          };
        }),
    [items]
  );

  const previewRotateCards: RotateCardItem[] = useMemo(() => {
    const custom = items
      .filter((it) => isRotateItem(it) && Boolean(it.is_active))
      .map((it, idx) => {
        const starter = STARTER_ROTATE_CARDS[idx % STARTER_ROTATE_CARDS.length];
        const rawPrice = Number(it.price || 0);
        const rawSale =
          it.sale_price !== null && it.sale_price !== undefined && Number(it.sale_price) > 0 && Number(it.sale_price) < rawPrice
            ? Number(it.sale_price)
            : null;
        return {
          id: it.key || `kd-rotate-${it.id}`,
          productId: it.product_id ?? null,
          productType: it.product_type || '',
          name: it.title || starter.name,
          image: it.front_image || starter.image,
          price: rawSale ?? (rawPrice > 0 ? rawPrice : starter.price),
          compareAtPrice: rawSale !== null ? rawPrice : starter.compareAtPrice,
          colorName: starter.colorName,
          colorHex: starter.colorHex,
          rating: 4.9,
          reviewCount: starter.reviewCount,
          sizes: Array.isArray(it.sizes) ? it.sizes : [],
          colors: Array.isArray(it.colors) ? it.colors : [],
          options: Array.isArray(it.options) ? it.options : [],
          variants: Array.isArray(it.variants) ? it.variants : [],
          description: it.description || starter.description,
        };
      });
    return custom.length > 0 ? custom : STARTER_ROTATE_CARDS;
  }, [items]);

  const previewCenterIndex = useMemo(() => {
    const idx = previewDresses.findIndex((it) => Boolean(it.isDefaultCenter));
    return idx >= 0 ? idx : Math.min(3, Math.max(0, previewDresses.length - 1));
  }, [previewDresses]);

  const replaceSectionOrder = (updatedSection: AdminShowcaseItem[]) => {
    const others = items.filter((it) =>
      isShoe ? !isShoeItem(it) : isRotate ? !isRotateItem(it) : !isDressItem(it)
    );
    const next = isShoe ? [...others, ...updatedSection] : [...updatedSection, ...others];
    setItems(next);
    setHasUnsavedItems(true);
    setLimitError('');
  };

  const moveRow = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= sectionItems.length || fromIdx === toIdx) return;
    const copy = [...sectionItems];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    replaceSectionOrder(copy);
  };

  const toggleActive = (idx: number, nextActive: boolean) => {
    if (nextActive && !sectionItems[idx].is_active && activeCount >= MAX_ACTIVE_SHOWCASE) {
      const msg = `Maximum ${MAX_ACTIVE_SHOWCASE} active items allowed in this showcase.`;
      setLimitError(msg);
      showToast(msg, 'error');
      return;
    }
    const copy = sectionItems.map((it, i) => {
      if (i !== idx) return it;
      return {
        ...it,
        is_active: nextActive ? 1 : 0,
        is_center: nextActive ? it.is_center : 0,
      };
    });
    if (!isShoe && !isRotate) {
      const stillHasCenter = copy.some((it) => it.is_active === 1 && it.is_center === 1);
      if (!stillHasCenter) {
        const firstActIdx = copy.findIndex((it) => it.is_active === 1);
        if (firstActIdx >= 0) copy[firstActIdx] = { ...copy[firstActIdx], is_center: 1 };
      }
    }
    replaceSectionOrder(copy);
  };

  const setDefaultCenter = (idx: number) => {
    const target = sectionItems[idx];
    if (!target.is_active && activeCount >= MAX_ACTIVE_SHOWCASE) {
      const msg = `Maximum ${MAX_ACTIVE_SHOWCASE} active items allowed.`;
      setLimitError(msg);
      showToast(msg, 'error');
      return;
    }
    const copy = sectionItems.map((it, i) => ({
      ...it,
      is_active: i === idx ? 1 : it.is_active,
      is_center: i === idx ? 1 : 0,
    }));
    replaceSectionOrder(copy);
  };

  const handleSaveConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiFetch<{ ok: boolean; config: ShowcaseConfig }>('/api/admin/showcase/config', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify(config),
      });
      if (res.config) setConfig({ ...DEFAULT_CONFIG, ...res.config });
      hasUnsavedConfigRef.current = false;
      setHasUnsavedConfig(false);
      window.dispatchEvent(new Event('obkd:showcase-updated'));
      showToast('Showcase headings updated live', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Failed to save showcase text', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleShowcaseVisibility = async (target: 'dress' | 'shoe' | 'rotate', nextVisible: boolean) => {
    const key =
      target === 'shoe'
        ? 'showShoeShowcase'
        : target === 'rotate'
          ? 'showRotateShowcase'
          : 'showDressShowcase';
    const label =
      target === 'shoe'
        ? (config.shoeHeading || '').trim() || 'Shoes Showcase'
        : target === 'rotate'
          ? (config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING
          : (config.dressHeading || '').trim() || 'Collection Showcase';
    const prevConfig = config;
    const nextConfig: ShowcaseConfig = { ...config, [key]: nextVisible };
    setConfig(nextConfig);
    setSavingConfig(true);
    try {
      const res = await apiFetch<{ ok: boolean; config: ShowcaseConfig }>('/api/admin/showcase/config', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify(nextConfig),
      });
      if (res.config) setConfig({ ...DEFAULT_CONFIG, ...res.config });
      hasUnsavedConfigRef.current = false;
      setHasUnsavedConfig(false);
      window.dispatchEvent(new Event('obkd:showcase-updated'));
      showToast(`${label} is now ${nextVisible ? 'displayed' : 'hidden'} on storefront`, 'success');
      await onRefresh();
    } catch (err: any) {
      setConfig(prevConfig);
      showToast(err?.message || 'Failed to update showcase visibility', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveShowcase = async (overrideItems?: AdminShowcaseItem[]) => {
    const payloadItems = overrideItems ?? items;
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; items: AdminShowcaseItem[]; config?: ShowcaseConfig }>('/api/admin/showcase', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ items: payloadItems, config }),
      });
      setItems(res.items || payloadItems);
      if (res.config) setConfig({ ...DEFAULT_CONFIG, ...res.config });
      setHasUnsavedItems(false);
      hasUnsavedConfigRef.current = false;
      setHasUnsavedConfig(false);
      setLimitError('');
      window.dispatchEvent(new Event('obkd:showcase-updated'));
      showToast('Showcase saved live', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Failed to save showcase changes', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddProduct = async (productId: number) => {
    if (activeCount >= MAX_ACTIVE_SHOWCASE) {
      showToast(`Maximum ${MAX_ACTIVE_SHOWCASE} active items reached. Remove or hide one first.`, 'error');
      return;
    }
    setAddingProductId(productId);
    try {
      const res = await apiFetch<{ ok: boolean; items: AdminShowcaseItem[]; config?: ShowcaseConfig }>('/api/admin/showcase/add-product', {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify({ product_id: productId, section }),
      });
      setItems(res.items || []);
      if (res.config) setConfig({ ...DEFAULT_CONFIG, ...res.config });
      setHasUnsavedItems(false);
      setPickerOpen(false);
      window.dispatchEvent(new Event('obkd:showcase-updated'));
      showToast(
        isShoe
          ? `Added product to ${(config.shoeHeading || '').trim() || 'Shoes Showcase'}`
          : isRotate
            ? `Added product to ${(config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING}`
            : `Added product to ${(config.dressHeading || '').trim() || 'Collection Showcase'}`,
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Could not add product to showcase', 'error');
    } finally {
      setAddingProductId(null);
    }
  };

  const handleUploadLookImage = async (file: File, viewSlot: 'side' | 'front') => {
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, WebP, or JPG).', 'error');
      return;
    }
    setLookUploading(viewSlot);
    try {
      const [canvasHasAlpha, compressed] = await Promise.all([
        inspectImageTransparency(file).catch(() => false),
        compressFileToWebP(file, {
          maxWidth: 1100,
          maxHeight: 1500,
          maxBytes: 120 * 1024,
        }),
      ]);
      const res = await apiFetch<{ url: string; hasTransparency?: boolean }>('/api/admin/upload', {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify({ dataUrl: compressed.dataUrl, category: 'product' }),
      });
      const warn = !(canvasHasAlpha || Boolean(res.hasTransparency));
      if (viewSlot === 'side') setSideTransparencyWarn(warn);
      else setFrontTransparencyWarn(warn);

      const fieldName = viewSlot === 'side' ? 'side_image' : 'front_image';
      setEditingLook((prev) => (prev ? { ...prev, [fieldName]: res.url } : prev));
      showToast('Image uploaded', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Upload failed', 'error');
    } finally {
      setLookUploading(null);
    }
  };

  const handleSaveLookModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLook) return;
    if (!editingLook.title.trim()) {
      showToast('Item name is required.', 'error');
      return;
    }
    if (!editingLook.front_image) {
      showToast('Front / Main image is required.', 'error');
      return;
    }
    if (!Number.isFinite(Number(editingLook.price)) || Number(editingLook.price) <= 0) {
      showToast('Please enter a valid price greater than 0.', 'error');
      return;
    }

    const cleanFront = editingLook.front_image.trim();
    const rawSide = String(editingLook.side_image || '').trim();
    const rawBack = String(editingLook.back_image || '').trim();
    const resolvedSide =
      rawSide && rawSide !== cleanFront
        ? rawSide
        : rawBack && rawBack !== cleanFront
          ? rawBack
          : rawSide || rawBack || cleanFront;

    const cleanLook: AdminShowcaseItem = {
      ...editingLook,
      front_image: cleanFront,
      side_image: resolvedSide,
      back_image: resolvedSide,
    };

    const existsIdx = items.findIndex((it) =>
      cleanLook.id > 0 ? it.id === cleanLook.id : Boolean(cleanLook.key && it.key === cleanLook.key)
    );
    let nextList: AdminShowcaseItem[];
    if (existsIdx >= 0) {
      nextList = items.map((it, idx) => (idx === existsIdx ? cleanLook : it));
    } else {
      if (cleanLook.is_active && activeCount >= MAX_ACTIVE_SHOWCASE) {
        showToast(`Maximum ${MAX_ACTIVE_SHOWCASE} active items allowed.`, 'error');
        return;
      }
      nextList = [...items, { ...cleanLook, sort_order: items.length }];
    }
    setEditingLook(null);
    await handleSaveShowcase(nextList);
  };

  const handleDeleteLook = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/showcase/${deletingItem.id}`, {
        method: 'DELETE',
        authScope: 'admin',
      });
      setItems((prev) => prev.filter((it) => it.id !== deletingItem.id));
      setDeletingItem(null);
      window.dispatchEvent(new Event('obkd:showcase-updated'));
      showToast('Removed item from showcase', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to delete showcase item', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const alreadyLinkedInCurrentSection = useMemo(
    () => new Set(sectionItems.map((it) => it.product_id).filter((id): id is number => Boolean(id))),
    [sectionItems]
  );

  const selectedCollectionProductIds = useMemo(() => {
    if (pickerCollectionId === 'all') return null;
    const col = collections.find((c) => String(c.id) === pickerCollectionId);
    if (!col || !Array.isArray(col.product_ids)) return new Set<number>();
    return new Set<number>(col.product_ids);
  }, [pickerCollectionId, collections]);

  const availableProducts = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (p.deleted_at) return false;
      if (alreadyLinkedInCurrentSection.has(p.id)) return false;
      if (selectedCollectionProductIds && !selectedCollectionProductIds.has(p.id)) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.product_type.toLowerCase().includes(q) ||
        (p.fabric || '').toLowerCase().includes(q)
      );
    });
  }, [products, alreadyLinkedInCurrentSection, selectedCollectionProductIds, pickerQuery]);

  const editingIsShoe = editingLook ? isShoeItem(editingLook) : isShoe;

  return (
    <div className="space-y-5 admin-fade-in">
      <AdminSectionHeader
        eyebrow="Manual Showcase Curation"
        title="Showcases & Headings"
        subtitle="Pick any product from your collections for each showcase, toggle visibility, and edit live names, headings, and subtitles."
        actions={
          <>
            <AdminButton
              variant="outline"
              size="sm"
              onClick={() => {
                setPickerQuery('');
                setPickerCollectionId('all');
                setPickerOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Add from Collection</span>
            </AdminButton>
            <AdminButton
              variant="outline"
              size="sm"
              onClick={() => {
                setSideTransparencyWarn(false);
                setFrontTransparencyWarn(false);
                setEditingLook({
                  id: 0,
                  key: isShoe ? `kd-shoe-${Date.now()}` : isRotate ? `kd-rotate-${Date.now()}` : `custom-${Date.now()}`,
                  product_id: null,
                  title: '',
                  side_image: '',
                  front_image: '',
                  back_image: '',
                  price: 0,
                  sale_price: null,
                  fabric: isShoe ? 'Handcrafted Leather' : isRotate ? 'Heavyweight Fleece' : '',
                  sizes: isShoe ? ['39', '40', '41', '42', '43', '44'] : isRotate ? ['S', 'M', 'L', 'XL'] : ['S', 'M', 'L'],
                  description: '',
                  is_active: activeCount < MAX_ACTIVE_SHOWCASE ? 1 : 0,
                  is_center: !isShoe && !isRotate && activeCount === 0 ? 1 : 0,
                  sort_order: items.length,
                });
              }}
            >
              <Plus className="h-4 w-4" />
              <span>{isShoe ? 'Custom Shoe' : isRotate ? 'Custom Card' : 'Custom Look'}</span>
            </AdminButton>
            <AdminButton
              size="sm"
              disabled={saving || (!hasUnsavedItems && !hasUnsavedConfig)}
              onClick={() => handleSaveShowcase()}
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : hasUnsavedItems || hasUnsavedConfig ? 'Save Changes' : 'Saved'}</span>
            </AdminButton>
          </>
        }
      />

      {/* Tabs: Collection Showcase (Garments) | Shoes Showcase | Rotate Cards */}
      <div className="inline-flex flex-wrap rounded-xl border border-[#E8E8E8] bg-white p-1 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <button
          type="button"
          onClick={() => {
            setSection('dress');
            setLimitError('');
          }}
          className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
            section === 'dress' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
          }`}
        >
          {(config.dressHeading || '').trim() || 'Collection Showcase'} ({items.filter((i) => isDressItem(i)).length})
          {config.showDressShowcase === false ? ' · Hidden' : ''}
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('shoe');
            setLimitError('');
          }}
          className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
            section === 'shoe' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
          }`}
        >
          {(config.shoeHeading || '').trim() || 'Shoes Showcase'} ({items.filter((i) => isShoeItem(i)).length})
          {config.showShoeShowcase === false ? ' · Hidden' : ''}
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('rotate');
            setLimitError('');
          }}
          className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
            section === 'rotate' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
          }`}
        >
          {(config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING} ({items.filter((i) => isRotateItem(i)).length})
          {config.showRotateShowcase === false ? ' · Hidden' : ''}
        </button>
      </div>

      {/* Editable Section Headings & Subtitle Card */}
      <AdminCard className="p-4 sm:p-5">
        <form onSubmit={handleSaveConfig} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E8] pb-3">
            <div className="flex items-center gap-2">
              <Type className="h-4 w-4 text-[#1F2937]" />
              <div>
                <h3 className="text-sm font-semibold text-[#1F2937]">
                  {isShoe
                    ? `${(config.shoeHeading || '').trim() || 'Shoes Showcase'} Title & Text`
                    : isRotate
                      ? `${(config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING} Title, Name & Effects`
                      : `${(config.dressHeading || '').trim() || 'Collection Showcase'} Title & Text`}
                </h3>
                <p className="text-xs text-[#6B7280]">Changes appear directly on the storefront display.</p>
              </div>
            </div>
            <AdminButton type="submit" size="sm" disabled={savingConfig || !hasUnsavedConfig}>
              <Save className="h-3.5 w-3.5" />
              <span>{savingConfig ? 'Saving...' : 'Save Text'}</span>
            </AdminButton>
          </div>
          {(() => {
            const currentVisible = isShoe
              ? config.showShoeShowcase !== false
              : isRotate
                ? config.showRotateShowcase !== false
                : config.showDressShowcase !== false;
            const currentLabel = isShoe
              ? (config.shoeHeading || '').trim() || 'Shoes Showcase'
              : isRotate
                ? (config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING
                : (config.dressHeading || '').trim() || 'Collection Showcase';
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-semibold text-[#1F2937]">
                    {currentLabel} Display Status
                  </p>
                  <p className="text-[11px] text-[#6B7280]">
                    {currentVisible
                      ? 'Currently visible on your storefront.'
                      : 'Currently hidden — customers will not see this showcase.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <AdminSwitch
                    checked={currentVisible}
                    onChange={(next) =>
                      handleToggleShowcaseVisibility(
                        isShoe ? 'shoe' : isRotate ? 'rotate' : 'dress',
                        next
                      )
                    }
                    disabled={savingConfig}
                    label={`Display ${currentLabel} on storefront`}
                  />
                  <span className="text-xs font-medium text-[#1F2937] w-14">
                    {currentVisible ? 'Display' : 'Hidden'}
                  </span>
                </div>
              </div>
            );
          })()}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <AdminInput
              label="Small Top Label (Eyebrow)"
              value={isShoe ? config.shoeEyebrow : isRotate ? config.rotateEyebrow || '' : config.dressEyebrow}
              onChange={(e) => {
                hasUnsavedConfigRef.current = true;
                setConfig((prev) => ({
                  ...prev,
                  ...(isShoe
                    ? { shoeEyebrow: e.target.value }
                    : isRotate
                      ? { rotateEyebrow: e.target.value }
                      : { dressEyebrow: e.target.value }),
                }));
                setHasUnsavedConfig(true);
              }}
              placeholder={
                isShoe
                  ? 'Outfits By KD · Footwear Studio'
                  : isRotate
                    ? DEFAULT_ROTATE_EYEBROW
                    : 'Outfits By KD · Atelier Lineup'
              }
            />
            <AdminInput
              label="Main Showcase Name / Heading"
              value={isShoe ? config.shoeHeading : isRotate ? config.rotateHeading || '' : config.dressHeading}
              onChange={(e) => {
                hasUnsavedConfigRef.current = true;
                setConfig((prev) => ({
                  ...prev,
                  ...(isShoe
                    ? { shoeHeading: e.target.value }
                    : isRotate
                      ? { rotateHeading: e.target.value }
                      : { dressHeading: e.target.value }),
                }));
                setHasUnsavedConfig(true);
              }}
              placeholder={
                isShoe ? 'Footwear Collection' : isRotate ? DEFAULT_ROTATE_HEADING : 'Collection Showcase'
              }
            />
            <AdminInput
              label="Subtitle Text"
              value={isShoe ? config.shoeSubtitle : isRotate ? config.rotateSubtitle || '' : config.dressSubtitle}
              onChange={(e) => {
                hasUnsavedConfigRef.current = true;
                setConfig((prev) => ({
                  ...prev,
                  ...(isShoe
                    ? { shoeSubtitle: e.target.value }
                    : isRotate
                      ? { rotateSubtitle: e.target.value }
                      : { dressSubtitle: e.target.value }),
                }));
                setHasUnsavedConfig(true);
              }}
              placeholder="Short instruction line under heading"
            />
          </div>
          {isRotate && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-[#1F2937]">Showcase Design Effects</p>
                <p className="text-[11px] text-[#6B7280]">
                  Turn off scroll fan-out animation, 3D card perspective, and soft shadows for a flat minimal look.
                </p>
              </div>
              <AdminSwitch
                checked={config.rotateEffectsEnabled !== false}
                onChange={(next) => {
                  hasUnsavedConfigRef.current = true;
                  setConfig((prev) => ({ ...prev, rotateEffectsEnabled: next }));
                  setHasUnsavedConfig(true);
                }}
              />
            </div>
          )}
        </form>
      </AdminCard>

      {limitError && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs sm:text-sm text-[#DC2626]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{limitError}</span>
        </div>
      )}

      {hasUnsavedItems && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] px-4 py-3 text-xs text-[#1F2937]">
          <span className="font-medium">You have unsaved order, center item, or visibility changes.</span>
          <AdminButton size="sm" onClick={() => handleSaveShowcase()} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving...' : 'Save Order & Visibility'}</span>
          </AdminButton>
        </div>
      )}

      {/* Main List of Showcase Items */}
      <AdminCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E8] px-5 py-3.5 bg-[#F7F7F8]">
          <div>
            <h3 className="text-sm font-semibold text-[#1F2937]">
              {isShoe
                ? `${(config.shoeHeading || '').trim() || 'Shoes Showcase'} Lineup`
                : isRotate
                  ? `${(config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING} Lineup`
                  : `${(config.dressHeading || '').trim() || 'Collection Showcase'} Lineup`}
            </h3>
            <p className="text-xs text-[#6B7280]">
              {isRotate
                ? 'Leave empty to use the built-in 5 cards, or add custom products below.'
                : 'Only items you add here appear in the showcase. Newly uploaded products stay out unless selected.'}
            </p>
          </div>
          <AdminBadge tone="neutral">
            {activeCount} / {MAX_ACTIVE_SHOWCASE} active
          </AdminBadge>
        </div>

        {sectionItems.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-medium text-[#1F2937]">
              No items in{' '}
              {isShoe
                ? (config.shoeHeading || '').trim() || 'Shoes Showcase'
                : isRotate
                  ? (config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING
                  : (config.dressHeading || '').trim() || 'Collection Showcase'}{' '}
              yet.
            </p>
            <p className="text-xs text-[#6B7280]">
              Pick any product from your collections or upload a custom item.
            </p>
            <AdminButton
              size="sm"
              onClick={() => {
                setPickerQuery('');
                setPickerCollectionId('all');
                setPickerOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Add from Collection</span>
            </AdminButton>
          </div>
        ) : (
          <div className="divide-y divide-[#E8E8E8]">
            {sectionItems.map((item, idx) => {
              const isActive = item.is_active === 1;
              const isCenter = item.is_center === 1 && isActive;
              const hasSale =
                item.sale_price !== null && item.sale_price !== undefined && item.sale_price < item.price;

              return (
                <div
                  key={`${item.id}-${item.key}`}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== idx) moveRow(dragIndex, idx);
                    setDragIndex(null);
                  }}
                  className={`flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 transition-colors ${
                    isActive ? 'bg-white hover:bg-[#F7F7F8]' : 'bg-[#F7F7F8]/70 opacity-70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="hidden sm:flex items-center text-[#9CA3AF] cursor-grab active:cursor-grabbing">
                      <GripVertical className="h-4 w-4" />
                    </div>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E8E8E8] bg-[#F7F7F8] text-xs font-medium text-[#4B5563] tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isShoe && !isRotate ? (
                        <>
                          <div className="relative h-14 w-11 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 flex items-center justify-center overflow-hidden" title="Side view (shown first on rail)">
                            {item.side_image || item.front_image ? (
                              <img src={item.side_image || item.front_image} alt={`${item.title} side`} className="h-full w-full object-contain" />
                            ) : (
                              <span className="text-[9px] text-[#6B7280]">Side</span>
                            )}
                            <span className="absolute bottom-0.5 right-0.5 rounded bg-white/90 px-1 text-[8px] font-semibold text-[#374151] leading-tight">S</span>
                          </div>
                          <div className="relative h-14 w-11 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 flex items-center justify-center overflow-hidden" title="Front view (shown on hover / tap)">
                            {item.front_image ? (
                              <img src={item.front_image} alt={`${item.title} front`} className="h-full w-full object-contain" />
                            ) : (
                              <span className="text-[9px] text-[#6B7280]">Front</span>
                            )}
                            <span className="absolute bottom-0.5 right-0.5 rounded bg-white/90 px-1 text-[8px] font-semibold text-[#374151] leading-tight">F</span>
                          </div>
                        </>
                      ) : (
                        <div className="relative h-14 w-11 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 flex items-center justify-center overflow-hidden" title="Main showcase image">
                          {item.front_image || item.side_image ? (
                            <img src={item.front_image || item.side_image} alt={`${item.title}`} className="h-full w-full object-contain" />
                          ) : (
                            <span className="text-[9px] text-[#6B7280]">Img</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm text-[#1F2937] truncate">{item.title}</h4>
                        {!isShoe && isCenter && <AdminBadge tone="dark">Default Center</AdminBadge>}
                        {item.product_id && <AdminBadge tone="neutral">Catalog Linked</AdminBadge>}
                        {!isShoe && !isRotate && item.front_image && (!item.side_image || item.side_image === item.front_image) && (
                          <AdminBadge tone="neutral">Add Side Photo</AdminBadge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] tabular-nums">
                        <span className="font-medium text-[#1F2937]">
                          {formatMoney(hasSale ? Number(item.sale_price) : Number(item.price), 'PKR')}
                        </span>
                        {hasSale && <span className="line-through">{formatMoney(Number(item.price), 'PKR')}</span>}
                        {item.fabric && <span>· {item.fabric}</span>}
                        {item.sizes?.length > 0 && <span>· {item.sizes.join(', ')}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-[#E8E8E8]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveRow(idx, idx - 1)}
                        aria-label="Move up"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F3F4F6] disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sectionItems.length - 1}
                        onClick={() => moveRow(idx, idx + 1)}
                        aria-label="Move down"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F3F4F6] disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {!isShoe && (
                      <AdminButton
                        size="sm"
                        variant={isCenter ? 'primary' : 'outline'}
                        onClick={() => setDefaultCenter(idx)}
                      >
                        <Star className={`h-3.5 w-3.5 ${isCenter ? 'fill-white' : ''}`} />
                        <span>{isCenter ? 'Center' : 'Set Center'}</span>
                      </AdminButton>
                    )}

                    <div className="flex items-center gap-1.5 px-1">
                      <AdminSwitch
                        checked={isActive}
                        onChange={(next) => toggleActive(idx, next)}
                        label={`Toggle ${item.title}`}
                      />
                      <span className="text-xs text-[#4B5563] w-10">{isActive ? 'Shown' : 'Hidden'}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <AdminButton
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSideTransparencyWarn(false);
                          setFrontTransparencyWarn(false);
                          setEditingLook({ ...item });
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </AdminButton>
                      <AdminButton
                        size="sm"
                        variant="danger"
                        onClick={() => setDeletingItem(item)}
                        aria-label={`Remove ${item.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </AdminButton>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>

      {/* LIVE STOREFRONT PREVIEW */}
      <AdminCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E8] px-5 py-3.5 bg-[#F7F7F8]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[#1F2937]">
                Live{' '}
                {isShoe
                  ? (config.shoeHeading || '').trim() || 'Shoes Showcase'
                  : isRotate
                    ? (config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING
                    : (config.dressHeading || '').trim() || 'Collection Showcase'}{' '}
                Preview
              </h3>
              {(isShoe
                ? config.showShoeShowcase === false
                : isRotate
                  ? config.showRotateShowcase === false
                  : config.showDressShowcase === false) && (
                <AdminBadge tone="danger">Hidden on Storefront</AdminBadge>
              )}
            </div>
            <p className="text-xs text-[#6B7280]">Includes your live edited heading and subtitle above.</p>
          </div>
          <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-white p-1">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                previewDevice === 'desktop' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                previewDevice === 'mobile' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Mobile</span>
            </button>
          </div>
        </div>

        <div className="bg-[#F3F4F6] p-3 sm:p-5 flex justify-center overflow-x-auto">
          <div
            className={`w-full rounded-xl border border-[#E8E8E8] bg-white overflow-hidden shadow-sm transition-all duration-300 ${
              previewDevice === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
            }`}
          >
            {isShoe ? (
              <ShoeShowcase3D
                shoes={previewShoes}
                eyebrow={config.shoeEyebrow}
                heading={config.shoeHeading}
                subtitle={config.shoeSubtitle}
                previewMode
              />
            ) : isRotate ? (
              <RotateCardsShowcase
                items={previewRotateCards}
                eyebrow={config.rotateEyebrow}
                heading={config.rotateHeading}
                subtitle={config.rotateSubtitle}
                effectsEnabled={config.rotateEffectsEnabled !== false}
                previewMode
              />
            ) : (
              <CollectionShowcase
                dresses={previewDresses}
                defaultCenterIndex={previewCenterIndex}
                eyebrow={config.dressEyebrow}
                heading={config.dressHeading}
                subtitle={config.dressSubtitle}
                previewMode
                embedded
              />
            )}
          </div>
        </div>
      </AdminCard>

      {/* PICK ANY PRODUCT FROM COLLECTIONS / CATALOG MODAL */}
      <AdminModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={
          isShoe
            ? `Add Product to ${(config.shoeHeading || '').trim() || 'Shoes Showcase'}`
            : isRotate
              ? `Add Product to ${(config.rotateHeading || '').trim() || DEFAULT_ROTATE_HEADING}`
              : `Add Product to ${(config.dressHeading || '').trim() || 'Collection Showcase'}`
        }
        subtitle="Filter by collection or search to pick exactly which products appear in this showcase."
        maxWidth="max-w-xl"
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9CA3AF]" />
              <input
                type="search"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search products..."
                className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white pl-9 pr-3 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
              />
            </div>
            <AdminSelect
              value={pickerCollectionId}
              onChange={(e) => setPickerCollectionId(e.target.value)}
              aria-label="Filter by collection"
            >
              <option value="all">All Collections</option>
              {collections.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.title}
                </option>
              ))}
            </AdminSelect>
          </div>

          {availableProducts.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#6B7280]">
              No matching products available to add (already added or none in this collection).
            </p>
          ) : (
            <div className="divide-y divide-[#E8E8E8] max-h-72 overflow-y-auto border border-[#E8E8E8] rounded-xl">
              {availableProducts.map((p) => {
                const price = Number(p.variants[0]?.price || 0);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 p-3 hover:bg-[#F7F7F8]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-11 w-10 shrink-0 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] overflow-hidden flex items-center justify-center">
                        {p.images[0]?.url ? (
                          <img src={p.images[0].url} alt={p.title} className="h-full w-full object-contain" />
                        ) : (
                          <span className="text-[9px] text-[#6B7280]">No img</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1F2937] truncate">{p.title}</p>
                        <p className="text-xs text-[#6B7280] tabular-nums">
                          {p.product_type} · {formatMoney(price, 'PKR')}
                        </p>
                      </div>
                    </div>
                    <AdminButton
                      size="sm"
                      disabled={addingProductId === p.id}
                      onClick={() => handleAddProduct(p.id)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{addingProductId === p.id ? 'Adding...' : 'Add'}</span>
                    </AdminButton>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </AdminModal>

      {/* EDIT OR CREATE CUSTOM LOOK / SHOE MODAL */}
      <AdminModal
        open={Boolean(editingLook)}
        onClose={() => setEditingLook(null)}
        title={
          editingLook?.id
            ? `Edit ${editingIsShoe ? 'Shoe' : 'Showcase Look'} — ${editingLook.title}`
            : editingIsShoe
            ? 'Add Custom Shoe'
            : 'Add Custom Showcase Look'
        }
        subtitle="Upload transparent PNG/WebP cutouts for Front and Side views."
        maxWidth="max-w-2xl"
      >
        {editingLook && (
          <form onSubmit={handleSaveLookModal} className="space-y-4">
            <AdminInput
              label={editingIsShoe ? 'Shoe Name *' : 'Dress Name *'}
              required
              value={editingLook.title}
              onChange={(e) => setEditingLook({ ...editingLook, title: e.target.value })}
              placeholder={editingIsShoe ? 'e.g. Obsidian Leather Penny Loafer' : 'e.g. Zardozi Champagne Raw Silk Kurta'}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-[#1F2937] block">
                      {editingIsShoe ? 'SIDE / Profile Image' : 'SIDE Image'}
                    </span>
                    <span className="text-[10px] text-[#6B7280]">Shown normally on rail</span>
                  </div>
                  {editingLook.side_image && <AdminBadge tone="success">Ready</AdminBadge>}
                </div>
                <div className="h-36 w-full rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-2">
                  {editingLook.side_image ? (
                    <img src={editingLook.side_image} alt="Side" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-[11px] text-[#6B7280] text-center">PNG/WebP cutout</span>
                  )}
                </div>
                {sideTransparencyWarn && <p className="text-[10px] text-[#6B7280]">Transparent PNG/WebP recommended.</p>}
                <input
                  ref={sideInputRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleUploadLookImage(f, 'side');
                  }}
                />
                <AdminButton
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={lookUploading !== null}
                  onClick={() => sideInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{lookUploading === 'side' ? 'Uploading...' : 'Upload Side'}</span>
                </AdminButton>
                <input
                  type="url"
                  value={editingLook.side_image || ''}
                  onChange={(e) => setEditingLook({ ...editingLook, side_image: e.target.value, back_image: e.target.value })}
                  placeholder="Side image link (https://...)"
                  aria-label="Side image link"
                  className="w-full rounded-md border border-[#E8E8E8] bg-white px-2 py-1.5 text-[11px] text-[#374151] font-mono placeholder:font-sans placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-[#1F2937] block">
                      {editingIsShoe ? 'FRONT / Main Image *' : 'FRONT Image *'}
                    </span>
                    <span className="text-[10px] text-[#6B7280]">Shown on tap / arrow</span>
                  </div>
                  {editingLook.front_image && <AdminBadge tone="success">Ready</AdminBadge>}
                </div>
                <div className="h-36 w-full rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-2">
                  {editingLook.front_image ? (
                    <img src={editingLook.front_image} alt="Front" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-[11px] text-[#6B7280] text-center">PNG/WebP cutout</span>
                  )}
                </div>
                {frontTransparencyWarn && <p className="text-[10px] text-[#6B7280]">Transparent PNG/WebP recommended.</p>}
                <input
                  ref={frontInputRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleUploadLookImage(f, 'front');
                  }}
                />
                <AdminButton
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={lookUploading !== null}
                  onClick={() => frontInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{lookUploading === 'front' ? 'Uploading...' : 'Upload Front'}</span>
                </AdminButton>
                <input
                  type="url"
                  value={editingLook.front_image || ''}
                  onChange={(e) => setEditingLook({ ...editingLook, front_image: e.target.value })}
                  placeholder="Front image link (https://...)"
                  aria-label="Front image link"
                  className="w-full rounded-md border border-[#E8E8E8] bg-white px-2 py-1.5 text-[11px] text-[#374151] font-mono placeholder:font-sans placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AdminInput
                label="Price (Rs.) *"
                type="number"
                min={1}
                required
                value={editingLook.price || ''}
                onChange={(e) => setEditingLook({ ...editingLook, price: Number(e.target.value) })}
              />
              <AdminInput
                label="Sale Price (Optional)"
                type="number"
                min={0}
                value={editingLook.sale_price ?? ''}
                onChange={(e) =>
                  setEditingLook({
                    ...editingLook,
                    sale_price: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
              />
              <AdminInput
                label={editingIsShoe ? 'Material' : 'Fabric'}
                value={editingLook.fabric}
                onChange={(e) => setEditingLook({ ...editingLook, fabric: e.target.value })}
                placeholder={editingIsShoe ? 'Full-Grain Leather' : 'Raw Silk'}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-xs font-medium text-[#374151]">
                  Sizes
                  {editingLook.product_id ? (
                    <span className="ml-1.5 text-[10px] font-normal text-[#6B7280]">
                      (Synced from product details)
                    </span>
                  ) : null}
                </span>
              </div>
              {(() => {
                const hasClothingSizes = editingLook.sizes.some((s) => DRESS_SIZES.includes(String(s).toUpperCase()));
                const hasShoeSizes = editingLook.sizes.some((s) => SHOE_SIZES.includes(String(s)));
                const basePresets = hasClothingSizes && !hasShoeSizes
                  ? DRESS_SIZES
                  : hasShoeSizes && !hasClothingSizes
                    ? SHOE_SIZES
                    : editingIsShoe
                      ? SHOE_SIZES
                      : DRESS_SIZES;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {basePresets.map((sz) => {
                      const selected = editingLook.sizes.includes(sz);
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => {
                            const next = selected
                              ? editingLook.sizes.filter((s) => s !== sz)
                              : [...editingLook.sizes, sz];
                            setEditingLook({ ...editingLook, sizes: next });
                          }}
                          className={`min-h-[36px] min-w-[42px] rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                            selected
                              ? 'border-[#1F2937] bg-[#1F2937] text-white'
                              : 'border-[#E8E8E8] bg-white text-[#4B5563] hover:border-[#D1D5DB]'
                          }`}
                        >
                          {sz}
                        </button>
                      );
                    })}
                    {editingLook.sizes
                      .filter((sz) => !basePresets.includes(sz))
                      .map((sz) => (
                        <span
                          key={sz}
                      className="min-h-[36px] pl-2.5 pr-1 rounded-lg border border-[#1F2937] bg-[#1F2937] text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      <span>{sz}</span>
                      <button
                        type="button"
                        aria-label={`Remove size ${sz}`}
                        onClick={() =>
                          setEditingLook({
                            ...editingLook,
                            sizes: editingLook.sizes.filter((s) => s !== sz),
                          })
                        }
                        className="flex h-4 w-4 items-center justify-center rounded hover:bg-white/20 cursor-pointer"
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
                  className="min-h-[36px] px-2.5 rounded-lg border border-dashed border-[#9CA3AF] bg-[#F9FAFB] text-xs font-medium text-[#374151] hover:border-[#1F2937] hover:bg-white hover:text-[#1F2937] transition-colors cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Size</span>
                </button>
              </div>
                );
              })()}
              {Array.isArray(editingLook.colors) && editingLook.colors.length > 0 && (
                <div className="pt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[#6B7280] mr-1">Synced Colors:</span>
                  {editingLook.colors.map((c) => (
                    <span
                      key={c}
                      className="rounded-md border border-[#E8E8E8] bg-[#F7F7F8] px-2 py-0.5 text-[11px] text-[#374151]"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              )}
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
                          const merged = [...editingLook.sizes];
                          for (const tk of tokens) {
                            if (!merged.some((existing) => existing.toLowerCase() === tk.toLowerCase())) {
                              merged.push(tk);
                            }
                          }
                          setEditingLook({ ...editingLook, sizes: merged });
                          setCustomSizeInput('');
                          setShowCustomSizeInput(false);
                        }
                      } else if (e.key === 'Escape') {
                        setShowCustomSizeInput(false);
                        setCustomSizeInput('');
                      }
                    }}
                    placeholder={editingIsShoe ? 'e.g. 36, 37, 46' : 'e.g. 32, 34, Free Size (comma for multiple)'}
                    className="flex-1 min-w-[180px] min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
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
                      const merged = [...editingLook.sizes];
                      for (const tk of tokens) {
                        if (!merged.some((existing) => existing.toLowerCase() === tk.toLowerCase())) {
                          merged.push(tk);
                        }
                      }
                      setEditingLook({ ...editingLook, sizes: merged });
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
                    className="min-h-[34px] px-2 text-xs font-medium text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            <AdminTextarea
              label="Description"
              rows={2}
              value={editingLook.description}
              onChange={(e) => setEditingLook({ ...editingLook, description: e.target.value })}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E8E8E8]">
              <AdminButton type="button" variant="outline" onClick={() => setEditingLook(null)}>
                Cancel
              </AdminButton>
              <AdminButton type="submit" disabled={saving || lookUploading !== null}>
                <Check className="h-4 w-4" />
                <span>{saving ? 'Saving...' : 'Save Item'}</span>
              </AdminButton>
            </div>
          </form>
        )}
      </AdminModal>

      <AdminConfirmDialog
        open={Boolean(deletingItem)}
        title="Remove from Showcase?"
        message={`Remove "${deletingItem?.title}" from this showcase? If linked to a catalog product, the product itself stays in your store.`}
        confirmLabel="Remove"
        tone="danger"
        loading={deleting}
        onConfirm={handleDeleteLook}
        onCancel={() => setDeletingItem(null)}
      />
    </div>
  );
}
