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
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import { compressFileToWebP, inspectImageTransparency } from '../../utils/themeDefaults';
import type { AdminShowcaseItem, Product, ShowcaseDress } from '../../types/store';
import { CollectionShowcase } from '../storefront/CollectionShowcase';
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminConfirmDialog,
  AdminInput,
  AdminModal,
  AdminSectionHeader,
  AdminSwitch,
  AdminTextarea,
} from './AdminUI';

interface AdminShowcaseManagerProps {
  items: AdminShowcaseItem[];
  products: Product[];
  onRefresh: () => Promise<void>;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}

const STANDARD_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const MAX_ACTIVE_SHOWCASE = 15;

export function AdminShowcaseManager({
  items: serverItems,
  products,
  onRefresh,
  showToast,
}: AdminShowcaseManagerProps) {
  const [items, setItems] = useState<AdminShowcaseItem[]>(serverItems);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [limitError, setLimitError] = useState('');

  // Picker modal to add from existing products
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [addingProductId, setAddingProductId] = useState<number | null>(null);

  // Edit / Create custom showcase look modal
  const [editingLook, setEditingLook] = useState<AdminShowcaseItem | null>(null);
  const [lookUploading, setLookUploading] = useState<'side' | 'front' | 'back' | null>(null);
  const [sideTransparencyWarn, setSideTransparencyWarn] = useState(false);
  const [frontTransparencyWarn, setFrontTransparencyWarn] = useState(false);
  const [backTransparencyWarn, setBackTransparencyWarn] = useState(false);
  const sideInputRef = useRef<HTMLInputElement>(null);
  const frontInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);

  const [deletingItem, setDeletingItem] = useState<AdminShowcaseItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setItems(serverItems);
    setHasUnsavedChanges(false);
  }, [serverItems]);

  const activeItems = useMemo(() => items.filter((it) => Boolean(it.is_active)), [items]);
  const activeCount = activeItems.length;

  const previewDresses: ShowcaseDress[] = useMemo(
    () =>
      activeItems.map((it) => ({
        id: it.key || `show-${it.id}`,
        productId: it.product_id ?? null,
        name: it.title,
        sideImage: it.side_image || it.front_image,
        frontImage: it.front_image,
        backImage: it.back_image || it.front_image,
        price: Number(it.price || 0),
        salePrice:
          it.sale_price !== null && it.sale_price !== undefined && Number(it.sale_price) < Number(it.price)
            ? Number(it.sale_price)
            : null,
        fabric: it.fabric || 'Atelier Fabric',
        sizes: it.sizes?.length ? it.sizes : ['S', 'M', 'L'],
        description: it.description || '',
        isDefaultCenter: Boolean(it.is_center),
      })),
    [activeItems]
  );

  const previewCenterIndex = useMemo(() => {
    const idx = activeItems.findIndex((it) => Boolean(it.is_center));
    return idx >= 0 ? idx : Math.min(3, Math.max(0, activeItems.length - 1));
  }, [activeItems]);

  const markModified = (next: AdminShowcaseItem[]) => {
    setItems(next);
    setHasUnsavedChanges(true);
    setLimitError('');
  };

  const moveRow = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= items.length || fromIdx === toIdx) return;
    const copy = [...items];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    markModified(copy);
  };

  const toggleActive = (idx: number, nextActive: boolean) => {
    if (nextActive && !items[idx].is_active && activeCount >= MAX_ACTIVE_SHOWCASE) {
      const msg = `Maximum ${MAX_ACTIVE_SHOWCASE} active dresses allowed in Collection Showcase. Turn off another look first.`;
      setLimitError(msg);
      showToast(msg, 'error');
      return;
    }
    const copy = items.map((it, i) => {
      if (i !== idx) return it;
      return {
        ...it,
        is_active: nextActive ? 1 : 0,
        is_center: nextActive ? it.is_center : 0,
      };
    });
    const stillHasCenter = copy.some((it) => it.is_active === 1 && it.is_center === 1);
    if (!stillHasCenter) {
      const firstActIdx = copy.findIndex((it) => it.is_active === 1);
      if (firstActIdx >= 0) {
        copy[firstActIdx] = { ...copy[firstActIdx], is_center: 1 };
      }
    }
    markModified(copy);
  };

  const setDefaultCenter = (idx: number) => {
    const target = items[idx];
    if (!target.is_active && activeCount >= MAX_ACTIVE_SHOWCASE) {
      const msg = `Maximum ${MAX_ACTIVE_SHOWCASE} active dresses allowed. Disable one before activating this center look.`;
      setLimitError(msg);
      showToast(msg, 'error');
      return;
    }
    const copy = items.map((it, i) => ({
      ...it,
      is_active: i === idx ? 1 : it.is_active,
      is_center: i === idx ? 1 : 0,
    }));
    markModified(copy);
  };

  const handleSaveShowcase = async (overrideItems?: AdminShowcaseItem[]) => {
    const payloadItems = overrideItems ?? items;
    const countActive = payloadItems.filter((it) => Boolean(it.is_active)).length;
    if (countActive > MAX_ACTIVE_SHOWCASE) {
      const msg = `Maximum ${MAX_ACTIVE_SHOWCASE} active dresses allowed in Collection Showcase.`;
      setLimitError(msg);
      showToast(msg, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; items: AdminShowcaseItem[] }>('/api/admin/showcase', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ items: payloadItems }),
      });
      setItems(res.items || payloadItems);
      setHasUnsavedChanges(false);
      setLimitError('');
      showToast('Saved successfully', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Failed to save showcase changes', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddProduct = async (productId: number) => {
    if (activeCount >= MAX_ACTIVE_SHOWCASE) {
      showToast(`Maximum ${MAX_ACTIVE_SHOWCASE} active dresses reached. Turn off one before adding.`, 'error');
      return;
    }
    setAddingProductId(productId);
    try {
      const res = await apiFetch<{ ok: boolean; items: AdminShowcaseItem[] }>('/api/admin/showcase/add-product', {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify({ product_id: productId }),
      });
      setItems(res.items || []);
      setHasUnsavedChanges(false);
      setPickerOpen(false);
      showToast('Added product to Collection Showcase', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Could not add product to showcase', 'error');
    } finally {
      setAddingProductId(null);
    }
  };

  const handleUploadLookImage = async (file: File, viewSlot: 'side' | 'front' | 'back') => {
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
      const hasAlpha = canvasHasAlpha || Boolean(res.hasTransparency);
      const warn = !hasAlpha;
      if (viewSlot === 'side') setSideTransparencyWarn(warn);
      else if (viewSlot === 'front') setFrontTransparencyWarn(warn);
      else setBackTransparencyWarn(warn);

      const fieldName = viewSlot === 'side' ? 'side_image' : viewSlot === 'front' ? 'front_image' : 'back_image';
      setEditingLook((prev) =>
        prev
          ? {
              ...prev,
              [fieldName]: res.url,
            }
          : prev
      );
      const label = viewSlot === 'side' ? 'Side' : viewSlot === 'front' ? 'Front' : 'Back';
      showToast(`${label} image uploaded`, 'success');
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
      showToast('Dress name is required.', 'error');
      return;
    }
    if (!editingLook.front_image || !editingLook.back_image) {
      showToast('Both Front and Back images are required for the 3D turn.', 'error');
      return;
    }
    if (!Number.isFinite(Number(editingLook.price)) || Number(editingLook.price) <= 0) {
      showToast('Please enter a valid price greater than 0.', 'error');
      return;
    }

    const cleanLook: AdminShowcaseItem = { ...editingLook };

    const existsIdx = items.findIndex((it) => it.id === cleanLook.id && cleanLook.id > 0);
    let nextList: AdminShowcaseItem[];
    if (existsIdx >= 0) {
      nextList = items.map((it, idx) => (idx === existsIdx ? cleanLook : it));
    } else {
      if (cleanLook.is_active && activeCount >= MAX_ACTIVE_SHOWCASE) {
        showToast(`Maximum ${MAX_ACTIVE_SHOWCASE} active dresses allowed.`, 'error');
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
      showToast('Removed dress from showcase', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to delete showcase item', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const alreadyLinkedProductIds = useMemo(
    () => new Set(items.map((it) => it.product_id).filter((id): id is number => Boolean(id))),
    [items]
  );

  const availableProducts = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (p.deleted_at) return false;
      if (alreadyLinkedProductIds.has(p.id)) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.product_type.toLowerCase().includes(q) ||
        (p.fabric || '').toLowerCase().includes(q)
      );
    });
  }, [products, alreadyLinkedProductIds, pickerQuery]);

  return (
    <div className="space-y-6 admin-fade-in">
      <AdminSectionHeader
        eyebrow="Interactive Boutique Rail"
        title="Collection Showcase"
        subtitle={`Arrange hanging dresses, choose your default center piece, and toggle visibility (${activeCount}/${MAX_ACTIVE_SHOWCASE} active).`}
        actions={
          <>
            <AdminButton variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Add Store Product</span>
            </AdminButton>
            <AdminButton
              variant="outline"
              size="sm"
              onClick={() => {
                setSideTransparencyWarn(false);
                setFrontTransparencyWarn(false);
                setBackTransparencyWarn(false);
                setEditingLook({
                  id: 0,
                  key: `custom-${Date.now()}`,
                  product_id: null,
                  title: '',
                  side_image: '',
                  front_image: '',
                  back_image: '',
                  price: 0,
                  sale_price: null,
                  fabric: '',
                  sizes: ['S', 'M', 'L'],
                  description: '',
                  is_active: activeCount < MAX_ACTIVE_SHOWCASE ? 1 : 0,
                  is_center: activeCount === 0 ? 1 : 0,
                  sort_order: items.length,
                });
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Custom Look</span>
            </AdminButton>
            <AdminButton
              size="sm"
              disabled={saving || !hasUnsavedChanges}
              onClick={() => handleSaveShowcase()}
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : hasUnsavedChanges ? 'Save Changes' : 'Saved'}</span>
            </AdminButton>
          </>
        }
      />

      {/* Active capacity & feedback banner */}
      {limitError && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs sm:text-sm text-[#DC2626]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{limitError}</span>
        </div>
      )}

      {hasUnsavedChanges && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] px-4 py-3 text-xs text-[#1F2937]">
          <span className="font-medium">You have unsaved order, center dress, or visibility changes.</span>
          <AdminButton size="sm" onClick={() => handleSaveShowcase()} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving...' : 'Save Showcase Order'}</span>
          </AdminButton>
        </div>
      )}

      {/* Status Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <AdminCard className="p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">Active on Rail</p>
          <p className="text-xl font-semibold text-[#1F2937] mt-1 tabular-nums">
            {activeCount} <span className="text-xs font-normal text-[#6B7280]">/ {MAX_ACTIVE_SHOWCASE} max</span>
          </p>
        </AdminCard>
        <AdminCard className="p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">Total Saved Looks</p>
          <p className="text-xl font-semibold text-[#1F2937] mt-1 tabular-nums">{items.length}</p>
        </AdminCard>
        <AdminCard className="p-4 col-span-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">Default Center Piece</p>
          <p className="text-sm font-semibold text-[#1F2937] mt-1.5 truncate">
            {activeItems[previewCenterIndex]?.title || 'First active dress'}
          </p>
        </AdminCard>
      </div>

      {/* Main List of Showcase Dresses */}
      <AdminCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E8] px-5 py-3.5 bg-[#F7F7F8]">
          <div>
            <h3 className="text-sm font-semibold text-[#1F2937]">Showcase Lineup</h3>
            <p className="text-xs text-[#6B7280]">Drag rows on desktop or tap arrows on mobile to reorder the line.</p>
          </div>
          <AdminBadge tone="neutral">
            {activeCount} / {MAX_ACTIVE_SHOWCASE} active
          </AdminBadge>
        </div>

        {items.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#1F2937]">No dresses in Collection Showcase yet.</p>
            <p className="text-xs text-[#6B7280]">Add dresses from your catalog or upload a custom atelier look.</p>
            <AdminButton size="sm" onClick={() => setPickerOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Add Store Product</span>
            </AdminButton>
          </div>
        ) : (
          <div className="divide-y divide-[#E8E8E8]">
            {items.map((item, idx) => {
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
                    if (dragIndex !== null && dragIndex !== idx) {
                      moveRow(dragIndex, idx);
                    }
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
                      <div className="h-14 w-11 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 flex items-center justify-center overflow-hidden">
                        {item.front_image.startsWith('svg:') ? (
                          <span className="text-[10px] font-medium text-[#6B7280]">Front</span>
                        ) : (
                          <img src={item.front_image} alt={`${item.title} front`} className="h-full w-full object-contain" />
                        )}
                      </div>
                      <div className="h-14 w-11 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 flex items-center justify-center overflow-hidden">
                        {item.back_image.startsWith('svg:') ? (
                          <span className="text-[10px] font-medium text-[#6B7280]">Back</span>
                        ) : (
                          <img src={item.back_image} alt={`${item.title} back`} className="h-full w-full object-contain" />
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm text-[#1F2937] truncate">{item.title}</h4>
                        {isCenter && <AdminBadge tone="dark">Default Center</AdminBadge>}
                        {item.product_id && <AdminBadge tone="neutral">Catalog Linked</AdminBadge>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] tabular-nums">
                        <span className="font-medium text-[#1F2937]">
                          {formatMoney(hasSale ? Number(item.sale_price) : Number(item.price), 'PKR')}
                        </span>
                        {hasSale && (
                          <span className="line-through">{formatMoney(Number(item.price), 'PKR')}</span>
                        )}
                        {item.fabric && <span>· {item.fabric}</span>}
                        {item.sizes?.length > 0 && <span>· Sizes: {item.sizes.join(', ')}</span>}
                      </div>
                    </div>
                  </div>

                  {/* Controls */}
                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5 pt-2 md:pt-0 border-t md:border-t-0 border-[#E8E8E8]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveRow(idx, idx - 1)}
                        aria-label="Move up"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F3F4F6] disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveRow(idx, idx + 1)}
                        aria-label="Move down"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F3F4F6] disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <AdminButton
                      size="sm"
                      variant={isCenter ? 'primary' : 'outline'}
                      onClick={() => setDefaultCenter(idx)}
                      title="Set as default center dress"
                    >
                      <Star className={`h-3.5 w-3.5 ${isCenter ? 'fill-white' : ''}`} />
                      <span>{isCenter ? 'Center' : 'Set Center'}</span>
                    </AdminButton>

                    <div className="flex items-center gap-2 px-2">
                      <AdminSwitch
                        checked={isActive}
                        onChange={(next) => toggleActive(idx, next)}
                        label={`Toggle ${item.title} active in showcase`}
                      />
                      <span className="text-xs text-[#4B5563] w-11">{isActive ? 'Shown' : 'Hidden'}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <AdminButton
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSideTransparencyWarn(false);
                          setFrontTransparencyWarn(false);
                          setBackTransparencyWarn(false);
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

      {/* LIVE STOREFRONT MINI-PREVIEW */}
      <AdminCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E8] px-5 py-4 bg-[#F7F7F8]">
          <div>
            <h3 className="text-sm font-semibold text-[#1F2937]">Live Storefront Showcase Preview</h3>
            <p className="text-xs text-[#6B7280]">
              Preview your exact hanging rail lineup on Desktop or Mobile. Tap any dress to test center sliding and 3D turn.
            </p>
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

        <div className="bg-[#F3F4F6] p-3 sm:p-6 flex justify-center overflow-x-auto">
          {previewDresses.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#6B7280]">
              Enable at least one showcase dress above to see the live storefront preview.
            </div>
          ) : (
            <div
              className={`w-full rounded-xl border border-[#E8E8E8] bg-[#FAFAF8] overflow-hidden shadow-sm transition-all duration-300 ${
                previewDevice === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
              }`}
            >
              <CollectionShowcase
                dresses={previewDresses}
                defaultCenterIndex={previewCenterIndex}
                previewMode
                embedded
              />
            </div>
          )}
        </div>
      </AdminCard>

      {/* PICK PRODUCT FROM CATALOG MODAL */}
      <AdminModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Add Dress from Catalog"
        subtitle="Select an existing product from your catalog to hang on the Collection Showcase rail."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9CA3AF]" />
            <input
              type="search"
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Search products by name, category, or fabric..."
              className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white pl-9 pr-3 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
            />
          </div>

          {availableProducts.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#6B7280]">
              All matching products are already in the showcase or none match your search.
            </p>
          ) : (
            <div className="divide-y divide-[#E8E8E8] max-h-80 overflow-y-auto border border-[#E8E8E8] rounded-xl">
              {availableProducts.map((p) => {
                const price = Number(p.variants[0]?.price || 0);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 p-3 hover:bg-[#F7F7F8]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-12 w-10 shrink-0 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] overflow-hidden flex items-center justify-center">
                        {p.images[0]?.url ? (
                          <img src={p.images[0].url} alt={p.title} className="h-full w-full object-contain" />
                        ) : (
                          <span className="text-[10px] text-[#6B7280]">No img</span>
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

      {/* EDIT OR CREATE CUSTOM LOOK MODAL */}
      <AdminModal
        open={Boolean(editingLook)}
        onClose={() => setEditingLook(null)}
        title={editingLook?.id ? `Edit Showcase Look — ${editingLook.title}` : 'Add Custom Showcase Look'}
        subtitle="Upload transparent PNG/WebP cutouts (with wooden hanger + top hook) for Side, Front, and Back views."
        maxWidth="max-w-3xl"
      >
        {editingLook && (
          <form onSubmit={handleSaveLookModal} className="space-y-5">
            <AdminInput
              label="Dress Name *"
              required
              value={editingLook.title}
              onChange={(e) => setEditingLook({ ...editingLook, title: e.target.value })}
              placeholder="e.g. Zardozi Champagne Raw Silk Kurta"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* SIDE VIEW */}
              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1F2937]">SIDE Image</span>
                  {editingLook.side_image && <AdminBadge tone="success">Ready</AdminBadge>}
                </div>
                <div className="h-44 w-full rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-2">
                  {editingLook.side_image ? (
                    <img src={editingLook.side_image} alt="Side" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-xs text-[#6B7280] text-center px-2">Upload transparent PNG/WebP</span>
                  )}
                </div>
                <p className="text-[11px] text-[#6B7280]">Upload transparent PNG/WebP</p>
                {sideTransparencyWarn && (
                  <p className="rounded-lg border border-[#E8E8E8] bg-white px-2.5 py-2 text-[11px] text-[#4B5563]">
                    This image has no transparent background; transparent PNG/WebP recommended.
                  </p>
                )}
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
                  <span>{lookUploading === 'side' ? 'Uploading...' : 'Upload Side Photo'}</span>
                </AdminButton>
              </div>

              {/* FRONT VIEW */}
              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1F2937]">FRONT Image *</span>
                  {editingLook.front_image && <AdminBadge tone="success">Ready</AdminBadge>}
                </div>
                <div className="h-44 w-full rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-2">
                  {editingLook.front_image ? (
                    <img src={editingLook.front_image} alt="Front" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-xs text-[#6B7280] text-center px-2">Upload transparent PNG/WebP</span>
                  )}
                </div>
                <p className="text-[11px] text-[#6B7280]">Upload transparent PNG/WebP</p>
                {frontTransparencyWarn && (
                  <p className="rounded-lg border border-[#E8E8E8] bg-white px-2.5 py-2 text-[11px] text-[#4B5563]">
                    This image has no transparent background; transparent PNG/WebP recommended.
                  </p>
                )}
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
                  <span>{lookUploading === 'front' ? 'Uploading...' : 'Upload Front Photo'}</span>
                </AdminButton>
              </div>

              {/* BACK VIEW */}
              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1F2937]">BACK Image *</span>
                  {editingLook.back_image && <AdminBadge tone="success">Ready</AdminBadge>}
                </div>
                <div className="h-44 w-full rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-2">
                  {editingLook.back_image ? (
                    <img src={editingLook.back_image} alt="Back" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-xs text-[#6B7280] text-center px-2">Upload transparent PNG/WebP</span>
                  )}
                </div>
                <p className="text-[11px] text-[#6B7280]">Upload transparent PNG/WebP</p>
                {backTransparencyWarn && (
                  <p className="rounded-lg border border-[#E8E8E8] bg-white px-2.5 py-2 text-[11px] text-[#4B5563]">
                    This image has no transparent background; transparent PNG/WebP recommended.
                  </p>
                )}
                <input
                  ref={backInputRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleUploadLookImage(f, 'back');
                  }}
                />
                <AdminButton
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={lookUploading !== null}
                  onClick={() => backInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{lookUploading === 'back' ? 'Uploading...' : 'Upload Back Photo'}</span>
                </AdminButton>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                placeholder="Only if on discount"
              />
              <AdminInput
                label="Fabric"
                value={editingLook.fabric}
                onChange={(e) => setEditingLook({ ...editingLook, fabric: e.target.value })}
                placeholder="e.g. Pure Mulberry Raw Silk"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#374151]">Sizes</span>
              <div className="flex flex-wrap gap-2">
                {STANDARD_SIZES.map((sz) => {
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
                      className={`min-h-[38px] min-w-[46px] rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1F2937] bg-[#1F2937] text-white'
                          : 'border-[#E8E8E8] bg-white text-[#4B5563] hover:border-[#D1D5DB]'
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>

            <AdminTextarea
              label="Description"
              rows={3}
              value={editingLook.description}
              onChange={(e) => setEditingLook({ ...editingLook, description: e.target.value })}
            />

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E8E8E8]">
              <AdminButton type="button" variant="outline" onClick={() => setEditingLook(null)}>
                Cancel
              </AdminButton>
              <AdminButton type="submit" disabled={saving || lookUploading !== null}>
                <Check className="h-4 w-4" />
                <span>{saving ? 'Saving...' : 'Save Showcase Look'}</span>
              </AdminButton>
            </div>
          </form>
        )}
      </AdminModal>

      <AdminConfirmDialog
        open={Boolean(deletingItem)}
        title="Remove from Collection Showcase?"
        message={`Remove "${deletingItem?.title}" from the Collection Showcase rail? If linked to a catalog product, the product itself stays in your store.`}
        confirmLabel="Remove"
        tone="danger"
        loading={deleting}
        onConfirm={handleDeleteLook}
        onCancel={() => setDeletingItem(null)}
      />
    </div>
  );
}
