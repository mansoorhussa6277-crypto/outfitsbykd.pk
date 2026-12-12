import React, { useState } from 'react';
import { Check, Edit3, Plus, Tag, Trash2, X } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import type { AdminCategory } from '../../types/store';
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminConfirmDialog,
  AdminSectionHeader,
} from './AdminUI';

interface AdminCategoriesManagerProps {
  categories: AdminCategory[];
  onRefresh: () => Promise<void>;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}

export function AdminCategoriesManager({
  categories,
  onRefresh,
  showToast,
}: AdminCategoriesManagerProps) {
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteCat, setDeleteCat] = useState<AdminCategory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setAdding(true);
    try {
      await apiFetch('/api/admin/categories', {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify({ name: trimmed }),
      });
      setNewName('');
      showToast(`Added category "${trimmed}"`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to add category', 'error');
    } finally {
      setAdding(false);
    }
  };

  const handleSaveRename = async (id: number) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    try {
      await apiFetch(`/api/admin/categories/${id}`, {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ name: trimmed }),
      });
      setEditingId(null);
      showToast('Category renamed successfully', 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to rename category', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteCat) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/categories/${deleteCat.id}`, {
        method: 'DELETE',
        authScope: 'admin',
      });
      showToast(`Removed category "${deleteCat.name}"`, 'success');
      setDeleteCat(null);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to delete category', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 admin-fade-in">
      <AdminSectionHeader
        eyebrow="Organization"
        title="Categories"
        subtitle="Add, rename, or remove product categories used across your store and Products form."
      />

      {/* Add Category Bar */}
      <AdminCard className="p-5">
        <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1 space-y-1.5">
            <label className="block text-xs font-medium text-[#374151]">New Category Name</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Formal Edit, Outerwear, Accessories"
              className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-3.5 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
            />
          </div>
          <AdminButton type="submit" disabled={adding || !newName.trim()}>
            <Plus className="h-4 w-4" />
            <span>{adding ? 'Adding...' : 'Add Category'}</span>
          </AdminButton>
        </form>
      </AdminCard>

      {/* Categories Grid matching Collections reference spacing */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {categories.map((cat) => {
          const isEditing = editingId === cat.id;
          return (
            <AdminCard key={cat.id} hoverable className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] text-[#1F2937]">
                    <Tag className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveRename(cat.id);
                          }
                        }}
                        autoFocus
                        className="w-full min-h-[36px] rounded-lg border border-[#1F2937] bg-white px-2.5 text-sm font-medium text-[#1F2937] focus:outline-none"
                      />
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold text-base text-[#1F2937] truncate">{cat.name}</h3>
                          {cat.is_default === 1 && <AdminBadge tone="neutral">Default</AdminBadge>}
                        </div>
                        <p className="text-xs font-mono text-[#6B7280] mt-0.5">/{cat.slug}</p>
                      </>
                    )}
                  </div>
                </div>
                <AdminBadge tone="neutral">{cat.product_count ?? 0} products</AdminBadge>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8E8E8]">
                {isEditing ? (
                  <>
                    <AdminButton
                      size="sm"
                      variant="outline"
                      onClick={() => setEditingId(null)}
                      disabled={savingEdit}
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Cancel</span>
                    </AdminButton>
                    <AdminButton
                      size="sm"
                      onClick={() => handleSaveRename(cat.id)}
                      disabled={savingEdit || !editingName.trim()}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </AdminButton>
                  </>
                ) : (
                  <>
                    <AdminButton
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditingName(cat.name);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Rename</span>
                    </AdminButton>
                    <AdminButton
                      size="sm"
                      variant="danger"
                      onClick={() => setDeleteCat(cat)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </AdminButton>
                  </>
                )}
              </div>
            </AdminCard>
          );
        })}
      </div>

      <AdminConfirmDialog
        open={Boolean(deleteCat)}
        title="Delete Category?"
        message={`Remove category "${deleteCat?.name}"? Existing products in this category will remain intact in your catalog.`}
        confirmLabel="Delete Category"
        cancelLabel="Cancel"
        tone="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteCat(null)}
      />
    </div>
  );
}
