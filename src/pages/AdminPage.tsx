import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  MessageSquare,
  Package,
  Palette,
  Percent,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  Type,
  Upload,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { supabase } from '../lib/supabase';
import { apiFetch, setAdminMemoryToken } from '../utils/api';
import { formatMoney } from '../utils/format';
import { getPaymentStatusMeta } from '../utils/paymentHelpers';
import { RETURN_DAYS } from '../utils/returnPolicy';
import { compressFileToWebP } from '../utils/themeDefaults';
import type {
  AdminCategory,
  AdminShowcaseItem,
  Order,
  Product,
  Review,
  ShippingZone,
  ShowcaseConfig,
  StaffUser,
} from '../types/store';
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
} from '../components/admin/AdminUI';
import { getOrderStatusBadgeMeta } from '../components/admin/adminOrderUtils';
import { AdminProductsManager } from '../components/admin/AdminProductsManager';
import { AdminShowcaseManager } from '../components/admin/AdminShowcaseManager';
import { AdminCategoriesManager } from '../components/admin/AdminCategoriesManager';
import { AdminOrdersManager } from '../components/admin/AdminOrdersManager';
import { ThemeCustomizer } from '../components/admin/ThemeCustomizer';
import { AiWebsiteEditor } from '../components/admin/AiWebsiteEditor';

class AdminTabErrorBoundary extends React.Component<
  { tabKey: string; onReset?: () => void; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { tabKey: string; onReset?: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected error in this section.' };
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(error: Error) {
    console.error('Admin tab render error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-[#991B1B]">Unable to display this section</p>
          <p className="text-xs text-[#7F1D1D] break-words">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              this.props.onReset?.();
            }}
            className="rounded-lg border border-[#1F2937] bg-[#1F2937] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer"
          >
            Reload Section
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type AdminTab =
  | 'dashboard'
  | 'products'
  | 'showcase'
  | 'categories'
  | 'orders'
  | 'hero'
  | 'settings'
  | 'payments'
  | 'inventory'
  | 'collections'
  | 'customers'
  | 'discounts'
  | 'reviews'
  | 'marketing'
  | 'typography'
  | 'theme'
  | 'ai-editor';

const ADMIN_TAB_SET = new Set<AdminTab>([
  'dashboard',
  'products',
  'showcase',
  'categories',
  'orders',
  'hero',
  'settings',
  'payments',
  'inventory',
  'collections',
  'customers',
  'discounts',
  'reviews',
  'marketing',
  'typography',
  'theme',
  'ai-editor',
]);

function parseAdminTabFromPath(rawPath: string): AdminTab {
  const pathname = (String(rawPath || '').split('?')[0] || '').replace(/\/+$/, '');
  if (!pathname.startsWith('/admin/')) return 'dashboard';
  const seg = pathname.slice('/admin/'.length).split('/')[0].toLowerCase() as AdminTab;
  return ADMIN_TAB_SET.has(seg) ? seg : 'dashboard';
}

function getAdminTabPath(tab: AdminTab): string {
  return `/admin/${tab}`;
}

interface AdminToastItem {
  id: number;
  message: string;
  tone: 'neutral' | 'success' | 'error';
}

function PanelSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-16 rounded-xl bg-white border border-[#E8E8E8]" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-xl bg-white border border-[#E8E8E8]" />
        ))}
      </div>
      <div className="h-72 rounded-xl bg-white border border-[#E8E8E8]" />
    </div>
  );
}

export function AdminPage() {
  const { settings, routePath, navigate, refreshBootstrap } = useStore();
  const [authLoading, setAuthLoading] = useState(true);
  const [needsClaim, setNeedsClaim] = useState(false);
  const [envPasscodeSet, setEnvPasscodeSet] = useState(false);
  const [supabaseReady, setSupabaseReady] = useState<boolean | null>(null);
  const [dbUrlReady, setDbUrlReady] = useState<boolean>(true);
  const [dbKeyReady, setDbKeyReady] = useState<boolean>(true);
  const [forceLoginMode, setForceLoginMode] = useState(false);
  const [staff, setStaff] = useState<StaffUser | null>(null);

  // Auth form
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Navigation & Topbar (synced with /admin/<tab> URL so hard refresh keeps the same page)
  const [tab, setTab] = useState<AdminTab>(() =>
    typeof window !== 'undefined' ? parseAdminTabFromPath(window.location.pathname) : 'dashboard'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [topbarSearch, setTopbarSearch] = useState('');
  const [dateRange, setDateRange] = useState<'today' | '7d' | '30d' | 'all'>('today');
  const mainScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const nextFromUrl = parseAdminTabFromPath(routePath);
    setTab((curr) => (curr === nextFromUrl ? curr : nextFromUrl));
  }, [routePath]);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [tab]);

  // Toast stack
  const [toasts, setToasts] = useState<AdminToastItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [tabError, setTabError] = useState<string | null>(null);
  const toastIdRef = useRef(1);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  const copyText = useCallback(async (text: string, key: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      // Clipboard API blocked; text remains selectable
    }
  }, []);
  const showToast = useCallback((message: string, tone: 'neutral' | 'success' | 'error' = 'neutral') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    const duration = tone === 'error' ? 5000 : 3400;
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  // Module Data
  const [dashData, setDashData] = useState<any>(null);
  const [savingNavyTheme, setSavingNavyTheme] = useState(false);
  const [navyThemeNotice, setNavyThemeNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [showcaseItems, setShowcaseItems] = useState<AdminShowcaseItem[]>([]);
  const [showcaseConfig, setShowcaseConfig] = useState<ShowcaseConfig | undefined>(undefined);
  const [rotateNameModalOpen, setRotateNameModalOpen] = useState(false);
  const [rotateNameDraft, setRotateNameDraft] = useState({
    rotateEyebrow: 'Outfits By KD · Hoodie Studio',
    rotateHeading: 'The Collection.',
    rotateSubtitle: 'Tap any card — it rotates to the front.',
  });
  const [savingRotateConfig, setSavingRotateConfig] = useState(false);

  const [orders, setOrders] = useState<Order[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('');
  const [returnsList, setReturnsList] = useState<any[]>([]);
  const [dashboardOrderToOpen, setDashboardOrderToOpen] = useState<Order | null>(null);

  const [pendingPayments, setPendingPayments] = useState<Order[]>([]);
  const [pendingCounts, setPendingCounts] = useState<{ awaitingVerification: number; pending: number; failed: number }>({
    awaitingVerification: 0,
    pending: 0,
    failed: 0,
  });
  const [approvingOrder, setApprovingOrder] = useState<Order | null>(null);
  const [rejectingOrder, setRejectingOrder] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [verifyingPaymentAction, setVerifyingPaymentAction] = useState(false);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);

  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [inventoryDrafts, setInventoryDrafts] = useState<Record<number, string>>({});
  const [adjustingVariantId, setAdjustingVariantId] = useState<number | null>(null);
  const [orphanInventoryCount, setOrphanInventoryCount] = useState(0);
  const [cleaningOrphans, setCleaningOrphans] = useState(false);
  const [stockHistory, setStockHistory] = useState<any[]>([]);
  const [collectionsList, setCollectionsList] = useState<any[]>([]);
  const [editingCollection, setEditingCollection] = useState<any | null>(null);
  const [deletingCollection, setDeletingCollection] = useState<any | null>(null);
  const [deletingCollectionBusy, setDeletingCollectionBusy] = useState(false);
  const [uploadingCollectionPhoto, setUploadingCollectionPhoto] = useState(false);

  const [customersList, setCustomersList] = useState<any[]>([]);
  const [customerSegment, setCustomerSegment] = useState<'all' | 'vip' | 'repeat' | 'new'>('all');

  const [discounts, setDiscounts] = useState<any[]>([]);
  const [deletingDiscount, setDeletingDiscount] = useState<any | null>(null);
  const [deletingDiscountBusy, setDeletingDiscountBusy] = useState(false);
  const [deletingGiftCard, setDeletingGiftCard] = useState<any | null>(null);
  const [deletingGiftCardBusy, setDeletingGiftCardBusy] = useState(false);
  const [giftCards, setGiftCards] = useState<any[]>([]);
  const [newDiscount, setNewDiscount] = useState({ code: '', type: 'percentage', value: 15, min_order: 3000, usage_limit: 1 });
  const [newGiftBalance, setNewGiftBalance] = useState(5000);

  const [reviewsList, setReviewsList] = useState<Review[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);
  const [marketingData, setMarketingData] = useState<any>(null);
  const [contentData, setContentData] = useState<any>(null);
  const [settingsData, setSettingsData] = useState<any>(null);

  const [adminProfile, setAdminProfile] = useState({ name: '', email: '', new_password: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingFooterLogo, setUploadingFooterLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const footerLogoInputRef = useRef<HTMLInputElement>(null);

  const [newZone, setNewZone] = useState({
    city: '',
    province: 'Punjab',
    base_rate: 250,
    rate_per_kg: 60,
    free_shipping_above: 5000,
    estimated_days: '2-3 business days',
  });
  const [newStaff, setNewStaff] = useState({
    name: '',
    email: '',
    password: '',
    role: 'manager' as 'owner' | 'manager' | 'staff',
  });
  const [addingStaff, setAddingStaff] = useState(false);
  const [staffFormError, setStaffFormError] = useState<string | null>(null);
  const [updatingStaffId, setUpdatingStaffId] = useState<number | null>(null);
  const [deletingStaff, setDeletingStaff] = useState<StaffUser | null>(null);
  const [deletingStaffBusy, setDeletingStaffBusy] = useState(false);
  const [confirmClearDemoOpen, setConfirmClearDemoOpen] = useState(false);
  const [clearingDemoOrders, setClearingDemoOrders] = useState(false);

  const uploadDataUrl = async (
    dataUrl: string,
    category: 'product' | 'hero' | 'general' | 'logo' = 'product'
  ): Promise<string> => {
    const uploaded = await apiFetch<{ url: string }>('/api/admin/upload', {
      method: 'POST',
      authScope: 'admin',
      body: JSON.stringify({ dataUrl, category }),
    });
    return uploaded.url;
  };

  const uploadGalleryPhoto = async (
    file: File,
    opts?: { maxWidth?: number; maxHeight?: number; maxBytes?: number; category?: 'product' | 'hero' | 'general' | 'logo' }
  ): Promise<string> => {
    if (!file.type.startsWith('image/')) {
      throw new Error('Please select a valid image file.');
    }
    const category = opts?.category ?? 'general';
    const maxBytes = opts?.maxBytes ?? (category === 'hero' ? 200 * 1024 : category === 'logo' ? 120 * 1024 : 100 * 1024);
    const compressed = await compressFileToWebP(file, {
      maxWidth: opts?.maxWidth ?? (category === 'hero' ? 1920 : category === 'logo' ? 640 : 1200),
      maxHeight: opts?.maxHeight ?? (category === 'hero' ? 1080 : category === 'logo' ? 320 : 1600),
      maxBytes,
    });
    return uploadDataUrl(compressed.dataUrl, category);
  };

  const checkAuth = useCallback(async () => {
    try {
      const res = await apiFetch<any>('/api/admin/auth/status', { authScope: 'admin' });
      setNeedsClaim(Boolean(res.needsClaim));
      setEnvPasscodeSet(Boolean(res.envPasscodeSet));
      setSupabaseReady(typeof res.supabaseConfigured === 'boolean' ? res.supabaseConfigured : true);
      if (typeof res.databaseUrlReady === 'boolean') setDbUrlReady(res.databaseUrlReady);
      if (typeof res.databaseKeyReady === 'boolean') setDbKeyReady(res.databaseKeyReady);
      if (res.authenticated && res.staff) {
        setStaff(res.staff);
        setAdminProfile({ name: res.staff.name || '', email: res.staff.email || '', new_password: '' });
      } else {
        setStaff(null);
      }
    } catch {
      setStaff(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loadTab = useCallback(async () => {
    if (!staff) return;
    setTabError(null);
    try {
      if (tab === 'dashboard') {
        setDashData(await apiFetch(`/api/admin/dashboard?range=${dateRange}`, { authScope: 'admin' }));
      } else if (tab === 'products') {
        const [pRes, cRes] = await Promise.all([
          apiFetch<any>('/api/admin/products', { authScope: 'admin' }),
          apiFetch<any>('/api/admin/categories', { authScope: 'admin' }),
        ]);
        setProducts(pRes.products || []);
        setCategories(cRes.categories || []);
      } else if (tab === 'showcase') {
        const [sRes, pRes, cRes] = await Promise.all([
          apiFetch<any>('/api/admin/showcase', { authScope: 'admin' }),
          apiFetch<any>('/api/admin/products', { authScope: 'admin' }),
          apiFetch<any>('/api/admin/collections', { authScope: 'admin' }),
        ]);
        setShowcaseItems(sRes.items || []);
        if (sRes.config) setShowcaseConfig(sRes.config);
        setProducts(pRes.products || []);
        setCollectionsList(cRes.collections || []);
      } else if (tab === 'categories') {
        const cRes = await apiFetch<any>('/api/admin/categories', { authScope: 'admin' });
        setCategories(cRes.categories || []);
      } else if (tab === 'orders') {
        const [oRes, rRes] = await Promise.all([
          apiFetch<any>(`/api/admin/orders?q=${encodeURIComponent(orderSearch)}&status=${orderStatusFilter}`, {
            authScope: 'admin',
          }),
          apiFetch<any>('/api/admin/returns', { authScope: 'admin' }),
        ]);
        setOrders(oRes.orders || []);
        setReturnsList(rRes.returns || []);
      } else if (tab === 'hero' || tab === 'theme' || tab === 'typography') {
        setContentData(await apiFetch('/api/admin/content', { authScope: 'admin' }));
      } else if (tab === 'settings') {
        const [setRes, scRes] = await Promise.all([
          apiFetch<any>('/api/admin/settings', { authScope: 'admin' }),
          apiFetch<{ items?: AdminShowcaseItem[]; config?: ShowcaseConfig }>('/api/admin/showcase', {
            authScope: 'admin',
          }).catch(() => ({ config: undefined })),
        ]);
        setSettingsData(setRes);
        if (scRes?.config) setShowcaseConfig(scRes.config);
      } else if (tab === 'payments') {
        const res = await apiFetch<{ orders: Order[]; counts: { awaitingVerification: number; pending: number; failed: number } }>(
          '/api/admin/payments/pending',
          { authScope: 'admin' }
        );
        setPendingPayments(res.orders || []);
        setPendingCounts(res.counts || { awaitingVerification: 0, pending: 0, failed: 0 });
      } else if (tab === 'inventory') {
        const res = await apiFetch<any>('/api/admin/inventory', { authScope: 'admin' });
        const items = res.items || [];
        setInventoryItems(items);
        setStockHistory(res.history || []);
        setOrphanInventoryCount(Number(res.orphanCount || 0));
        const drafts: Record<number, string> = {};
        for (const it of items) {
          drafts[it.id] = String(it.stock_quantity ?? 0);
        }
        setInventoryDrafts(drafts);
      } else if (tab === 'collections') {
        const [cRes, pRes] = await Promise.all([
          apiFetch<any>('/api/admin/collections', { authScope: 'admin' }),
          apiFetch<any>('/api/admin/products', { authScope: 'admin' }),
        ]);
        setCollectionsList(cRes.collections || []);
        setProducts(pRes.products || []);
      } else if (tab === 'customers') {
        const res = await apiFetch<any>('/api/admin/customers', { authScope: 'admin' });
        setCustomersList(res.customers || []);
      } else if (tab === 'discounts') {
        const [dRes, gRes] = await Promise.all([
          apiFetch<any>('/api/admin/discounts', { authScope: 'admin' }),
          apiFetch<any>('/api/admin/gift-cards', { authScope: 'admin' }),
        ]);
        setDiscounts(dRes.discounts || []);
        setGiftCards(gRes.giftCards || []);
      } else if (tab === 'reviews') {
        const res = await apiFetch<any>('/api/admin/reviews', { authScope: 'admin' });
        setReviewsList(res.reviews || []);
      } else if (tab === 'marketing') {
        setMarketingData(await apiFetch('/api/admin/marketing', { authScope: 'admin' }));
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to load admin data';
      if (String(msg).toLowerCase().includes('authentication')) {
        setAdminMemoryToken(null);
        setStaff(null);
      }
      setTabError(msg);
      showToast(msg, 'error');
    }
  }, [staff, tab, dateRange, orderSearch, orderStatusFilter, showToast]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/admin/auth/logout', { method: 'POST', authScope: 'admin' });
    } catch {
      // ignore logout error
    }
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    try {
      window.sessionStorage.removeItem('obkd_ai_session_messages');
      window.sessionStorage.removeItem('obkd_ai_session_history');
    } catch {
      // ignore storage errors
    }
    setAdminMemoryToken(null);
    setStaff(null);
  };

  const isClaimMode = needsClaim && !forceLoginMode;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const endpoint = isClaimMode ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const body = isClaimMode
        ? { name: authName.trim(), email: authEmail.trim(), password: authPassword }
        : { email: authEmail.trim(), password: authPassword };
      const res = await apiFetch<{
        token: string;
        staff: StaffUser;
        supabaseSession?: { access_token: string; refresh_token: string } | null;
      }>(endpoint, {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify(body),
      });
      if (res.supabaseSession && supabase) {
        await supabase.auth.setSession(res.supabaseSession).catch(() => {});
      }
      setAdminMemoryToken(res.token);
      setStaff(res.staff);
      setAdminProfile({ name: res.staff.name || '', email: res.staff.email || '', new_password: '' });
      setNeedsClaim(false);
      setForceLoginMode(false);
      setAuthPassword('');
      showToast(isClaimMode ? 'Owner account configured — welcome!' : 'Signed in successfully', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Unable to sign in.';
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setAuthSubmitting(false);
    }
  };

  // Loading auth state — clean white/light grey skeleton
  if (authLoading) {
    return (
      <div className="admin-theme min-h-screen flex bg-[#F7F7F8] text-[#1F2937]">
        <aside className="w-64 shrink-0 border-r border-[#E8E8E8] bg-white hidden lg:flex flex-col p-5 space-y-6">
          <div className="h-10 rounded-lg bg-[#F3F4F6] animate-pulse" />
          <div className="space-y-2">
            {[1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-[#F3F4F6] animate-pulse" />
            ))}
          </div>
        </aside>
        <div className="flex-1 p-6 space-y-6 max-w-[1280px] mx-auto">
          <PanelSkeleton />
        </div>
      </div>
    );
  }

  // Login / First-run setup gate — minimal light boutique design
  if (!staff) {
    return (
      <div className="admin-theme min-h-screen flex items-center justify-center px-4 py-12 bg-[#F7F7F8] text-[#1F2937]">
        <div className="w-full max-w-md rounded-2xl border border-[#E8E8E8] bg-white p-7 sm:p-8 shadow-[0_8px_30px_rgba(0,0,0,0.04)] space-y-6 admin-fade-in">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1F2937] text-white text-xs font-semibold tracking-wider">
                KD
              </div>
              <div>
                <p className="text-xs font-semibold text-[#1F2937]">{settings?.store_name || 'Outfits By KD'}</p>
                <p className="text-[11px] text-[#6B7280]">Store Admin Portal</p>
              </div>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1F2937] pt-2">
              {isClaimMode ? 'Set Up Store Owner Access' : 'Sign in to Admin'}
            </h1>
            <p className="text-xs sm:text-sm text-[#6B7280] leading-relaxed">
              {isClaimMode
                ? 'Choose your admin name, email, and password (8+ characters) to unlock your store dashboard.'
                : 'Enter your administrator credentials to manage products, showcase, and orders.'}
            </p>
          </div>

          {supabaseReady === false && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] space-y-1.5 leading-relaxed">
              <p className="font-semibold text-[#78350F]">Database Setup Required</p>
              <p>
                {!dbUrlReady && !dbKeyReady
                  ? 'Both the database URL and server secret key are missing in your server environment secrets.'
                  : !dbUrlReady
                    ? 'The database URL is missing from your server environment secrets (your secret key is detected).'
                    : 'The database server secret key is missing from your server environment secrets (your database URL is detected).'}
              </p>
              <p className="text-[11px] text-[#92400E]">
                Add the missing value in your hosting runtime Variables &amp; Secrets and redeploy.
              </p>
              {envPasscodeSet && (
                <p className="text-[11px] text-[#92400E]">
                  Owner passcode sign-in is active below.
                </p>
              )}
            </div>
          )}

          {authError && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#DC2626]">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {isClaimMode && (
              <AdminInput
                label="Admin / Owner Name"
                required
                value={authName}
                onChange={(e) => setAuthName(e.target.value)}
                placeholder="e.g. KD Studio Owner"
              />
            )}
            <AdminInput
              label="Admin Email"
              type="email"
              required={isClaimMode}
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              placeholder="admin@outfitsbykd.pk"
            />
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#374151]">
                {isClaimMode ? 'Password (min 8 characters)' : 'Password / Passcode'}
              </label>
              <div className="relative">
                <input
                  type={showAuthPassword ? 'text' : 'password'}
                  required
                  minLength={isClaimMode ? 8 : 1}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder={isClaimMode ? 'Create a strong password' : 'Enter password'}
                  className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-3.5 pr-10 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPassword((v) => !v)}
                  aria-label={showAuthPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1F2937] cursor-pointer text-xs font-medium"
                >
                  {showAuthPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
            <AdminButton type="submit" size="lg" className="w-full" disabled={authSubmitting}>
              {authSubmitting ? 'Signing in...' : isClaimMode ? 'Create Owner Account' : 'Sign In'}
            </AdminButton>
          </form>

          {needsClaim && envPasscodeSet && (
            <button
              type="button"
              onClick={() => {
                setAuthError('');
                setForceLoginMode((v) => !v);
              }}
              className="w-full text-xs text-[#1F2937] underline underline-offset-4 hover:opacity-75 cursor-pointer"
            >
              {forceLoginMode ? '← Set up new Owner Name & Password instead' : 'Sign in with environment passcode'}
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full text-xs text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
          >
            ← Back to Storefront
          </button>
        </div>
      </div>
    );
  }

  const pendingPaymentsTotal =
    tab === 'payments'
      ? pendingPayments.length
      : Number(dashData?.metrics?.pendingPayments ?? pendingPayments.length ?? 0);

  const primaryNav: Array<{ id: AdminTab; label: string; icon: any; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
    { id: 'products', label: 'Products', icon: Package },
    { id: 'showcase', label: 'Collection Showcase', icon: Sparkles },
    { id: 'categories', label: 'Categories', icon: Tag },
    { id: 'orders', label: 'Orders', icon: ShoppingCart },
    { id: 'hero', label: 'Hero Banner', icon: ImageIcon },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const secondaryNav: Array<{ id: AdminTab; label: string; icon: any; badge?: number }> = [
    { id: 'payments', label: 'Pending Payments', icon: CreditCard, badge: pendingPaymentsTotal || undefined },
    { id: 'inventory', label: 'Inventory', icon: Warehouse },
    { id: 'collections', label: 'Collections', icon: Layers },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'discounts', label: 'Discounts', icon: Percent },
    { id: 'reviews', label: 'Reviews', icon: MessageSquare },
    { id: 'marketing', label: 'Marketing', icon: Mail },
    { id: 'typography', label: 'Typography', icon: Type },
    { id: 'theme', label: 'Theme & Sections', icon: Palette },
    ...(staff.role === 'owner' || staff.role === 'manager'
      ? [{ id: 'ai-editor' as AdminTab, label: 'AI Website Editor', icon: BarChart3 }]
      : []),
  ];

  const allNav = [...primaryNav, ...secondaryNav];
  const currentTitle = allNav.find((n) => n.id === tab)?.label || 'Admin';
  const isAiEditorTab = tab === 'ai-editor';

  const selectTab = (next: AdminTab) => {
    setTab(next);
    setMobileMenuOpen(false);
    const targetPath = getAdminTabPath(next);
    if (window.location.pathname !== targetPath) {
      navigate(targetPath);
    }
  };

  return (
    <div className="admin-theme h-[100dvh] overflow-hidden print:h-auto print:overflow-visible flex bg-[#F7F7F8] text-[#1F2937]">
      {/* Desktop Left Sidebar — Independent Scroll */}
      <aside className="w-64 shrink-0 h-full overflow-hidden border-r border-[#E8E8E8] bg-white hidden lg:flex flex-col justify-between no-print">
        <div className="flex flex-col flex-1 min-h-0 overflow-y-auto overscroll-contain py-5">
          {/* Store Header */}
          <div className="px-5 pb-4 border-b border-[#E8E8E8] flex items-center gap-3">
            {settings?.logo_url ? (
              <img
                src={settings.logo_url}
                alt={settings.store_name || 'Outfits By KD'}
                className="h-9 w-9 rounded-lg object-contain border border-[#E8E8E8] bg-white p-0.5 shrink-0"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1F2937] text-white text-xs font-semibold">
                KD
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1F2937] truncate">
                {settings?.store_name || 'Outfits By KD'}
              </p>
              <p className="text-[11px] text-[#6B7280] capitalize truncate">
                {staff.name} · {staff.role}
              </p>
            </div>
          </div>

          {/* Primary Navigation */}
          <div className="px-3 pt-4 space-y-1">
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Main Workspace
            </p>
            {primaryNav.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const href = getAdminTabPath(item.id);
              return (
                <a
                  key={item.id}
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    selectTab(item.id);
                  }}
                  className={`relative flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#F3F4F6] text-[#1F2937]'
                      : 'text-[#4B5563] hover:bg-[#F7F7F8] hover:text-[#1F2937]'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#1F2937]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <AdminBadge tone="dark">{item.badge}</AdminBadge>
                  ) : null}
                </a>
              );
            })}
          </div>

          {/* Secondary Store Operations */}
          <div className="px-3 pt-5 mt-3 border-t border-[#E8E8E8] space-y-1">
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Operations & Growth
            </p>
            {secondaryNav.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const href = getAdminTabPath(item.id);
              return (
                <a
                  key={item.id}
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    selectTab(item.id);
                  }}
                  className={`relative flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#F3F4F6] text-[#1F2937]'
                      : 'text-[#4B5563] hover:bg-[#F7F7F8] hover:text-[#1F2937]'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#1F2937]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <AdminBadge tone="dark">{item.badge}</AdminBadge>
                  ) : null}
                </a>
              );
            })}
          </div>
        </div>

        {/* Bottom Store Link + Logout */}
        <div className="p-4 border-t border-[#E8E8E8] space-y-2">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs font-medium text-[#1F2937] hover:bg-[#F7F7F8] transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>View Store</span>
          </a>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded-lg px-3 text-xs font-medium text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Slide-out Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/35" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white h-full border-r border-[#E8E8E8] flex flex-col justify-between overflow-y-auto overscroll-contain shadow-xl">
            <div className="p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F2937] text-white text-xs font-semibold">
                    KD
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#1F2937]">{settings?.store_name || 'Outfits By KD'}</p>
                    <p className="text-[11px] text-[#6B7280] capitalize">{staff.role}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] text-[#6B7280] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-1">
                {primaryNav.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  const href = getAdminTabPath(item.id);
                  return (
                    <a
                      key={item.id}
                      href={href}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        selectTab(item.id);
                      }}
                      className={`flex w-full min-h-[44px] items-center justify-between rounded-lg px-3 text-sm font-medium cursor-pointer ${
                        active ? 'bg-[#1F2937] text-white' : 'text-[#4B5563] hover:bg-[#F7F7F8]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge ? <AdminBadge tone="dark">{item.badge}</AdminBadge> : null}
                    </a>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-[#E8E8E8] space-y-1">
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Store Tools
                </p>
                {secondaryNav.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  const href = getAdminTabPath(item.id);
                  return (
                    <a
                      key={item.id}
                      href={href}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        selectTab(item.id);
                      }}
                      className={`flex w-full min-h-[42px] items-center justify-between rounded-lg px-3 text-sm font-medium cursor-pointer ${
                        active ? 'bg-[#F3F4F6] text-[#1F2937]' : 'text-[#4B5563] hover:bg-[#F7F7F8]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge ? <AdminBadge tone="dark">{item.badge}</AdminBadge> : null}
                    </a>
                  );
                })}
              </div>
            </div>

            <div className="p-4 border-t border-[#E8E8E8] space-y-2">
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#E8E8E8] bg-white text-xs font-medium text-[#1F2937]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>View Store</span>
              </a>
              <AdminButton variant="danger" className="w-full" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
                <span>Logout</span>
              </AdminButton>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area — Independent Scroll */}
      <main className="flex-1 min-w-0 min-h-0 h-full flex flex-col overflow-hidden print:h-auto print:overflow-visible">
        {/* Top Bar (fixed above detail scroll area) */}
        <header className="h-16 shrink-0 flex items-center justify-between gap-3 border-b border-[#E8E8E8] bg-white px-4 sm:px-6 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-[#1F2937] truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (tab === 'orders') {
                  setOrderSearch(topbarSearch);
                } else {
                  selectTab('products');
                }
              }}
              className="relative hidden md:block"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]" />
              <input
                type="search"
                value={tab === 'orders' ? orderSearch : topbarSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setTopbarSearch(val);
                  if (tab === 'orders') setOrderSearch(val);
                }}
                placeholder={tab === 'orders' ? 'Search orders...' : 'Search products...'}
                className="w-48 lg:w-64 min-h-[38px] rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] pl-8 pr-3 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:bg-white focus:border-[#1F2937] focus:outline-none transition-colors"
              />
            </form>

            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs font-medium text-[#1F2937] hover:bg-[#F7F7F8] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">View Store</span>
            </a>

            <AdminButton size="sm" variant="outline" onClick={handleLogout} className="!min-h-[38px]">
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </AdminButton>
          </div>
        </header>

        {/* Independent Scrollable Detail Board */}
        <div
          ref={mainScrollRef}
          className={`flex-1 min-h-0 flex flex-col print:overflow-visible ${
            isAiEditorTab ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain pb-20 lg:pb-8'
          }`}
        >
        {/* Page Container */}
        <div
          className={
            isAiEditorTab
              ? 'flex-1 min-h-0 flex flex-col w-full max-w-[1440px] mx-auto px-2 sm:px-6 pt-3 pb-2'
              : 'p-4 sm:p-6 lg:p-8 max-w-[1340px] w-full mx-auto space-y-6'
          }
        >
          {tabError && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <p className="select-text break-words font-medium">{tabError}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => copyText(tabError, 'tab-error')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
                >
                  {copiedKey === 'tab-error' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'tab-error' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadTab()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#B91C1C] cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setTabError(null)}
                  aria-label="Dismiss error"
                  className="rounded-lg p-1 text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <AdminTabErrorBoundary tabKey={tab} onReset={loadTab}>
          {/* 1. DASHBOARD */}
          {tab === 'dashboard' && !dashData && <PanelSkeleton />}
          {tab === 'dashboard' && dashData && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Store Summary"
                title="Dashboard"
                subtitle="Overview of your catalog, order queue, and store performance."
                actions={
                  <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-white p-1 text-xs">
                    {[
                      { id: 'today', label: 'Today' },
                      { id: '7d', label: '7 Days' },
                      { id: '30d', label: '30 Days' },
                      { id: 'all', label: 'All Time' },
                    ].map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setDateRange(r.id as any)}
                        className={`rounded-md px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                          dateRange === r.id ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                }
              />

              {/* Primary 4 Requested Stat Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <AdminCard hoverable className="p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-[#6B7280]">Total Products</p>
                    <Package className="h-4 w-4 text-[#6B7280]" strokeWidth={1.75} />
                  </div>
                  <p className="text-2xl sm:text-3xl font-semibold text-[#1F2937] tabular-nums">
                    {dashData.metrics?.totalProducts ?? dashData.stats?.productsCount ?? 0}
                  </p>
                  <button
                    type="button"
                    onClick={() => selectTab('products')}
                    className="text-xs font-medium text-[#1F2937] hover:underline cursor-pointer"
                  >
                    Manage catalog →
                  </button>
                </AdminCard>

                <AdminCard hoverable className="p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-[#6B7280]">Total Orders</p>
                    <ShoppingBag className="h-4 w-4 text-[#6B7280]" strokeWidth={1.75} />
                  </div>
                  <p className="text-2xl sm:text-3xl font-semibold text-[#1F2937] tabular-nums">
                    {dashData.metrics?.totalOrders ?? dashData.metrics?.ordersCount ?? dashData.stats?.ordersCount ?? 0}
                  </p>
                  <button
                    type="button"
                    onClick={() => selectTab('orders')}
                    className="text-xs font-medium text-[#1F2937] hover:underline cursor-pointer"
                  >
                    View all orders →
                  </button>
                </AdminCard>

                <AdminCard hoverable className="p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-[#6B7280]">New Orders Today</p>
                    <AdminBadge tone="dark">Today</AdminBadge>
                  </div>
                  <p className="text-2xl sm:text-3xl font-semibold text-[#1F2937] tabular-nums">
                    {dashData.metrics?.newOrdersToday ?? 0}
                  </p>
                  <p className="text-xs text-[#6B7280] tabular-nums">
                    Revenue: <strong className="text-[#1F2937]">{formatMoney(dashData.metrics?.revenue ?? dashData.stats?.revenue ?? 0, 'PKR')}</strong>
                  </p>
                </AdminCard>

                <AdminCard hoverable className="p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-[#6B7280]">Out of Stock</p>
                    <AdminBadge tone={(dashData.metrics?.outOfStockCount || 0) > 0 ? 'danger' : 'success'}>
                      {(dashData.metrics?.outOfStockCount || 0) > 0 ? 'Needs Restock' : 'In Stock'}
                    </AdminBadge>
                  </div>
                  <p className="text-2xl sm:text-3xl font-semibold text-[#1F2937] tabular-nums">
                    {dashData.metrics?.outOfStockCount ?? 0}
                  </p>
                  <p className="text-xs text-[#6B7280] tabular-nums">
                    {dashData.metrics?.lowStockCount || 0} low-stock variant(s)
                  </p>
                </AdminCard>
              </div>

              {/* Navy Premium Design Switch */}
              <AdminCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-semibold text-[#1F2937]">Navy Premium Design</h3>
                    <AdminBadge tone={dashData.navy_theme_enabled ? 'dark' : 'neutral'}>
                      {dashData.navy_theme_enabled ? 'ON' : 'OFF'}
                    </AdminBadge>
                  </div>
                  <p className="text-xs text-[#6B7280]">
                    ON applies the midnight navy storefront theme for all customers. OFF keeps the current design.
                  </p>
                  {navyThemeNotice && (
                    <p
                      role="status"
                      className={`text-xs font-medium ${
                        navyThemeNotice.tone === 'success' ? 'text-[#15803D]' : 'text-[#DC2626]'
                      }`}
                    >
                      {navyThemeNotice.text}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(dashData.navy_theme_enabled)}
                  aria-label="Navy Premium Design"
                  disabled={savingNavyTheme}
                  onClick={async () => {
                    const nextVal = !Boolean(dashData.navy_theme_enabled);
                    setSavingNavyTheme(true);
                    setNavyThemeNotice(null);
                    try {
                      await apiFetch('/api/admin/navy-theme', {
                        method: 'PUT',
                        authScope: 'admin',
                        body: JSON.stringify({ enabled: nextVal }),
                      });
                      setDashData((prev: any) => (prev ? { ...prev, navy_theme_enabled: nextVal } : prev));
                      const msg = nextVal
                        ? 'Saved — Navy Premium Design is now ON for all customers.'
                        : 'Saved — Navy Premium Design is now OFF.';
                      setNavyThemeNotice({ tone: 'success', text: msg });
                      showToast(msg, 'success');
                      window.dispatchEvent(new Event('obkd:catalog-updated'));
                    } catch (err: any) {
                      const msg = err?.message || 'Could not save Navy Premium Design setting.';
                      setNavyThemeNotice({ tone: 'error', text: msg });
                      showToast(msg, 'error');
                    } finally {
                      setSavingNavyTheme(false);
                    }
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
                    dashData.navy_theme_enabled
                      ? 'bg-[#0E1730] border-[#0E1730]'
                      : 'bg-[#E5E7EB] border-[#D1D5DB]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      dashData.navy_theme_enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </AdminCard>

              {/* Latest 5 Orders Card */}
              <AdminCard className="overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-[#E8E8E8] px-5 py-4 bg-[#F7F7F8]">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Latest 5 Orders</h3>
                    <p className="text-xs text-[#6B7280]">Most recent customer orders placed in your boutique.</p>
                  </div>
                  <AdminButton size="sm" variant="outline" onClick={() => selectTab('orders')}>
                    Open Orders Desk
                  </AdminButton>
                </div>

                {(() => {
                  const rawOrders = Array.isArray(dashData.latestOrders)
                    ? dashData.latestOrders
                    : Array.isArray(dashData.recentOrders)
                    ? dashData.recentOrders.slice(0, 5)
                    : [];
                  if (rawOrders.length === 0) {
                    return <div className="p-8 text-center text-sm text-[#6B7280]">No orders placed yet.</div>;
                  }
                  return (
                    <div className="divide-y divide-[#E8E8E8]">
                      {rawOrders.filter(Boolean).map((o: Order) => {
                        const statusMeta = getOrderStatusBadgeMeta(o.order_status);
                        const orderItems = Array.isArray(o.items) ? o.items : [];
                        const firstItem = orderItems[0];
                        const shippingAddr =
                          o.shipping_address && typeof o.shipping_address === 'object' ? o.shipping_address : null;
                        const cleanPhone = String(o.phone || '').replace(/\D/g, '').replace(/^0/, '92');
                        const createdDate = o.created_at ? new Date(o.created_at) : null;
                        const dateLabel =
                          createdDate && !Number.isNaN(createdDate.getTime()) ? createdDate.toLocaleDateString() : '';
                        return (
                          <div
                            key={o.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-[#F7F7F8] transition-colors"
                          >
                            <div className="flex items-start sm:items-center gap-3 min-w-0">
                              <span className="font-mono text-xs font-semibold text-[#1F2937] bg-[#F3F4F6] border border-[#E8E8E8] rounded-md px-2.5 py-1 shrink-0">
                                {o.order_number}
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#1F2937] truncate">
                                  {shippingAddr?.name || o.email}
                                  <span className="font-normal text-[#6B7280] ml-2">{o.phone}</span>
                                </p>
                                <p className="text-xs text-[#6B7280] truncate mt-0.5">
                                  {firstItem
                                    ? `${firstItem.title} (${firstItem.variant_title})`
                                    : shippingAddr?.city || 'Order'}
                                  {orderItems.length > 1 ? ` +${orderItems.length - 1} more` : ''}
                                  {dateLabel ? ` · ${dateLabel}` : ''}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
                              <span className="text-sm font-semibold text-[#1F2937] tabular-nums">
                                {formatMoney(o.total, 'PKR')}
                              </span>
                              <AdminBadge tone={statusMeta.tone}>{statusMeta.label}</AdminBadge>
                              {cleanPhone && (
                                <a
                                  href={`https://wa.me/${cleanPhone}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] px-2.5 text-[11px] font-medium text-[#15803D] hover:bg-[#DCFCE7]"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  <span>WhatsApp</span>
                                </a>
                              )}
                              <AdminButton
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setDashboardOrderToOpen(o);
                                  selectTab('orders');
                                }}
                              >
                                View
                              </AdminButton>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </AdminCard>

              {/* Secondary Analytics Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <AdminCard className="lg:col-span-7 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#1F2937]">Revenue Over Time</h3>
                    <span className="text-xs text-[#6B7280] tabular-nums">
                      AOV: {formatMoney(dashData.metrics?.aov || 0, 'PKR')}
                    </span>
                  </div>
                  {(!Array.isArray(dashData.salesByDay) || dashData.salesByDay.length === 0) ? (
                    <p className="text-xs text-[#6B7280] py-8 text-center">No sales recorded in this range.</p>
                  ) : (
                    <div className="flex items-end gap-2 h-44 pt-4">
                      {(() => {
                        const rows = Array.isArray(dashData.salesByDay) ? dashData.salesByDay : [];
                        const maxRev = Math.max(...rows.map((d: any) => Number(d?.revenue || 0)), 1);
                        return rows.map((d: any, i: number) => (
                          <div key={d?.day || i} className="flex-1 flex flex-col items-center gap-1.5 min-w-[24px]">
                            <div
                              className="w-full rounded-t bg-[#1F2937] hover:bg-[#374151] transition-colors"
                              style={{ height: `${Math.max(10, Math.round((Number(d?.revenue || 0) / maxRev) * 130))}px` }}
                              title={`${d?.day || ''}: Rs. ${Number(d?.revenue || 0).toLocaleString()}`}
                            />
                            <span className="text-[10px] font-mono text-[#6B7280]">{String(d?.day || '').slice(5)}</span>
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </AdminCard>

                <AdminCard className="lg:col-span-5 p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-[#1F2937]">Sales by City</h3>
                  {(!Array.isArray(dashData.citySales) || dashData.citySales.length === 0) ? (
                    <p className="text-xs text-[#6B7280] py-8 text-center">No city sales recorded yet.</p>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {(Array.isArray(dashData.citySales) ? dashData.citySales : []).slice(0, 6).map((c: any, i: number) => (
                        <div key={c?.city || i} className="flex items-center justify-between border-b border-[#E8E8E8] pb-2">
                          <span className="font-medium text-[#1F2937]">
                            {c?.city || 'Unknown'} ({c?.orders || 0})
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[#1F2937]">
                            {formatMoney(c?.revenue || 0, 'PKR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </AdminCard>
              </div>
            </div>
          )}

          {/* 2. PRODUCTS */}
          {tab === 'products' && (
            <AdminProductsManager
              products={products}
              categories={categories}
              lowStockThreshold={Number(settings?.low_stock_threshold ?? 5)}
              globalSearch={topbarSearch}
              onRefresh={async () => {
                window.dispatchEvent(new Event('obkd:catalog-updated'));
                window.dispatchEvent(new Event('obkd:showcase-updated'));
                await loadTab();
                await refreshBootstrap();
              }}
              showToast={showToast}
            />
          )}

          {/* 3. COLLECTION & SHOES SHOWCASE */}
          {tab === 'showcase' && (
            <AdminShowcaseManager
              items={showcaseItems}
              products={products}
              collections={collectionsList}
              config={showcaseConfig}
              onRefresh={async () => {
                window.dispatchEvent(new Event('obkd:showcase-updated'));
                await loadTab();
                await refreshBootstrap();
              }}
              showToast={showToast}
            />
          )}

          {/* 4. CATEGORIES */}
          {tab === 'categories' && (
            <AdminCategoriesManager
              categories={categories}
              onRefresh={async () => {
                await loadTab();
                await refreshBootstrap();
              }}
              showToast={showToast}
            />
          )}

          {/* 5. ORDERS */}
          {tab === 'orders' && (
            <AdminOrdersManager
              orders={orders}
              returnsList={returnsList}
              settings={settings}
              searchQuery={orderSearch}
              onSearchChange={setOrderSearch}
              statusFilter={orderStatusFilter}
              onStatusFilterChange={setOrderStatusFilter}
              onRefresh={loadTab}
              onApprovePayment={(order) => setApprovingOrder(order)}
              onRejectPayment={(order) => {
                setRejectReason('');
                setRejectingOrder(order);
              }}
              onViewProof={(url) => setProofPreviewUrl(url)}
              selectedOrderFromDashboard={dashboardOrderToOpen}
              onClearDashboardOrder={() => setDashboardOrderToOpen(null)}
              showToast={showToast}
            />
          )}

          {/* 6. HERO BANNER, TYPOGRAPHY & 14. THEME & SECTIONS */}
          {(tab === 'hero' || tab === 'theme' || tab === 'typography') && !contentData && <PanelSkeleton />}
          {(tab === 'hero' || tab === 'theme' || tab === 'typography') && contentData && (
            <ThemeCustomizer
              contentData={contentData}
              setContentData={setContentData}
              settings={settings}
              uploadGalleryPhoto={uploadGalleryPhoto}
              uploadDataUrl={uploadDataUrl}
              refreshBootstrap={refreshBootstrap}
              loadTab={loadTab}
              showToast={showToast}
              initialPanel={tab === 'hero' ? 'banner' : tab === 'typography' ? 'typography' : 'sections'}
            />
          )}

          {/* 7. SETTINGS */}
          {tab === 'settings' && !settingsData && <PanelSkeleton />}
          {tab === 'settings' && settingsData && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Configuration"
                title="Store Settings"
                subtitle="Manage your store name, logo, WhatsApp number, delivery policies, shipping rates, and staff."
              />

              {/* Main Store Settings Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingSettings(true);
                  try {
                    const res = await apiFetch<{ ok: boolean; settings?: any }>('/api/admin/settings', {
                      method: 'PUT',
                      authScope: 'admin',
                      body: JSON.stringify(settingsData.settings),
                    });
                    if (res?.settings) {
                      setSettingsData((prev: any) => (prev ? { ...prev, settings: res.settings } : prev));
                    }
                    await refreshBootstrap();
                    window.dispatchEvent(new Event('obkd:catalog-updated'));
                    showToast('Saved successfully', 'success');
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to save settings', 'error');
                  } finally {
                    setSavingSettings(false);
                  }
                }}
                className="space-y-6"
              >
                <AdminCard className="p-5 sm:p-6 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Brand Identity & Logo</h3>
                    <p className="text-xs text-[#6B7280]">Update your store name, brand wordmark, and logo image.</p>
                  </div>

                  {/* Logo Image Upload Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4">
                    <div className="h-16 w-16 shrink-0 rounded-xl border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-1.5">
                      {settingsData.settings.logo_url ? (
                        <img
                          src={settingsData.settings.logo_url}
                          alt="Store logo"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="text-xs font-semibold text-[#1F2937]">KD</span>
                      )}
                    </div>
                    <div className="flex-1 space-y-1">
                      <p className="text-xs font-semibold text-[#1F2937]">Store Logo Image</p>
                      <p className="text-[11px] text-[#6B7280]">
                        Recommended transparent PNG or WebP (auto-compressed under 120KB).
                      </p>
                    </div>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setUploadingLogo(true);
                        try {
                          const url = await uploadGalleryPhoto(file, {
                            maxWidth: 640,
                            maxHeight: 320,
                            maxBytes: 120 * 1024,
                            category: 'logo',
                          });
                          const res = await apiFetch<{ ok: boolean; settings?: any }>('/api/admin/settings', {
                            method: 'PUT',
                            authScope: 'admin',
                            body: JSON.stringify({ logo_url: url }),
                          });
                          setSettingsData((prev: any) =>
                            prev
                              ? {
                                  ...prev,
                                  settings: res?.settings ? res.settings : { ...prev.settings, logo_url: url },
                                }
                              : prev
                          );
                          try {
                            window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                          } catch {
                            // ignore storage errors
                          }
                          await refreshBootstrap();
                          window.dispatchEvent(new Event('obkd:catalog-updated'));
                          showToast('Logo uploaded and published to your store', 'success');
                        } catch (err: any) {
                          showToast(err?.message || 'Logo upload failed', 'error');
                        } finally {
                          setUploadingLogo(false);
                        }
                      }}
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <AdminButton
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={uploadingLogo}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingLogo ? 'Uploading...' : settingsData.settings.logo_url ? 'Change Logo' : 'Upload Logo'}</span>
                      </AdminButton>
                      {settingsData.settings.logo_url && (
                        <AdminButton
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={uploadingLogo}
                          onClick={async () => {
                            setUploadingLogo(true);
                            try {
                              const res = await apiFetch<{ ok: boolean; settings?: any }>('/api/admin/settings', {
                                method: 'PUT',
                                authScope: 'admin',
                                body: JSON.stringify({ logo_url: '' }),
                              });
                              setSettingsData((prev: any) =>
                                prev
                                  ? {
                                      ...prev,
                                      settings: res?.settings ? res.settings : { ...prev.settings, logo_url: '' },
                                    }
                                  : prev
                              );
                              try {
                                window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                              } catch {
                                // ignore storage errors
                              }
                              await refreshBootstrap();
                              window.dispatchEvent(new Event('obkd:catalog-updated'));
                              showToast('Logo removed from store', 'success');
                            } catch (err: any) {
                              showToast(err?.message || 'Failed to remove logo', 'error');
                            } finally {
                              setUploadingLogo(false);
                            }
                          }}
                        >
                          Remove
                        </AdminButton>
                      )}
                    </div>
                  </div>

                  {/* Footer Logo Image Upload Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4">
                    <div className="h-16 w-16 shrink-0 rounded-xl border border-[#E8E8E8] bg-white flex items-center justify-center overflow-hidden p-1.5">
                      {settingsData.settings.footer_logo_url || settingsData.settings.logo_url ? (
                        <img
                          src={settingsData.settings.footer_logo_url || settingsData.settings.logo_url}
                          alt="Footer logo"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="text-xs font-semibold text-[#1F2937]">KD</span>
                      )}
                    </div>
                    <div className="flex-1 space-y-1">
                      <p className="text-xs font-semibold text-[#1F2937]">Footer Logo Image</p>
                      <p className="text-[11px] text-[#6B7280]">
                        Separate logo shown at the bottom of the website (falls back to main store logo if empty).
                      </p>
                    </div>
                    <input
                      ref={footerLogoInputRef}
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setUploadingFooterLogo(true);
                        try {
                          const url = await uploadGalleryPhoto(file, {
                            maxWidth: 640,
                            maxHeight: 320,
                            maxBytes: 120 * 1024,
                            category: 'logo',
                          });
                          const res = await apiFetch<{ ok: boolean; settings?: any }>('/api/admin/settings', {
                            method: 'PUT',
                            authScope: 'admin',
                            body: JSON.stringify({ footer_logo_url: url }),
                          });
                          setSettingsData((prev: any) =>
                            prev
                              ? {
                                  ...prev,
                                  settings: res?.settings ? res.settings : { ...prev.settings, footer_logo_url: url },
                                }
                              : prev
                          );
                          try {
                            window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                          } catch {
                            // ignore storage errors
                          }
                          await refreshBootstrap();
                          window.dispatchEvent(new Event('obkd:catalog-updated'));
                          showToast('Footer logo uploaded and published to your store', 'success');
                        } catch (err: any) {
                          showToast(err?.message || 'Footer logo upload failed', 'error');
                        } finally {
                          setUploadingFooterLogo(false);
                        }
                      }}
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <AdminButton
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={uploadingFooterLogo}
                        onClick={() => footerLogoInputRef.current?.click()}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>
                          {uploadingFooterLogo
                            ? 'Uploading...'
                            : settingsData.settings.footer_logo_url
                            ? 'Change Footer Logo'
                            : 'Upload Footer Logo'}
                        </span>
                      </AdminButton>
                      {settingsData.settings.footer_logo_url && (
                        <AdminButton
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={uploadingFooterLogo}
                          onClick={async () => {
                            setUploadingFooterLogo(true);
                            try {
                              const res = await apiFetch<{ ok: boolean; settings?: any }>('/api/admin/settings', {
                                method: 'PUT',
                                authScope: 'admin',
                                body: JSON.stringify({ footer_logo_url: '' }),
                              });
                              setSettingsData((prev: any) =>
                                prev
                                  ? {
                                      ...prev,
                                      settings: res?.settings ? res.settings : { ...prev.settings, footer_logo_url: '' },
                                    }
                                  : prev
                              );
                              try {
                                window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                              } catch {
                                // ignore storage errors
                              }
                              await refreshBootstrap();
                              window.dispatchEvent(new Event('obkd:catalog-updated'));
                              showToast('Footer logo removed from store', 'success');
                            } catch (err: any) {
                              showToast(err?.message || 'Failed to remove footer logo', 'error');
                            } finally {
                              setUploadingFooterLogo(false);
                            }
                          }}
                        >
                          Remove
                        </AdminButton>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <AdminInput
                      label="Store Name"
                      value={settingsData.settings.store_name || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, store_name: e.target.value },
                        })
                      }
                    />
                    <AdminInput
                      label="Brand Logo Text"
                      value={settingsData.settings.logo_text || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, logo_text: e.target.value },
                        })
                      }
                    />
                    <AdminInput
                      label="Footer Logo Text (Optional)"
                      value={settingsData.settings.footer_logo_text || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, footer_logo_text: e.target.value },
                        })
                      }
                      placeholder={settingsData.settings.logo_text || 'OUTFITS BY KD'}
                    />
                    <AdminInput
                      label="WhatsApp Number"
                      value={settingsData.settings.whatsapp_number || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, whatsapp_number: e.target.value },
                        })
                      }
                      placeholder="923709317114"
                    />
                    <AdminInput
                      label="Contact Email"
                      type="email"
                      value={settingsData.settings.contact_email || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, contact_email: e.target.value },
                        })
                      }
                    />
                    <AdminInput
                      label="Contact Phone"
                      value={settingsData.settings.contact_phone || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, contact_phone: e.target.value },
                        })
                      }
                    />
                    <AdminInput
                      label="Studio Address"
                      value={settingsData.settings.address || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, address: e.target.value },
                        })
                      }
                    />
                  </div>
                </AdminCard>

                <AdminCard className="p-5 sm:p-6 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Social Media Links</h3>
                    <p className="text-xs text-[#6B7280]">
                      Update your Instagram, Facebook, and TikTok profile links shown in the website header, mobile menu, and footer.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <AdminInput
                      label="Instagram Link"
                      value={settingsData.settings.social_links?.instagram || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            social_links: { ...(settingsData.settings.social_links || {}), instagram: e.target.value },
                          },
                        })
                      }
                      placeholder="https://www.instagram.com/outfitsbykd02/"
                    />
                    <AdminInput
                      label="Facebook Link"
                      value={settingsData.settings.social_links?.facebook || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            social_links: { ...(settingsData.settings.social_links || {}), facebook: e.target.value },
                          },
                        })
                      }
                      placeholder="https://www.facebook.com/outfitsbykd"
                    />
                    <AdminInput
                      label="TikTok Link"
                      value={settingsData.settings.social_links?.tiktok || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            social_links: { ...(settingsData.settings.social_links || {}), tiktok: e.target.value },
                          },
                        })
                      }
                      placeholder="https://www.tiktok.com/@outfits.kd.02"
                    />
                  </div>
                </AdminCard>

                <AdminCard className="p-5 sm:p-6 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Delivery Info, Shipping & Return Policy</h3>
                    <p className="text-xs text-[#6B7280]">Configure default delivery timeframe, return window, and free shipping rules.</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <AdminInput
                      label="Delivery Estimate"
                      value={settingsData.settings.delivery_estimate || '3-5 working days'}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, delivery_estimate: e.target.value },
                        })
                      }
                      placeholder="3-5 working days"
                    />
                    <AdminInput
                      label="Return Window (Days)"
                      type="number"
                      min={1}
                      max={90}
                      value={settingsData.settings.return_days ?? RETURN_DAYS}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            return_days: Math.max(1, Math.min(90, Number(e.target.value) || RETURN_DAYS)),
                          },
                        })
                      }
                    />
                    <AdminInput
                      label="Free Shipping Above (Rs.)"
                      type="number"
                      value={settingsData.settings.free_shipping_threshold ?? 5000}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, free_shipping_threshold: Number(e.target.value) },
                        })
                      }
                    />
                    <AdminInput
                      label="Low Stock Alert Threshold"
                      type="number"
                      min={1}
                      value={settingsData.settings.low_stock_threshold ?? 5}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, low_stock_threshold: Number(e.target.value) },
                        })
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <AdminInput
                      label="GA4 Measurement ID"
                      value={settingsData.settings.ga4_id || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, ga4_id: e.target.value },
                        })
                      }
                      placeholder="G-XXXXXXXXXX"
                    />
                    <AdminInput
                      label="Meta Pixel ID"
                      value={settingsData.settings.meta_pixel_id || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, meta_pixel_id: e.target.value },
                        })
                      }
                    />
                  </div>
                </AdminCard>

                <AdminCard className="p-5 sm:p-6 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Payment Methods & Bank Transfer Details</h3>
                    <p className="text-xs text-[#6B7280]">
                      Shown securely on a customer&apos;s order payment page after checkout.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <AdminInput
                      label="Bank Name"
                      value={settingsData.settings.bank_details?.bank_name || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, bank_name: e.target.value },
                          },
                        })
                      }
                      placeholder="Bank Alfalah"
                    />
                    <AdminInput
                      label="Account Title"
                      value={settingsData.settings.bank_details?.account_title || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, account_title: e.target.value },
                          },
                        })
                      }
                    />
                    <AdminInput
                      label="Account Number"
                      value={settingsData.settings.bank_details?.account_no || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, account_no: e.target.value },
                          },
                        })
                      }
                    />
                    <AdminInput
                      label="IBAN (Optional)"
                      value={settingsData.settings.bank_details?.iban || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, iban: e.target.value },
                          },
                        })
                      }
                      placeholder="PK00ALFH..."
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
                    <AdminInput
                      label="EasyPaisa Account Title"
                      value={settingsData.settings.bank_details?.easypaisa_title || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, easypaisa_title: e.target.value },
                          },
                        })
                      }
                      placeholder="Outfits By KD"
                    />
                    <AdminInput
                      label="EasyPaisa Mobile Number"
                      value={settingsData.settings.bank_details?.easypaisa_no || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, easypaisa_no: e.target.value },
                          },
                        })
                      }
                      placeholder="03XXXXXXXXX"
                    />
                    <AdminInput
                      label="JazzCash Account Title"
                      value={settingsData.settings.bank_details?.jazzcash_title || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, jazzcash_title: e.target.value },
                          },
                        })
                      }
                      placeholder="Outfits By KD"
                    />
                    <AdminInput
                      label="JazzCash Mobile Number"
                      value={settingsData.settings.bank_details?.jazzcash_no || ''}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            bank_details: { ...settingsData.settings.bank_details, jazzcash_no: e.target.value },
                          },
                        })
                      }
                      placeholder="03XXXXXXXXX"
                    />
                  </div>
                  <AdminInput
                    label="Bank Transfer Instructions"
                    value={settingsData.settings.bank_details?.instructions || ''}
                    onChange={(e) =>
                      setSettingsData({
                        ...settingsData,
                        settings: {
                          ...settingsData.settings,
                          bank_details: { ...settingsData.settings.bank_details, instructions: e.target.value },
                        },
                      })
                    }
                  />

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end pt-2 border-t border-[#E8E8E8]">
                    <AdminSelect
                      label="JazzCash / Easypaisa Gateway Mode"
                      value={settingsData.settings.gateway_mode || 'coming_soon'}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          settings: { ...settingsData.settings, gateway_mode: e.target.value },
                        })
                      }
                    >
                      <option value="coming_soon">Coming Soon (Disabled on Checkout)</option>
                      <option value="sandbox">Sandbox / Test Mode</option>
                      <option value="live">Live Production (Requires .env Merchant Keys)</option>
                    </AdminSelect>

                    <div className="flex flex-wrap gap-4 py-2 text-xs text-[#1F2937]">
                      {['bank_transfer', 'cod', 'jazzcash', 'easypaisa', 'card'].map((pm) => (
                        <label key={pm} className="inline-flex items-center gap-1.5 uppercase cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(settingsData.settings.payment_methods?.[pm])}
                            onChange={(e) =>
                              setSettingsData({
                                ...settingsData,
                                settings: {
                                  ...settingsData.settings,
                                  payment_methods: { ...settingsData.settings.payment_methods, [pm]: e.target.checked },
                                },
                              })
                            }
                            className="accent-[#1F2937]"
                          />
                          <span>{pm.replace('_', ' ')}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <AdminButton type="submit" disabled={savingSettings}>
                      {savingSettings ? 'Saving...' : 'Save Store Settings'}
                    </AdminButton>
                  </div>
                </AdminCard>
              </form>

              {/* The Collection / Rotate Cards Showcase Controls (Display + Change Name + Design Effects) */}
              <AdminCard className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E8E8E8] pb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">
                      {showcaseConfig?.rotateHeading || 'The Collection.'} Showcase
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      Current name:{' '}
                      <span className="font-medium text-[#1F2937]">
                        {showcaseConfig?.rotateHeading || 'The Collection.'}
                      </span>
                    </p>
                  </div>
                  <AdminButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRotateNameDraft({
                        rotateEyebrow: showcaseConfig?.rotateEyebrow || 'Outfits By KD · Hoodie Studio',
                        rotateHeading: showcaseConfig?.rotateHeading || 'The Collection.',
                        rotateSubtitle:
                          showcaseConfig?.rotateSubtitle || 'Tap any card — it rotates to the front.',
                      });
                      setRotateNameModalOpen(true);
                    }}
                  >
                    Change Showcase Name
                  </AdminButton>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-3.5 py-2.5">
                  <div>
                    <p className="text-xs font-semibold text-[#1F2937]">
                      {showcaseConfig?.rotateHeading || 'The Collection.'} Display Status
                    </p>
                    <p className="text-[11px] text-[#6B7280]">
                      {showcaseConfig?.showRotateShowcase !== false
                        ? 'Currently visible on your storefront.'
                        : 'Currently hidden — customers will not see this showcase.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <AdminSwitch
                      checked={showcaseConfig?.showRotateShowcase !== false}
                      onChange={async (next) => {
                        setSavingRotateConfig(true);
                        try {
                          const res = await apiFetch<{ ok: boolean; config?: ShowcaseConfig }>(
                            '/api/admin/showcase/config',
                            {
                              method: 'PUT',
                              authScope: 'admin',
                              body: JSON.stringify({ showRotateShowcase: next }),
                            }
                          );
                          if (res?.config) {
                            setShowcaseConfig(res.config);
                          } else {
                            setShowcaseConfig((prev) =>
                              prev ? { ...prev, showRotateShowcase: next } : prev
                            );
                          }
                          window.dispatchEvent(new Event('obkd:showcase-updated'));
                          showToast(
                            `${showcaseConfig?.rotateHeading || 'The Collection.'} is now ${next ? 'displayed' : 'hidden'} on storefront`,
                            'success'
                          );
                        } catch (err: any) {
                          showToast(err?.message || 'Failed to update showcase visibility', 'error');
                        } finally {
                          setSavingRotateConfig(false);
                        }
                      }}
                      disabled={savingRotateConfig}
                      label="Display The Collection showcase on storefront"
                    />
                    <span className="text-xs font-medium text-[#1F2937] w-14">
                      {showcaseConfig?.showRotateShowcase !== false ? 'Display' : 'Hidden'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#1F2937]">Showcase Design Effects</p>
                    <p className="text-[11px] text-[#6B7280]">
                      Controls scroll fan-out animation, 3D card perspective, and soft shadows in{' '}
                      {showcaseConfig?.rotateHeading || 'The Collection.'}
                    </p>
                  </div>
                  <AdminSwitch
                    checked={showcaseConfig?.rotateEffectsEnabled !== false}
                    onChange={async (next) => {
                      setSavingRotateConfig(true);
                      try {
                        const res = await apiFetch<{ ok: boolean; config?: ShowcaseConfig }>(
                          '/api/admin/showcase/config',
                          {
                            method: 'PUT',
                            authScope: 'admin',
                            body: JSON.stringify({ rotateEffectsEnabled: next }),
                          }
                        );
                        if (res?.config) {
                          setShowcaseConfig(res.config);
                        } else {
                          setShowcaseConfig((prev) =>
                            prev ? { ...prev, rotateEffectsEnabled: next } : prev
                          );
                        }
                        window.dispatchEvent(new Event('obkd:showcase-updated'));
                        showToast(
                          next ? 'Showcase design effects turned on' : 'Showcase design effects turned off',
                          'success'
                        );
                      } catch (err: any) {
                        showToast(err?.message || 'Failed to update design effects', 'error');
                      } finally {
                        setSavingRotateConfig(false);
                      }
                    }}
                    disabled={savingRotateConfig}
                  />
                </div>
              </AdminCard>

              <AdminModal
                open={rotateNameModalOpen}
                onClose={() => setRotateNameModalOpen(false)}
                title="Change Showcase Name"
                subtitle={`Update the heading and labels displayed above ${showcaseConfig?.rotateHeading || 'The Collection.'}.`}
                maxWidth="max-w-md"
              >
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingRotateConfig(true);
                    try {
                      const res = await apiFetch<{ ok: boolean; config?: ShowcaseConfig }>(
                        '/api/admin/showcase/config',
                        {
                          method: 'PUT',
                          authScope: 'admin',
                          body: JSON.stringify({
                            rotateEyebrow: rotateNameDraft.rotateEyebrow.trim(),
                            rotateHeading: rotateNameDraft.rotateHeading.trim() || 'The Collection.',
                            rotateSubtitle: rotateNameDraft.rotateSubtitle.trim(),
                          }),
                        }
                      );
                      if (res?.config) setShowcaseConfig(res.config);
                      window.dispatchEvent(new Event('obkd:showcase-updated'));
                      setRotateNameModalOpen(false);
                      showToast('Showcase name updated live', 'success');
                    } catch (err: any) {
                      showToast(err?.message || 'Failed to update showcase name', 'error');
                    } finally {
                      setSavingRotateConfig(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <AdminInput
                    label="Showcase Name / Heading"
                    value={rotateNameDraft.rotateHeading}
                    onChange={(e) =>
                      setRotateNameDraft((prev) => ({ ...prev, rotateHeading: e.target.value }))
                    }
                    placeholder="The Collection."
                    required
                  />
                  <AdminInput
                    label="Small Top Label (Eyebrow)"
                    value={rotateNameDraft.rotateEyebrow}
                    onChange={(e) =>
                      setRotateNameDraft((prev) => ({ ...prev, rotateEyebrow: e.target.value }))
                    }
                    placeholder="Outfits By KD · Hoodie Studio"
                  />
                  <AdminInput
                    label="Subtitle Line"
                    value={rotateNameDraft.rotateSubtitle}
                    onChange={(e) =>
                      setRotateNameDraft((prev) => ({ ...prev, rotateSubtitle: e.target.value }))
                    }
                    placeholder="Tap any card — it rotates to the front."
                  />
                  <div className="flex justify-end gap-2 pt-2">
                    <AdminButton
                      type="button"
                      variant="outline"
                      onClick={() => setRotateNameModalOpen(false)}
                    >
                      Cancel
                    </AdminButton>
                    <AdminButton type="submit" disabled={savingRotateConfig}>
                      {savingRotateConfig ? 'Saving...' : 'Save Name'}
                    </AdminButton>
                  </div>
                </form>
              </AdminModal>

              {/* Admin Account Profile & Password */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingProfile(true);
                  try {
                    const res = await apiFetch<{
                      token: string;
                      staff: StaffUser;
                      supabaseSession?: { access_token: string; refresh_token: string } | null;
                    }>('/api/admin/auth/profile', {
                      method: 'PUT',
                      authScope: 'admin',
                      body: JSON.stringify(adminProfile),
                    });
                    if (res.supabaseSession && supabase) {
                      await supabase.auth.setSession(res.supabaseSession).catch(() => {});
                    }
                    setAdminMemoryToken(res.token);
                    setStaff(res.staff);
                    setAdminProfile({ name: res.staff.name, email: res.staff.email, new_password: '' });
                    await loadTab();
                    showToast('Admin credentials updated', 'success');
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to update credentials', 'error');
                  } finally {
                    setSavingProfile(false);
                  }
                }}
              >
                <AdminCard className="p-5 sm:p-6 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Admin Login Credentials</h3>
                    <p className="text-xs text-[#6B7280]">Update your admin display name, email, or change password.</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <AdminInput
                      label="Admin Name"
                      required
                      value={adminProfile.name}
                      onChange={(e) => setAdminProfile({ ...adminProfile, name: e.target.value })}
                    />
                    <AdminInput
                      label="Admin Email"
                      type="email"
                      required
                      value={adminProfile.email}
                      onChange={(e) => setAdminProfile({ ...adminProfile, email: e.target.value })}
                    />
                    <AdminInput
                      label="New Password (8+ chars, optional)"
                      type="password"
                      minLength={8}
                      value={adminProfile.new_password}
                      onChange={(e) => setAdminProfile({ ...adminProfile, new_password: e.target.value })}
                      placeholder="Leave blank to keep current"
                    />
                  </div>
                  <div className="flex justify-end">
                    <AdminButton type="submit" variant="outline" disabled={savingProfile}>
                      {savingProfile ? 'Updating...' : 'Update Credentials'}
                    </AdminButton>
                  </div>
                </AdminCard>
              </form>

              {/* Shipping Zones */}
              <AdminCard className="p-5 sm:p-6 space-y-4">
                <h3 className="text-sm font-semibold text-[#1F2937]">Pakistan City Shipping Zones</h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <input
                    placeholder="City"
                    value={newZone.city}
                    onChange={(e) => setNewZone({ ...newZone, city: e.target.value })}
                    className="min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  />
                  <input
                    placeholder="Province"
                    value={newZone.province}
                    onChange={(e) => setNewZone({ ...newZone, province: e.target.value })}
                    className="min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  />
                  <input
                    type="number"
                    placeholder="Rate (Rs.)"
                    value={newZone.base_rate}
                    onChange={(e) => setNewZone({ ...newZone, base_rate: Number(e.target.value) })}
                    className="min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  />
                  <input
                    placeholder="Est Days"
                    value={newZone.estimated_days}
                    onChange={(e) => setNewZone({ ...newZone, estimated_days: e.target.value })}
                    className="min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  />
                  <AdminButton
                    size="sm"
                    onClick={async () => {
                      if (!newZone.city.trim()) return;
                      try {
                        await apiFetch('/api/admin/shipping-zones', {
                          method: 'POST',
                          authScope: 'admin',
                          body: JSON.stringify(newZone),
                        });
                        setNewZone({ ...newZone, city: '' });
                        showToast('Shipping zone added', 'success');
                        await Promise.all([loadTab(), refreshBootstrap()]);
                      } catch (err: any) {
                        showToast(err?.message || 'Failed to add shipping zone', 'error');
                      }
                    }}
                  >
                    Add City Rate
                  </AdminButton>
                </div>
                <div className="divide-y divide-[#E8E8E8] text-xs tabular-nums">
                  {(settingsData.shippingZones || []).map((z: ShippingZone) => (
                    <div key={z.id} className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#1F2937] font-medium min-w-0">
                        {z.city} ({z.province}) · <span className="text-[#6B7280] font-normal">{z.estimated_days}</span>
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-[#1F2937]">
                          Rs. {z.base_rate} (Free ≥ Rs. {z.free_shipping_above})
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete ${z.city} shipping zone`}
                          title="Delete shipping zone"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/admin/shipping-zones/${z.id}`, {
                                method: 'DELETE',
                                authScope: 'admin',
                              });
                              showToast(`Removed ${z.city} shipping zone`, 'success');
                              await Promise.all([loadTab(), refreshBootstrap()]);
                            } catch (err: any) {
                              showToast(err?.message || 'Failed to delete shipping zone', 'error');
                            }
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E8E8E8] text-[#6B7280] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </AdminCard>

              {/* Staff Accounts & Audit Log */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <AdminCard className="p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#1F2937]">Staff Accounts &amp; Roles</h3>
                      <p className="text-[11px] text-[#6B7280] mt-0.5">
                        Add, update role, or remove manager and staff accounts.
                      </p>
                    </div>
                    <AdminBadge tone="neutral">
                      {(settingsData.staff || []).length} member(s)
                    </AdminBadge>
                  </div>
                  {staff.role === 'owner' && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setStaffFormError(null);
                        const payload = {
                          name: newStaff.name.trim(),
                          email: newStaff.email.trim().toLowerCase(),
                          password: newStaff.password,
                          role: newStaff.role,
                        };
                        if (!payload.name || !payload.email) {
                          setStaffFormError('Please enter both name and email address.');
                          return;
                        }
                        if (payload.password.length < 8) {
                          setStaffFormError('Password must be at least 8 characters.');
                          return;
                        }
                        setAddingStaff(true);
                        try {
                          await apiFetch('/api/admin/staff', {
                            method: 'POST',
                            authScope: 'admin',
                            body: JSON.stringify(payload),
                          });
                          setNewStaff({ name: '', email: '', password: '', role: 'manager' });
                          showToast(`Added ${payload.name} as ${payload.role}`, 'success');
                          await loadTab();
                        } catch (err: any) {
                          const msg = err?.message || 'Failed to add manager/staff account.';
                          setStaffFormError(msg);
                          showToast(msg, 'error');
                        } finally {
                          setAddingStaff(false);
                        }
                      }}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3"
                    >
                      <input
                        placeholder="Full Name"
                        required
                        value={newStaff.name}
                        onChange={(e) => {
                          setStaffFormError(null);
                          setNewStaff({ ...newStaff, name: e.target.value });
                        }}
                        className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937]"
                      />
                      <input
                        placeholder="Email Address"
                        type="email"
                        required
                        value={newStaff.email}
                        onChange={(e) => {
                          setStaffFormError(null);
                          setNewStaff({ ...newStaff, email: e.target.value });
                        }}
                        className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937]"
                      />
                      <input
                        placeholder="Password (min 8 chars)"
                        type="password"
                        required
                        minLength={8}
                        value={newStaff.password}
                        onChange={(e) => {
                          setStaffFormError(null);
                          setNewStaff({ ...newStaff, password: e.target.value });
                        }}
                        className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937]"
                      />
                      <select
                        value={newStaff.role}
                        onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value as 'owner' | 'manager' | 'staff' })}
                        className="min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937]"
                        aria-label="Account role"
                      >
                        <option value="manager">Manager</option>
                        <option value="staff">Staff</option>
                        <option value="owner">Owner</option>
                      </select>
                      {staffFormError && (
                        <div className="sm:col-span-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[11px] font-medium text-[#DC2626]">
                          {staffFormError}
                        </div>
                      )}
                      <AdminButton type="submit" size="sm" disabled={addingStaff} className="sm:col-span-2">
                        <Plus className="h-3.5 w-3.5" />
                        {addingStaff ? 'Adding Account...' : `Add ${newStaff.role === 'owner' ? 'Owner' : newStaff.role === 'manager' ? 'Manager' : 'Staff Member'}`}
                      </AdminButton>
                    </form>
                  )}
                  <div className="divide-y divide-[#E8E8E8] text-xs">
                    {(settingsData.staff || []).length === 0 ? (
                      <p className="py-3 text-[#6B7280]">No staff or manager accounts added yet.</p>
                    ) : (
                      (settingsData.staff || []).map((st: StaffUser) => {
                        const isSelf = st.id === staff.id;
                        const isBusy = updatingStaffId === st.id;
                        return (
                          <div key={st.id} className="py-2.5 flex flex-wrap justify-between items-center gap-2">
                            <div className="min-w-0">
                              <p className="text-[#1F2937] font-medium truncate">
                                {st.name}{' '}
                                {isSelf && (
                                  <span className="ml-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                                    (You)
                                  </span>
                                )}
                                {!st.is_active && (
                                  <span className="ml-1.5 inline-flex items-center rounded border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 text-[10px] font-medium text-[#DC2626]">
                                    Inactive
                                  </span>
                                )}
                              </p>
                              <p className="text-[#6B7280] font-normal truncate">{st.email}</p>
                            </div>
                            {staff.role === 'owner' ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <select
                                  value={st.role}
                                  disabled={isSelf || isBusy}
                                  aria-label={`Role for ${st.name}`}
                                  onChange={async (e) => {
                                    const nextRole = e.target.value as 'owner' | 'manager' | 'staff';
                                    setUpdatingStaffId(st.id);
                                    try {
                                      await apiFetch(`/api/admin/staff/${st.id}`, {
                                        method: 'PATCH',
                                        authScope: 'admin',
                                        body: JSON.stringify({ role: nextRole }),
                                      });
                                      showToast(`Updated ${st.name}'s role to ${nextRole}`, 'success');
                                      await loadTab();
                                    } catch (err: any) {
                                      showToast(err?.message || 'Failed to update role', 'error');
                                    } finally {
                                      setUpdatingStaffId(null);
                                    }
                                  }}
                                  className="h-7 rounded-md border border-[#E8E8E8] bg-white px-2 text-[11px] font-medium text-[#1F2937] disabled:opacity-60 disabled:cursor-not-allowed"
                                >
                                  <option value="manager">Manager</option>
                                  <option value="staff">Staff</option>
                                  <option value="owner">Owner</option>
                                </select>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setUpdatingStaffId(st.id);
                                      try {
                                        await apiFetch(`/api/admin/staff/${st.id}`, {
                                          method: 'PATCH',
                                          authScope: 'admin',
                                          body: JSON.stringify({ is_active: st.is_active ? 0 : 1 }),
                                        });
                                        showToast(
                                          st.is_active ? `Deactivated ${st.name}` : `Reactivated ${st.name}`,
                                          'success'
                                        );
                                        await loadTab();
                                      } catch (err: any) {
                                        showToast(err?.message || 'Failed to update account status', 'error');
                                      } finally {
                                        setUpdatingStaffId(null);
                                      }
                                    }}
                                    className="h-7 rounded-md border border-[#E8E8E8] bg-white px-2 text-[11px] font-medium text-[#4B5563] hover:bg-[#F7F7F8] disabled:opacity-50 cursor-pointer"
                                  >
                                    {st.is_active ? 'Disable' : 'Enable'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isSelf || isBusy}
                                  title={isSelf ? 'You cannot delete your own account' : `Delete ${st.name}`}
                                  aria-label={`Delete ${st.name}`}
                                  onClick={() => setDeletingStaff(st)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E8E8E8] text-[#6B7280] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <AdminBadge tone="neutral">{st.role}</AdminBadge>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </AdminCard>

                <AdminCard className="p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#1F2937]">Recent Activity Log</h3>
                  <div className="divide-y divide-[#E8E8E8] text-xs max-h-64 overflow-y-auto">
                    {(settingsData.auditLogs || []).map((log: any) => (
                      <div key={log.id} className="py-2.5">
                        <p className="font-medium text-[#1F2937]">
                          {log.action} · {log.entity_type} {log.entity_id || ''}
                        </p>
                        <p className="text-[#6B7280]">
                          {log.staff_email} · {new Date(log.created_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </AdminCard>
              </div>

              {/* Customer Accounts & Recent Logins */}
              <AdminCard className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2937]">Customer Accounts &amp; Recent Logins</h3>
                    <p className="text-xs text-[#6B7280]">
                      Saved customer accounts and sign-ins via Email, Google, or Apple.
                    </p>
                  </div>
                  <AdminBadge tone="neutral">
                    {(settingsData.customerAccounts || []).length} saved account(s)
                  </AdminBadge>
                </div>

                {(settingsData.customerLoginLogs || []).length > 0 && (
                  <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                      Latest Sign-In Activity
                    </p>
                    <div className="divide-y divide-[#E8E8E8] text-xs max-h-48 overflow-y-auto">
                      {(settingsData.customerLoginLogs || []).map((ev: any) => (
                        <div key={ev.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[#1F2937]">
                            <strong className="font-medium">{ev.name || ev.email}</strong>{' '}
                            <span className="text-[#6B7280]">({ev.email})</span>
                          </span>
                          <span className="inline-flex items-center gap-2 text-[11px] text-[#6B7280]">
                            <AdminBadge tone="success">{ev.method || 'Email'}</AdminBadge>
                            <span>{new Date(ev.created_at).toLocaleString()}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(settingsData.customerAccounts || []).length === 0 ? (
                  <p className="text-xs text-[#6B7280]">
                    No customer accounts have signed in yet. Accounts created via Email, Google, or Apple appear here automatically.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                        <tr>
                          <th className="p-2.5">Name</th>
                          <th className="p-2.5">Email</th>
                          <th className="p-2.5">Phone</th>
                          <th className="p-2.5">Orders</th>
                          <th className="p-2.5">Last Active</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E8E8]">
                        {(settingsData.customerAccounts || []).map((c: any) => (
                          <tr key={c.id} className="hover:bg-[#F7F7F8]">
                            <td className="p-2.5 font-medium text-[#1F2937]">{c.name}</td>
                            <td className="p-2.5 text-[#4B5563]">{c.email}</td>
                            <td className="p-2.5 text-[#6B7280]">{c.phone || '—'}</td>
                            <td className="p-2.5 text-[#1F2937]">{c.orders_count || 0}</td>
                            <td className="p-2.5 text-[#6B7280]">
                              {c.updated_at ? new Date(c.updated_at).toLocaleString() : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </AdminCard>

              {staff.role === 'owner' && (() => {
                const demoOrdersList: Array<{ id: number; order_number: string }> = Array.isArray(settingsData.demoOrders)
                  ? settingsData.demoOrders
                  : [];
                const demoCount = Number(settingsData.demoOrdersCount ?? demoOrdersList.length);
                return (
                  <AdminCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#1F2937]">Launch Readiness — Sample Demo Orders</h3>
                        <AdminBadge tone={demoCount > 0 ? 'warning' : 'success'}>
                          {demoCount > 0 ? `${demoCount} found` : 'Store Clean'}
                        </AdminBadge>
                      </div>
                      {demoCount > 0 ? (
                        <p className="text-xs text-[#6B7280]">
                          Found sample demo order(s):{' '}
                          <span className="font-mono font-semibold text-[#1F2937]">
                            {demoOrdersList.map((d) => d.order_number).join(', ')}
                          </span>
                          . Clear them before going live — real customer orders will not be touched.
                        </p>
                      ) : (
                        <p className="text-xs text-[#6B7280]">
                          No sample demo orders remaining. To remove any individual test order, open Orders and click its delete icon.
                        </p>
                      )}
                    </div>
                    {demoCount > 0 ? (
                      <AdminButton
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => setConfirmClearDemoOpen(true)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear Demo Orders ({demoCount})
                      </AdminButton>
                    ) : (
                      <AdminButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => selectTab('orders')}
                      >
                        Open Orders
                      </AdminButton>
                    )}
                  </AdminCard>
                );
              })()}
            </div>
          )}

          {/* 8. PENDING PAYMENTS */}
          {tab === 'payments' && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Payment Operations"
                title={`Pending Payments (${pendingPayments.length})`}
                actions={
                  <AdminButton size="sm" variant="outline" onClick={loadTab}>
                    Refresh Queue
                  </AdminButton>
                }
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <AdminCard className="p-4">
                  <p className="text-xs font-medium text-[#6B7280]">Awaiting Verification</p>
                  <p className="text-2xl font-semibold text-[#1F2937] mt-1 tabular-nums">
                    {pendingCounts.awaitingVerification}
                  </p>
                </AdminCard>
                <AdminCard className="p-4">
                  <p className="text-xs font-medium text-[#6B7280]">Pending Customer Transfer</p>
                  <p className="text-2xl font-semibold text-[#1F2937] mt-1 tabular-nums">{pendingCounts.pending}</p>
                </AdminCard>
                <AdminCard className="p-4">
                  <p className="text-xs font-medium text-[#6B7280]">Failed / Rejected</p>
                  <p className="text-2xl font-semibold text-[#DC2626] mt-1 tabular-nums">{pendingCounts.failed}</p>
                </AdminCard>
              </div>

              {pendingPayments.length === 0 ? (
                <AdminCard className="p-10 text-center space-y-2">
                  <ShieldCheck className="h-8 w-8 text-[#15803D] mx-auto" />
                  <p className="text-sm font-semibold text-[#1F2937]">All Payments Verified</p>
                  <p className="text-xs text-[#6B7280]">No pending bank transfer proofs or unpaid gateway orders.</p>
                </AdminCard>
              ) : (
                <AdminCard className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                        <tr>
                          <th className="p-3.5">Order</th>
                          <th className="p-3.5">Customer</th>
                          <th className="p-3.5">Amount</th>
                          <th className="p-3.5">Transaction ID & Status</th>
                          <th className="p-3.5">Screenshot</th>
                          <th className="p-3.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E8E8]">
                        {pendingPayments.map((o) => {
                          const meta = getPaymentStatusMeta(o.payment_status, o.payment_method);
                          return (
                            <tr key={o.id} className="hover:bg-[#F7F7F8] align-top">
                              <td className="p-3.5 space-y-1">
                                <p className="font-mono font-semibold text-[#1F2937]">{o.order_number}</p>
                                <p className="text-[11px] uppercase text-[#6B7280]">{o.payment_method}</p>
                                {o.payment_deadline && (
                                  <p className="text-[10px] text-[#6B7280] flex items-center gap-1">
                                    <Clock className="h-3 w-3" />
                                    Due {new Date(o.payment_deadline).toLocaleString()}
                                  </p>
                                )}
                              </td>
                              <td className="p-3.5 space-y-0.5">
                                <p className="font-medium text-[#1F2937]">{o.shipping_address?.name || o.email}</p>
                                <p className="text-[#6B7280]">{o.phone}</p>
                                <p className="text-[#6B7280]">{o.shipping_address?.city}</p>
                              </td>
                              <td className="p-3.5 font-semibold text-[#1F2937]">{formatMoney(o.total, 'PKR')}</td>
                              <td className="p-3.5 space-y-1.5">
                                <AdminBadge tone={meta.tone === 'success' ? 'success' : meta.tone === 'danger' ? 'danger' : 'neutral'}>
                                  {meta.label}
                                </AdminBadge>
                                <p className="font-mono text-[#1F2937]">
                                  {o.payment_reference || o.gateway_transaction_id || 'Not submitted yet'}
                                </p>
                                {o.payment_rejected_reason && (
                                  <p className="text-[11px] text-[#DC2626]">Rejected: {o.payment_rejected_reason}</p>
                                )}
                              </td>
                              <td className="p-3.5">
                                {o.payment_proof_signed_url ? (
                                  <button
                                    type="button"
                                    onClick={() => setProofPreviewUrl(o.payment_proof_signed_url || null)}
                                    className="rounded-lg border border-[#E8E8E8] bg-white p-1 hover:border-[#1F2937] cursor-pointer text-left"
                                  >
                                    <img
                                      src={o.payment_proof_signed_url}
                                      alt={`Receipt ${o.order_number}`}
                                      className="h-14 w-14 rounded object-cover"
                                    />
                                    <span className="block text-[10px] font-medium text-[#1F2937] underline text-center mt-0.5">
                                      View
                                    </span>
                                  </button>
                                ) : (
                                  <span className="text-[#6B7280]">No screenshot</span>
                                )}
                              </td>
                              <td className="p-3.5 text-right">
                                <div className="inline-flex flex-wrap justify-end gap-2">
                                  <AdminButton size="sm" onClick={() => setApprovingOrder(o)}>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Mark as Paid</span>
                                  </AdminButton>
                                  <AdminButton
                                    size="sm"
                                    variant="danger"
                                    onClick={() => {
                                      setRejectReason('');
                                      setRejectingOrder(o);
                                    }}
                                  >
                                    Reject
                                  </AdminButton>
                                  <AdminButton
                                    size="sm"
                                    variant="outline"
                                    onClick={async () => {
                                      try {
                                        await apiFetch(`/api/admin/payments/${o.id}/remind`, {
                                          method: 'POST',
                                          authScope: 'admin',
                                        });
                                        showToast(`Payment reminder logged for ${o.order_number}`, 'success');
                                        await loadTab();
                                      } catch (err: any) {
                                        showToast(err.message, 'error');
                                      }
                                    }}
                                  >
                                    Remind
                                  </AdminButton>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </AdminCard>
              )}
            </div>
          )}

          {/* 9. INVENTORY */}
          {tab === 'inventory' && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Stock Control"
                title="Inventory Matrix"
                actions={
                  orphanInventoryCount > 0 ? (
                    <AdminButton
                      variant="outline"
                      size="sm"
                      disabled={cleaningOrphans}
                      onClick={async () => {
                        setCleaningOrphans(true);
                        try {
                          const res = await apiFetch<any>('/api/admin/inventory/cleanup-orphans', {
                            method: 'DELETE',
                            authScope: 'admin',
                          });
                          showToast(
                            `Removed ${res?.deleted ?? orphanInventoryCount} deleted/dummy stock rows`,
                            'success'
                          );
                          await loadTab();
                          await refreshBootstrap();
                          window.dispatchEvent(new Event('obkd:catalog-updated'));
                        } catch (err: any) {
                          showToast(err?.message || 'Failed to clean dummy stock rows', 'error');
                        } finally {
                          setCleaningOrphans(false);
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {cleaningOrphans
                        ? 'Cleaning...'
                        : `Clean ${orphanInventoryCount} Dummy/Deleted Rows`}
                    </AdminButton>
                  ) : null
                }
              />
              <AdminCard className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                      <tr>
                        <th className="p-3.5">SKU</th>
                        <th className="p-3.5">Product & Variant</th>
                        <th className="p-3.5">Available</th>
                        <th className="p-3.5">Adjust Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E8E8]">
                      {inventoryItems.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-8 text-center text-xs text-[#6B7280]">
                            No uploaded product inventory found yet. Add a product in Products to manage live stock here.
                          </td>
                        </tr>
                      ) : (
                        inventoryItems.map((it) => {
                          const draftVal = inventoryDrafts[it.id] ?? String(it.stock_quantity ?? 0);
                          const parsedDraft = Math.max(0, Math.floor(Number(draftVal)));
                          const isValid = draftVal !== '' && Number.isFinite(parsedDraft);
                          const isDirty = isValid && parsedDraft !== Number(it.stock_quantity ?? 0);
                          const isBusy = adjustingVariantId === it.id;

                          const saveStock = async (nextQty: number) => {
                            const clamped = Math.max(0, Math.floor(Number(nextQty)));
                            if (!Number.isFinite(clamped)) return;
                            setAdjustingVariantId(it.id);
                            try {
                              await apiFetch(`/api/admin/inventory/${it.id}`, {
                                method: 'PATCH',
                                authScope: 'admin',
                                body: JSON.stringify({ stock_quantity: clamped, reason: 'manual_stock_adjust' }),
                              });
                              setInventoryItems((prev) =>
                                prev.map((row) =>
                                  row.id === it.id ? { ...row, stock_quantity: clamped } : row
                                )
                              );
                              setInventoryDrafts((prev) => ({ ...prev, [it.id]: String(clamped) }));
                              showToast(`Updated ${it.sku} stock to ${clamped}`, 'success');
                              window.dispatchEvent(new Event('obkd:catalog-updated'));
                              await refreshBootstrap();
                              await loadTab();
                            } catch (err: any) {
                              showToast(err?.message || 'Failed to update stock', 'error');
                            } finally {
                              setAdjustingVariantId(null);
                            }
                          };

                          return (
                            <tr key={it.id} className="hover:bg-[#F7F7F8]">
                              <td className="p-3.5 font-mono font-medium text-[#1F2937]">{it.sku}</td>
                              <td className="p-3.5 text-[#1F2937]">
                                <span className="font-medium">{it.product_title}</span> ·{' '}
                                <span className="text-[#6B7280]">
                                  {it.option1} {it.option2}
                                </span>
                              </td>
                              <td className="p-3.5">
                                <AdminBadge tone={it.stock_quantity === 0 ? 'danger' : it.stock_quantity <= 5 ? 'neutral' : 'success'}>
                                  {it.stock_quantity}
                                </AdminBadge>
                              </td>
                              <td className="p-3.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    aria-label="Decrease stock"
                                    onClick={() => {
                                      const cur = Number.isFinite(parsedDraft) ? parsedDraft : Number(it.stock_quantity ?? 0);
                                      setInventoryDrafts((prev) => ({
                                        ...prev,
                                        [it.id]: String(Math.max(0, cur - 1)),
                                      }));
                                    }}
                                    className="flex h-[34px] w-[30px] items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-sm font-medium text-[#1F2937] hover:bg-[#F3F4F6] disabled:opacity-50 cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    disabled={isBusy}
                                    value={draftVal}
                                    onChange={(e) =>
                                      setInventoryDrafts((prev) => ({
                                        ...prev,
                                        [it.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && isValid && isDirty) {
                                        e.preventDefault();
                                        saveStock(parsedDraft);
                                      }
                                    }}
                                    className="w-20 min-h-[34px] rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-center text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    aria-label="Increase stock"
                                    onClick={() => {
                                      const cur = Number.isFinite(parsedDraft) ? parsedDraft : Number(it.stock_quantity ?? 0);
                                      setInventoryDrafts((prev) => ({
                                        ...prev,
                                        [it.id]: String(cur + 1),
                                      }));
                                    }}
                                    className="flex h-[34px] w-[30px] items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-sm font-medium text-[#1F2937] hover:bg-[#F3F4F6] disabled:opacity-50 cursor-pointer"
                                  >
                                    +
                                  </button>
                                  <AdminButton
                                    type="button"
                                    size="sm"
                                    variant={isDirty ? 'primary' : 'outline'}
                                    disabled={isBusy || !isValid || !isDirty}
                                    onClick={() => saveStock(parsedDraft)}
                                  >
                                    {isBusy ? 'Saving...' : 'Adjust'}
                                  </AdminButton>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </AdminCard>

              <AdminCard className="p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1F2937]">Recent Stock History</h3>
                <div className="divide-y divide-[#E8E8E8] text-xs tabular-nums">
                  {stockHistory.length === 0 ? (
                    <p className="py-2 text-[#6B7280]">No stock adjustments recorded yet.</p>
                  ) : (
                    stockHistory.map((h) => (
                      <div key={h.id} className="py-2.5 flex justify-between gap-2">
                        <span className="text-[#1F2937]">
                          {h.product_title} ({h.sku}) · <span className="text-[#6B7280]">{h.reason}</span>
                        </span>
                        <span className="font-mono font-medium text-[#1F2937]">
                          {h.previous_qty} → {h.new_qty} ({h.delta > 0 ? `+${h.delta}` : h.delta})
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </AdminCard>
            </div>
          )}

          {/* 10. COLLECTIONS */}
          {tab === 'collections' && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Curated Editions"
                title="Collections"
                actions={
                  <AdminButton
                    size="sm"
                    onClick={() =>
                      setEditingCollection({
                        title: '',
                        slug: '',
                        description: '',
                        image: '',
                        type: 'automatic',
                        rules: [{ field: 'price', operator: 'lt', value: 10000 }],
                        product_ids: [],
                      })
                    }
                  >
                    <Plus className="h-4 w-4" />
                    <span>New Collection</span>
                  </AdminButton>
                }
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {collectionsList.map((c) => (
                  <AdminCard key={c.id} hoverable className="p-5 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-sm text-[#1F2937]">{c.title}</h3>
                        <AdminBadge tone="neutral">{c.type}</AdminBadge>
                      </div>
                      <p className="text-xs text-[#6B7280]">{c.description}</p>
                      <p className="text-[11px] font-mono text-[#6B7280]">/collection/{c.slug}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <AdminButton size="sm" variant="outline" onClick={() => setEditingCollection(c)}>
                        Edit
                      </AdminButton>
                      <AdminButton
                        size="sm"
                        variant="danger"
                        aria-label={`Delete ${c.title}`}
                        title="Delete collection"
                        onClick={() => setDeletingCollection(c)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </AdminButton>
                    </div>
                  </AdminCard>
                ))}
              </div>
            </div>
          )}

          {/* 11. CUSTOMERS */}
          {tab === 'customers' && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Client Directory"
                title="Customers"
                actions={
                  <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-white p-1 text-xs">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'vip', label: 'VIP (Rs. 15k+)' },
                      { id: 'repeat', label: 'Repeat (2+)' },
                      { id: 'new', label: 'New' },
                    ].map((seg) => (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setCustomerSegment(seg.id as any)}
                        className={`rounded-md px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                          customerSegment === seg.id ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
                        }`}
                      >
                        {seg.label}
                      </button>
                    ))}
                  </div>
                }
              />
              <AdminCard className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                      <tr>
                        <th className="p-3.5">Customer</th>
                        <th className="p-3.5">Phone</th>
                        <th className="p-3.5">Orders</th>
                        <th className="p-3.5">Total Spent</th>
                        <th className="p-3.5">Store Credit</th>
                        <th className="p-3.5">Tags</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E8E8]">
                      {customersList
                        .filter((c) => {
                          if (customerSegment === 'vip') return c.total_spent >= 15000;
                          if (customerSegment === 'repeat') return c.orders_count >= 2;
                          if (customerSegment === 'new') return c.orders_count <= 1;
                          return true;
                        })
                        .map((c) => (
                          <tr key={c.id} className="hover:bg-[#F7F7F8]">
                            <td className="p-3.5">
                              <p className="font-semibold text-[#1F2937]">{c.name}</p>
                              <p className="text-[#6B7280]">{c.email}</p>
                            </td>
                            <td className="p-3.5 text-[#1F2937]">{c.phone}</td>
                            <td className="p-3.5 text-[#1F2937]">{c.orders_count}</td>
                            <td className="p-3.5 font-semibold text-[#1F2937]">{formatMoney(c.total_spent, 'PKR')}</td>
                            <td className="p-3.5 font-mono text-[#15803D]">{formatMoney(c.store_credit || 0, 'PKR')}</td>
                            <td className="p-3.5 text-[#6B7280]">{(c.tags || []).join(', ') || '—'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </AdminCard>
            </div>
          )}

          {/* 12. DISCOUNTS & GIFT CARDS */}
          {tab === 'discounts' && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader eyebrow="Promotions" title="Discounts & Gift Cards" />
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/discounts', {
                        method: 'POST',
                        authScope: 'admin',
                        body: JSON.stringify({
                          ...newDiscount,
                          usage_limit: Math.max(1, Number(newDiscount.usage_limit || 1)),
                          per_customer_limit: 1,
                        }),
                      });
                      setNewDiscount({ code: '', type: 'percentage', value: 15, min_order: 3000, usage_limit: 1 });
                      showToast('Discount code created', 'success');
                      await loadTab();
                    } catch (err: any) {
                      showToast(err?.message || 'Failed to create discount code', 'error');
                    }
                  }}
                  className="lg:col-span-4"
                >
                  <AdminCard className="p-5 space-y-4">
                    <h3 className="text-sm font-semibold text-[#1F2937]">Create Discount Code</h3>
                    <AdminInput
                      label="Code"
                      required
                      value={newDiscount.code}
                      onChange={(e) => setNewDiscount({ ...newDiscount, code: e.target.value.toUpperCase() })}
                      placeholder="SUMMER20"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <AdminSelect
                        label="Type"
                        value={newDiscount.type}
                        onChange={(e) => setNewDiscount({ ...newDiscount, type: e.target.value })}
                      >
                        <option value="percentage">Percentage (%)</option>
                        <option value="fixed">Fixed (Rs.)</option>
                        <option value="free_shipping">Free Shipping</option>
                        <option value="bogo">BOGO</option>
                      </AdminSelect>
                      <AdminInput
                        label="Value"
                        type="number"
                        value={newDiscount.value}
                        onChange={(e) => setNewDiscount({ ...newDiscount, value: Number(e.target.value) })}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <AdminInput
                        label="Min Order (Rs.)"
                        type="number"
                        value={newDiscount.min_order}
                        onChange={(e) => setNewDiscount({ ...newDiscount, min_order: Number(e.target.value) })}
                      />
                      <AdminInput
                        label="Usage Limit (1 = One-time)"
                        type="number"
                        min={1}
                        value={newDiscount.usage_limit}
                        onChange={(e) => setNewDiscount({ ...newDiscount, usage_limit: Math.max(1, Number(e.target.value || 1)) })}
                      />
                    </div>
                    <p className="text-[11px] text-[#6B7280] -mt-1">
                      Default is 1 use total (one-time code). Each customer can only use a code once.
                    </p>
                    <AdminButton type="submit" className="w-full">
                      Create Code
                    </AdminButton>
                  </AdminCard>
                </form>

                <div className="lg:col-span-8 space-y-4">
                  <AdminCard className="overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                          <tr>
                            <th className="p-3.5">Code</th>
                            <th className="p-3.5">Type</th>
                            <th className="p-3.5">Value</th>
                            <th className="p-3.5">Used</th>
                            <th className="p-3.5">Status</th>
                            <th className="p-3.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8E8E8]">
                          {discounts.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="p-6 text-center text-xs text-[#6B7280]">
                                No discount codes created yet.
                              </td>
                            </tr>
                          ) : (
                            discounts.map((d) => {
                              const isExhausted = Boolean(d.usage_limit) && Number(d.used_count || 0) >= Number(d.usage_limit);
                              return (
                                <tr key={d.id} className="hover:bg-[#F7F7F8]">
                                  <td className="p-3.5 font-mono font-semibold text-[#1F2937]">{d.code}</td>
                                  <td className="p-3.5 capitalize text-[#4B5563]">{String(d.type || '').replace('_', ' ')}</td>
                                  <td className="p-3.5 text-[#1F2937]">
                                    {d.type === 'percentage' ? `${d.value}%` : d.type === 'free_shipping' ? 'Free Ship' : formatMoney(d.value, 'PKR')}
                                  </td>
                                  <td className="p-3.5 text-[#6B7280]">
                                    {d.used_count || 0} / {d.usage_limit || '∞'}
                                  </td>
                                  <td className="p-3.5">
                                    {isExhausted ? (
                                      <AdminBadge tone="danger">
                                        {Number(d.usage_limit) === 1 ? 'Used (One-time)' : 'Limit Reached'}
                                      </AdminBadge>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await apiFetch(`/api/admin/discounts/${d.id}`, {
                                              method: 'PATCH',
                                              authScope: 'admin',
                                              body: JSON.stringify({ is_active: !d.is_active }),
                                            });
                                            showToast(d.is_active ? `Paused ${d.code}` : `Activated ${d.code}`, 'success');
                                            await loadTab();
                                          } catch (err: any) {
                                            showToast(err?.message || 'Failed to update discount code', 'error');
                                          }
                                        }}
                                        className="cursor-pointer"
                                      >
                                        <AdminBadge tone={d.is_active ? 'success' : 'neutral'}>
                                          {d.is_active ? 'Active' : 'Paused'}
                                        </AdminBadge>
                                      </button>
                                    )}
                                  </td>
                                  <td className="p-3.5 text-right">
                                    <button
                                      type="button"
                                      aria-label={`Delete discount code ${d.code}`}
                                      title="Delete discount code"
                                      onClick={() => setDeletingDiscount(d)}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E8E8] text-[#6B7280] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </AdminCard>

                  <AdminCard className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#1F2937]">Gift Cards</h3>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={newGiftBalance}
                          onChange={(e) => setNewGiftBalance(Number(e.target.value))}
                          className="w-28 min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937]"
                        />
                        <AdminButton
                          size="sm"
                          onClick={async () => {
                            await apiFetch('/api/admin/gift-cards', {
                              method: 'POST',
                              authScope: 'admin',
                              body: JSON.stringify({ balance: newGiftBalance }),
                            });
                            showToast('Gift card issued', 'success');
                            await loadTab();
                          }}
                        >
                          Issue Gift Card
                        </AdminButton>
                      </div>
                    </div>
                    <div className="divide-y divide-[#E8E8E8] text-xs tabular-nums">
                      {giftCards.length === 0 ? (
                        <p className="py-6 text-center text-[#6B7280]">No gift cards issued yet.</p>
                      ) : (
                        giftCards.map((g) => (
                          <div key={g.id} className="py-2.5 flex items-center justify-between gap-3">
                            <span className="font-mono font-semibold text-[#1F2937]">{g.code}</span>
                            <div className="flex items-center gap-3">
                              <span className="text-[#4B5563]">
                                Balance: {formatMoney(g.balance, 'PKR')} / {formatMoney(g.initial_balance, 'PKR')}
                              </span>
                              <button
                                type="button"
                                aria-label={`Delete gift card ${g.code}`}
                                title="Delete gift card"
                                onClick={() => setDeletingGiftCard(g)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E8E8] text-[#6B7280] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </AdminCard>
                </div>
              </div>
            </div>
          )}

          {/* 13. REVIEWS */}
          {tab === 'reviews' && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Customer Feedback"
                title="Reviews Moderation"
                subtitle="Customer reviews publish live to your storefront and appear here so you can approve, hide, reply, or delete."
              />
              {reviewsList.length === 0 ? (
                <AdminCard className="p-8 text-center text-xs text-[#6B7280]">
                  No customer reviews submitted yet. Once a shopper submits a review on any product, it appears here and on the storefront.
                </AdminCard>
              ) : (
                <div className="space-y-3">
                  {reviewsList.map((r: any) => {
                    const isBusy = reviewBusyId === r.id;
                    const draftReply = replyDrafts[r.id] ?? (r.reply || '');
                    const photos = Array.isArray(r.photos) ? r.photos : [];
                    return (
                      <AdminCard key={r.id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-sm text-[#1F2937]">
                              {r.product_title} · <span className="text-[#4B5563]">{r.rating} / 5 Stars</span>
                            </p>
                            <p className="text-xs text-[#6B7280]">
                              By {r.author_name}
                              {r.verified_purchase ? ' · Verified Buyer' : ''}
                              {r.created_at ? ` · ${new Date(r.created_at).toLocaleString()}` : ''}
                            </p>
                          </div>
                          <AdminBadge tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'neutral'}>
                            {r.status}
                          </AdminBadge>
                        </div>
                        {r.title && <p className="text-xs font-semibold text-[#1F2937]">{r.title}</p>}
                        <p className="text-sm text-[#374151]">{r.body}</p>
                        {photos.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {photos.map((src: string, idx: number) => (
                              <img
                                key={idx}
                                src={src}
                                alt="Review attachment"
                                className="h-16 w-16 rounded-lg object-cover border border-[#E8E8E8]"
                              />
                            ))}
                          </div>
                        )}
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            value={draftReply}
                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                            placeholder="Write a public studio reply (optional)..."
                            className="flex-1 min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                          />
                          <AdminButton
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={async () => {
                              setReviewBusyId(r.id);
                              try {
                                await apiFetch(`/api/admin/reviews/${r.id}`, {
                                  method: 'PATCH',
                                  authScope: 'admin',
                                  body: JSON.stringify({ reply: draftReply.trim() }),
                                });
                                showToast('Reply saved', 'success');
                                window.dispatchEvent(new Event('obkd:catalog-updated'));
                                await loadTab();
                              } catch (err: any) {
                                showToast(err?.message || 'Failed to save reply', 'error');
                              } finally {
                                setReviewBusyId(null);
                              }
                            }}
                          >
                            Save Reply
                          </AdminButton>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <AdminButton
                            size="sm"
                            disabled={isBusy}
                            onClick={async () => {
                              setReviewBusyId(r.id);
                              try {
                                await apiFetch(`/api/admin/reviews/${r.id}`, {
                                  method: 'PATCH',
                                  authScope: 'admin',
                                  body: JSON.stringify({ status: 'approved' }),
                                });
                                showToast('Review approved and visible to everyone', 'success');
                                window.dispatchEvent(new Event('obkd:catalog-updated'));
                                await loadTab();
                              } catch (err: any) {
                                showToast(err?.message || 'Failed to approve review', 'error');
                              } finally {
                                setReviewBusyId(null);
                              }
                            }}
                          >
                            Approve
                          </AdminButton>
                          <AdminButton
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={async () => {
                              setReviewBusyId(r.id);
                              try {
                                await apiFetch(`/api/admin/reviews/${r.id}`, {
                                  method: 'PATCH',
                                  authScope: 'admin',
                                  body: JSON.stringify({ status: 'rejected' }),
                                });
                                showToast('Review hidden from storefront', 'success');
                                window.dispatchEvent(new Event('obkd:catalog-updated'));
                                await loadTab();
                              } catch (err: any) {
                                showToast(err?.message || 'Failed to hide review', 'error');
                              } finally {
                                setReviewBusyId(null);
                              }
                            }}
                          >
                            Reject
                          </AdminButton>
                          <AdminButton
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={async () => {
                              setReviewBusyId(r.id);
                              try {
                                await apiFetch(`/api/admin/reviews/${r.id}`, {
                                  method: 'DELETE',
                                  authScope: 'admin',
                                });
                                showToast('Review deleted', 'success');
                                window.dispatchEvent(new Event('obkd:catalog-updated'));
                                await loadTab();
                              } catch (err: any) {
                                showToast(err?.message || 'Failed to delete review', 'error');
                              } finally {
                                setReviewBusyId(null);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[#DC2626]" />
                            <span>Delete</span>
                          </AdminButton>
                        </div>
                      </AdminCard>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 14. MARKETING */}
          {tab === 'marketing' && !marketingData && <PanelSkeleton />}
          {tab === 'marketing' && marketingData && (
            <div className="space-y-6 admin-fade-in">
              <AdminSectionHeader
                eyebrow="Retention"
                title="Marketing & Abandoned Carts"
                subtitle="Track unpaid completed orders, abandoned carts, recent website visitors, and subscribers."
              />

              {/* Unpaid Completed Orders */}
              <AdminCard className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    Unpaid Orders ({(marketingData.unpaidOrders || []).length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => selectTab('orders')}
                    className="text-xs font-medium text-[#1F2937] underline cursor-pointer"
                  >
                    Open Orders →
                  </button>
                </div>
                {(marketingData.unpaidOrders || []).length === 0 ? (
                  <p className="text-xs text-[#6B7280]">No unpaid completed orders right now.</p>
                ) : (
                  <div className="divide-y divide-[#E8E8E8] text-xs">
                    {(marketingData.unpaidOrders || []).map((o: any) => {
                      const cleanWa = String(o.phone || '').replace(/[^0-9]/g, '');
                      const waNum = cleanWa.startsWith('03') ? `92${cleanWa.slice(1)}` : cleanWa;
                      const waUrl = waNum
                        ? `https://wa.me/${waNum}?text=${encodeURIComponent(
                            `Assalam-o-Alaikum ${o.name || ''}! Friendly reminder from Outfits By KD regarding payment for your order ${o.order_number} (Rs. ${o.total}). Please let us know if you need help completing payment.`
                          )}`
                        : '';
                      return (
                        <div key={o.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-[#1F2937]">
                              {o.order_number} · {o.name}
                            </p>
                            <p className="text-[#6B7280] tabular-nums">
                              {[o.phone, o.email, o.city].filter(Boolean).join(' · ')} ·{' '}
                              <span className="font-medium text-[#1F2937]">{formatMoney(o.total, 'PKR')}</span>{' '}
                              ({String(o.payment_method || 'cod').replace('_', ' ')})
                            </p>
                            <p className="text-[11px] text-[#9CA3AF]">
                              {o.created_at ? new Date(o.created_at).toLocaleString() : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <AdminBadge tone={o.payment_status === 'awaiting_verification' ? 'neutral' : 'danger'}>
                              {o.payment_status === 'awaiting_verification' ? 'Pending Verification' : 'Unpaid / Pending'}
                            </AdminBadge>
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-[11px] font-medium text-[#1F2937] hover:bg-[#F7F7F8]"
                              >
                                <MessageCircle className="h-3.5 w-3.5 text-[#15803D]" />
                                <span>WhatsApp</span>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AdminCard>

              {/* Abandoned Carts */}
              <AdminCard className="p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1F2937]">
                  Abandoned Carts ({(marketingData.abandonedCarts || []).length})
                </h3>
                {(marketingData.abandonedCarts || []).length === 0 ? (
                  <p className="text-xs text-[#6B7280]">No abandoned checkouts recorded yet.</p>
                ) : (
                  <div className="divide-y divide-[#E8E8E8] text-xs">
                    {(marketingData.abandonedCarts || []).map((c: any) => {
                      const items = Array.isArray(c.items) ? c.items : [];
                      const itemSummary = items
                        .slice(0, 3)
                        .map((it: any) => `${it?.title || 'Item'}×${it?.quantity || 1}`)
                        .join(', ');
                      const cleanWa = String(c.phone || '').replace(/[^0-9]/g, '');
                      const waNum = cleanWa.startsWith('03') ? `92${cleanWa.slice(1)}` : cleanWa;
                      return (
                        <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-medium text-[#1F2937]">{c.email || c.phone || 'Guest'}</p>
                            <p className="text-[#6B7280] tabular-nums">
                              Subtotal {formatMoney(c.subtotal || 0, 'PKR')} · Reminders sent: {c.reminders_sent || 0}
                              {itemSummary ? ` · ${itemSummary}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <AdminBadge tone={c.recovered ? 'success' : 'neutral'}>
                              {c.recovered ? 'Recovered' : 'Pending'}
                            </AdminBadge>
                            {waNum && (
                              <a
                                href={`https://wa.me/${waNum}?text=${encodeURIComponent(
                                  `Assalam-o-Alaikum! Your Outfits By KD bag (${formatMoney(c.subtotal || 0, 'PKR')}) is still waiting for you.`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-[11px] font-medium text-[#1F2937] hover:bg-[#F7F7F8]"
                              >
                                <MessageCircle className="h-3.5 w-3.5 text-[#15803D]" />
                                <span>WhatsApp</span>
                              </a>
                            )}
                            {!c.recovered && (
                              <AdminButton
                                size="sm"
                                variant="outline"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/admin/marketing/recover/${c.id}`, {
                                      method: 'POST',
                                      authScope: 'admin',
                                    });
                                    showToast('Recovery reminder logged', 'success');
                                    await loadTab();
                                  } catch (err: any) {
                                    showToast(err?.message || 'Failed to send recovery reminder', 'error');
                                  }
                                }}
                              >
                                Send Recovery Email
                              </AdminButton>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AdminCard>

              {/* Recent Website Visitors */}
              <AdminCard className="p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1F2937]">
                  Recent Website Visitors ({(marketingData.visitors || []).length})
                </h3>
                {(marketingData.visitors || []).length === 0 ? (
                  <p className="text-xs text-[#6B7280]">No website visits logged yet in this session.</p>
                ) : (
                  <div className="divide-y divide-[#E8E8E8] text-xs max-h-64 overflow-y-auto">
                    {(marketingData.visitors || []).map((v: any) => (
                      <div key={v.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-[#1F2937]">
                            {v.email ? `${v.name} (${v.email})` : v.name || 'Guest Visitor'} ·{' '}
                            <span className="font-mono text-[11px] text-[#4B5563]">{v.path}</span>
                          </p>
                          <p className="text-[11px] text-[#6B7280]">
                            {v.device}
                            {v.referrer ? ` · from ${v.referrer}` : ''}
                          </p>
                        </div>
                        <span className="text-[11px] text-[#6B7280] shrink-0">
                          {v.visited_at ? new Date(v.visited_at).toLocaleString() : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </AdminCard>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <AdminCard className="p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    Newsletter Subscribers ({(marketingData.subscribers || []).length})
                  </h3>
                  {(marketingData.subscribers || []).length === 0 ? (
                    <p className="text-xs text-[#6B7280]">No newsletter subscribers yet.</p>
                  ) : (
                    <div className="divide-y divide-[#E8E8E8] text-xs max-h-64 overflow-y-auto">
                      {(marketingData.subscribers || []).map((s: any) => (
                        <div key={s.id} className="py-2 flex justify-between">
                          <span className="text-[#1F2937]">{s.email}</span>
                          <span className="text-[#6B7280]">{new Date(s.subscribed_at).toLocaleDateString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </AdminCard>

                <AdminCard className="p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#1F2937]">Outbound Email Log</h3>
                  {(marketingData.emailLogs || []).length === 0 ? (
                    <p className="text-xs text-[#6B7280]">No outbound emails logged yet.</p>
                  ) : (
                    <div className="divide-y divide-[#E8E8E8] text-xs max-h-64 overflow-y-auto">
                      {(marketingData.emailLogs || []).map((l: any) => (
                        <div key={l.id} className="py-2 space-y-0.5">
                          <p className="font-medium text-[#1F2937]">{l.subject}</p>
                          <p className="text-[#6B7280]">
                            To: {l.recipient} · {l.body_preview}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </AdminCard>
              </div>
            </div>
          )}

          {/* 15. AI WEBSITE EDITOR */}
          {tab === 'ai-editor' && (staff.role === 'owner' || staff.role === 'manager') && (
            <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-[#E8E8E8] bg-white text-[#1F2937] overflow-hidden p-2 sm:p-4">
              <AiWebsiteEditor
                staffRole={staff.role}
                onOpenSettings={() => selectTab('settings')}
                onStoreMutated={refreshBootstrap}
                showToast={showToast}
              />
            </div>
          )}
          </AdminTabErrorBoundary>
        </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      {!isAiEditorTab && (
        <nav
          aria-label="Mobile admin navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#E8E8E8] bg-white px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 no-print"
        >
          {[
            { id: 'dashboard' as AdminTab, label: 'Home', icon: LayoutGrid },
            { id: 'products' as AdminTab, label: 'Products', icon: Package },
            { id: 'showcase' as AdminTab, label: 'Showcase', icon: Sparkles },
            { id: 'orders' as AdminTab, label: 'Orders', icon: ShoppingCart },
          ].map((m) => {
            const Icon = m.icon;
            const active = tab === m.id;
            const href = getAdminTabPath(m.id);
            return (
              <a
                key={m.id}
                href={href}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  selectTab(m.id);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium cursor-pointer ${
                  active ? 'text-[#1F2937] bg-[#F3F4F6]' : 'text-[#6B7280]'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={active ? 2.2 : 1.75} />
                <span>{m.label}</span>
              </a>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium text-[#6B7280] cursor-pointer"
          >
            <Menu className="h-4 w-4" />
            <span>More</span>
          </button>
        </nav>
      )}

      {/* COLLECTION EDITOR MODAL */}
      <AdminModal
        open={Boolean(editingCollection)}
        onClose={() => setEditingCollection(null)}
        title={editingCollection?.id ? `Edit ${editingCollection.title}` : 'Create Collection'}
      >
        {editingCollection && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const payload = {
                ...editingCollection,
                slug: editingCollection.slug || editingCollection.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              };
              try {
                if (editingCollection.id) {
                  await apiFetch(`/api/admin/collections/${editingCollection.id}`, {
                    method: 'PUT',
                    authScope: 'admin',
                    body: JSON.stringify(payload),
                  });
                } else {
                  await apiFetch('/api/admin/collections', {
                    method: 'POST',
                    authScope: 'admin',
                    body: JSON.stringify(payload),
                  });
                }
                setEditingCollection(null);
                await loadTab();
                await refreshBootstrap();
                window.dispatchEvent(new Event('obkd:catalog-updated'));
                showToast('Collection saved', 'success');
              } catch (err: any) {
                showToast(err?.message || 'Failed to save collection', 'error');
              }
            }}
            className="space-y-4"
          >
            <AdminInput
              label="Title"
              required
              value={editingCollection.title}
              onChange={(e) => setEditingCollection({ ...editingCollection, title: e.target.value })}
            />
            <AdminInput
              label="Slug"
              value={editingCollection.slug}
              onChange={(e) => setEditingCollection({ ...editingCollection, slug: e.target.value })}
            />
            <AdminInput
              label="Description"
              value={editingCollection.description}
              onChange={(e) => setEditingCollection({ ...editingCollection, description: e.target.value })}
            />
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#374151]">Collection Cover Photo</span>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8E8] bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingCollectionPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingCollectionPhoto}
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setUploadingCollectionPhoto(true);
                      try {
                        const url = await uploadGalleryPhoto(file);
                        setEditingCollection((prev: any) => ({ ...prev, image: url }));
                        showToast('Collection cover photo uploaded', 'success');
                      } catch (err: any) {
                        showToast(err.message || 'Upload failed', 'error');
                      } finally {
                        setUploadingCollectionPhoto(false);
                      }
                    }}
                  />
                </label>
              </div>
              {editingCollection.image && (
                <div className="mx-auto aspect-[3/4] h-48 overflow-hidden rounded-lg border border-[#E8E8E8] bg-[#EFEFF2] p-2 flex items-center justify-center">
                  <img
                    src={editingCollection.image}
                    alt={editingCollection.title || 'Collection'}
                    className="h-full w-full object-contain mix-blend-multiply"
                  />
                </div>
              )}
            </div>

            <AdminSelect
              label="Collection Type"
              value={editingCollection.type}
              onChange={(e) => setEditingCollection({ ...editingCollection, type: e.target.value })}
            >
              <option value="manual">Manual (Pick Products)</option>
              <option value="automatic">Automatic (Rule Builder)</option>
            </AdminSelect>

            {editingCollection.type === 'automatic' ? (
              <div className="space-y-2 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 text-xs">
                <p className="font-semibold text-[#1F2937]">Automatic Rule</p>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={editingCollection.rules?.[0]?.field || 'price'}
                    onChange={(e) =>
                      setEditingCollection({
                        ...editingCollection,
                        rules: [{ ...(editingCollection.rules?.[0] || { operator: 'lt', value: 10000 }), field: e.target.value }],
                      })
                    }
                    className="rounded-lg border border-[#E8E8E8] bg-white px-2 py-1.5 text-[#1F2937]"
                  >
                    <option value="price">Price</option>
                    <option value="tag">Tag</option>
                    <option value="is_new">Is New (1)</option>
                  </select>
                  <select
                    value={editingCollection.rules?.[0]?.operator || 'lt'}
                    onChange={(e) =>
                      setEditingCollection({
                        ...editingCollection,
                        rules: [{ ...(editingCollection.rules?.[0] || { field: 'price', value: 10000 }), operator: e.target.value }],
                      })
                    }
                    className="rounded-lg border border-[#E8E8E8] bg-white px-2 py-1.5 text-[#1F2937]"
                  >
                    <option value="lt">Less than</option>
                    <option value="gt">Greater than</option>
                    <option value="eq">Equals</option>
                    <option value="contains">Contains</option>
                  </select>
                  <input
                    value={editingCollection.rules?.[0]?.value ?? ''}
                    onChange={(e) =>
                      setEditingCollection({
                        ...editingCollection,
                        rules: [{ ...(editingCollection.rules?.[0] || { field: 'price', operator: 'lt' }), value: e.target.value }],
                      })
                    }
                    className="rounded-lg border border-[#E8E8E8] bg-white px-2 py-1.5 text-[#1F2937]"
                  />
                </div>
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3 space-y-1 text-xs">
                {products.map((p) => {
                  const checked = (editingCollection.product_ids || []).includes(p.id);
                  return (
                    <label key={p.id} className="flex items-center gap-2 cursor-pointer py-1 text-[#1F2937]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const curr = editingCollection.product_ids || [];
                          setEditingCollection({
                            ...editingCollection,
                            product_ids: e.target.checked ? [...curr, p.id] : curr.filter((id: number) => id !== p.id),
                          });
                        }}
                        className="accent-[#1F2937]"
                      />
                      <span>{p.title}</span>
                    </label>
                  );
                })}
              </div>
            )}

            <AdminButton type="submit" className="w-full">
              Save Collection
            </AdminButton>
          </form>
        )}
      </AdminModal>

      {/* Clear Demo Orders Confirmation */}
      <AdminConfirmDialog
        open={confirmClearDemoOpen}
        title="Clear Sample Demo Orders"
        message={
          Array.isArray(settingsData?.demoOrders) && settingsData.demoOrders.length > 0
            ? `Permanently delete sample demo order(s) (${settingsData.demoOrders.map((d: any) => d.order_number).join(', ')})? Real customer orders will not be touched.`
            : 'Clear any seeded sample demo orders (#1001 & #1002)? Real customer orders will not be touched.'
        }
        confirmLabel="Clear Demo Orders"
        tone="danger"
        loading={clearingDemoOrders}
        onConfirm={async () => {
          setClearingDemoOrders(true);
          try {
            const res = await apiFetch<{
              deletedOrders: number;
              deletedOrderNumbers?: string[];
              remainingDemoOrders?: number;
              demoOrders?: Array<{ id: number; order_number: string }>;
            }>('/api/admin/launch-cleanup', {
              method: 'POST',
              authScope: 'admin',
            });
            setConfirmClearDemoOpen(false);
            setSettingsData((prev: any) =>
              prev
                ? {
                    ...prev,
                    demoOrders: res.demoOrders || [],
                    demoOrdersCount: res.remainingDemoOrders ?? (res.demoOrders || []).length,
                  }
                : prev
            );
            // Reset cached views so navigating back pulls fresh server data
            setOrders([]);
            setPendingPayments([]);
            setPendingCounts({ awaitingVerification: 0, pending: 0, failed: 0 });
            setDashData(null);
            const removedLabel =
              res.deletedOrderNumbers && res.deletedOrderNumbers.length > 0
                ? ` (${res.deletedOrderNumbers.join(', ')})`
                : '';
            showToast(
              res.deletedOrders > 0
                ? `Removed ${res.deletedOrders} sample demo order(s)${removedLabel}`
                : 'No sample demo orders remaining',
              'success'
            );
            await loadTab();
          } catch (err: any) {
            showToast(err?.message || 'Failed to clear demo orders', 'error');
          } finally {
            setClearingDemoOrders(false);
          }
        }}
        onCancel={() => {
          if (!clearingDemoOrders) setConfirmClearDemoOpen(false);
        }}
      />

      {/* MARK AS PAID VERIFICATION MODAL */}
      <AdminModal
        open={Boolean(approvingOrder)}
        onClose={() => {
          if (!verifyingPaymentAction) setApprovingOrder(null);
        }}
        title={approvingOrder ? `Verify & Mark Paid — ${approvingOrder.order_number}` : 'Verify Payment'}
        maxWidth="max-w-md"
      >
        {approvingOrder && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 flex items-start gap-3 text-xs">
              <AlertTriangle className="h-5 w-5 text-[#1F2937] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-[#1F2937] uppercase tracking-wider">Verification Required</p>
                <p className="text-[#4B5563] font-medium">
                  Bank app mein transaction ID aur amount verify kar lein.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 text-xs space-y-1.5">
              <p className="text-[#6B7280]">
                Customer:{' '}
                <strong className="text-[#1F2937]">{approvingOrder.shipping_address?.name || approvingOrder.email}</strong>
              </p>
              <p className="text-[#6B7280]">
                Expected Amount: <strong className="text-[#1F2937]">{formatMoney(approvingOrder.total, 'PKR')}</strong>
              </p>
              <p className="text-[#6B7280]">
                Transaction ID:{' '}
                <strong className="font-mono text-[#1F2937]">
                  {approvingOrder.payment_reference || approvingOrder.gateway_transaction_id || 'None submitted'}
                </strong>
              </p>
            </div>

            {approvingOrder.payment_proof_signed_url && (
              <img
                src={approvingOrder.payment_proof_signed_url}
                alt="Payment receipt"
                className="w-full max-h-60 object-contain rounded-xl border border-[#E8E8E8] bg-[#F7F7F8]"
              />
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <AdminButton
                type="button"
                variant="outline"
                size="sm"
                disabled={verifyingPaymentAction}
                onClick={() => setApprovingOrder(null)}
              >
                Cancel
              </AdminButton>
              <AdminButton
                type="button"
                size="sm"
                disabled={verifyingPaymentAction}
                onClick={async () => {
                  setVerifyingPaymentAction(true);
                  try {
                    await apiFetch(`/api/admin/payments/${approvingOrder.id}/verify`, {
                      method: 'POST',
                      authScope: 'admin',
                      body: JSON.stringify({ action: 'approve' }),
                    });
                    setApprovingOrder(null);
                    setDashboardOrderToOpen(null);
                    showToast(`Order ${approvingOrder.order_number} marked as Paid`, 'success');
                    await loadTab();
                  } catch (err: any) {
                    showToast(err.message || 'Failed to mark payment as paid', 'error');
                  } finally {
                    setVerifyingPaymentAction(false);
                  }
                }}
              >
                {verifyingPaymentAction ? 'Confirming...' : 'Confirm & Mark as Paid'}
              </AdminButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* REJECT PAYMENT REASON MODAL */}
      <AdminModal
        open={Boolean(rejectingOrder)}
        onClose={() => {
          if (!verifyingPaymentAction) setRejectingOrder(null);
        }}
        title={rejectingOrder ? `Reject Payment — ${rejectingOrder.order_number}` : 'Reject Payment'}
        maxWidth="max-w-md"
      >
        {rejectingOrder && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (rejectReason.trim().length < 3) {
                showToast('Please enter a clear rejection reason.', 'error');
                return;
              }
              setVerifyingPaymentAction(true);
              try {
                await apiFetch(`/api/admin/payments/${rejectingOrder.id}/verify`, {
                  method: 'POST',
                  authScope: 'admin',
                  body: JSON.stringify({ action: 'reject', reason: rejectReason.trim() }),
                });
                setRejectingOrder(null);
                setDashboardOrderToOpen(null);
                showToast(`Payment rejected for ${rejectingOrder.order_number}`, 'success');
                await loadTab();
              } catch (err: any) {
                showToast(err.message || 'Failed to reject payment', 'error');
              } finally {
                setVerifyingPaymentAction(false);
              }
            }}
            className="space-y-4"
          >
            <p className="text-xs text-[#6B7280]">
              The customer will be notified by email and can resubmit a valid Transaction ID and screenshot.
            </p>
            <AdminInput
              label="Rejection Reason *"
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Amount mismatch or unreadable receipt screenshot"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <AdminButton
                type="button"
                variant="outline"
                size="sm"
                disabled={verifyingPaymentAction}
                onClick={() => setRejectingOrder(null)}
              >
                Cancel
              </AdminButton>
              <AdminButton type="submit" variant="danger" size="sm" disabled={verifyingPaymentAction}>
                {verifyingPaymentAction ? 'Rejecting...' : 'Reject Payment'}
              </AdminButton>
            </div>
          </form>
        )}
      </AdminModal>

      {/* PAYMENT PROOF SCREENSHOT LIGHTBOX */}
      <AdminModal
        open={Boolean(proofPreviewUrl)}
        onClose={() => setProofPreviewUrl(null)}
        title="Payment Receipt Screenshot"
        maxWidth="max-w-2xl"
      >
        {proofPreviewUrl && (
          <div className="space-y-4">
            <img
              src={proofPreviewUrl}
              alt="Customer payment receipt"
              className="w-full max-h-[75vh] object-contain rounded-xl border border-[#E8E8E8] bg-[#F7F7F8]"
            />
            <div className="flex justify-end">
              <AdminButton type="button" variant="outline" size="sm" onClick={() => setProofPreviewUrl(null)}>
                Close
              </AdminButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* DELETE DISCOUNT CODE CONFIRMATION */}
      <AdminConfirmDialog
        open={Boolean(deletingDiscount)}
        onCancel={() => setDeletingDiscount(null)}
        title={`Delete ${deletingDiscount?.code || 'discount code'}?`}
        message="This permanently removes the discount code so it can no longer be redeemed at checkout."
        confirmLabel="Delete Code"
        tone="danger"
        loading={deletingDiscountBusy}
        onConfirm={async () => {
          if (!deletingDiscount) return;
          setDeletingDiscountBusy(true);
          try {
            await apiFetch(`/api/admin/discounts/${deletingDiscount.id}`, {
              method: 'DELETE',
              authScope: 'admin',
            });
            showToast(`Deleted discount code ${deletingDiscount.code}`, 'success');
            setDeletingDiscount(null);
            await loadTab();
          } catch (err: any) {
            showToast(err?.message || 'Failed to delete discount code', 'error');
          } finally {
            setDeletingDiscountBusy(false);
          }
        }}
      />

      {/* DELETE GIFT CARD CONFIRMATION */}
      <AdminConfirmDialog
        open={Boolean(deletingGiftCard)}
        onCancel={() => setDeletingGiftCard(null)}
        title={`Delete gift card ${deletingGiftCard?.code || ''}?`}
        message="This permanently removes the gift card so it can no longer be redeemed at checkout."
        confirmLabel="Delete Gift Card"
        tone="danger"
        loading={deletingGiftCardBusy}
        onConfirm={async () => {
          if (!deletingGiftCard) return;
          setDeletingGiftCardBusy(true);
          try {
            await apiFetch(`/api/admin/gift-cards/${deletingGiftCard.id}`, {
              method: 'DELETE',
              authScope: 'admin',
            });
            showToast(`Deleted gift card ${deletingGiftCard.code}`, 'success');
            setDeletingGiftCard(null);
            await loadTab();
          } catch (err: any) {
            showToast(err?.message || 'Failed to delete gift card', 'error');
          } finally {
            setDeletingGiftCardBusy(false);
          }
        }}
      />

      {/* DELETE STAFF / MANAGER CONFIRMATION */}
      <AdminConfirmDialog
        open={Boolean(deletingStaff)}
        onCancel={() => {
          if (!deletingStaffBusy) setDeletingStaff(null);
        }}
        title={`Remove ${deletingStaff?.role || 'staff'} "${deletingStaff?.name || ''}"?`}
        message={`This permanently removes ${deletingStaff?.email || 'this account'} and immediately revokes their admin access.`}
        confirmLabel="Delete Account"
        tone="danger"
        loading={deletingStaffBusy}
        onConfirm={async () => {
          if (!deletingStaff) return;
          setDeletingStaffBusy(true);
          try {
            await apiFetch(`/api/admin/staff/${deletingStaff.id}`, {
              method: 'DELETE',
              authScope: 'admin',
            });
            showToast(`Removed ${deletingStaff.name} (${deletingStaff.role})`, 'success');
            setDeletingStaff(null);
            await loadTab();
          } catch (err: any) {
            showToast(err?.message || 'Failed to delete staff account', 'error');
          } finally {
            setDeletingStaffBusy(false);
          }
        }}
      />

      {/* DELETE COLLECTION CONFIRMATION */}
      <AdminConfirmDialog
        open={Boolean(deletingCollection)}
        onCancel={() => setDeletingCollection(null)}
        title={`Delete collection "${deletingCollection?.title || ''}"?`}
        message="This permanently removes this collection from your store. Your products inside it will stay safe in the catalog."
        confirmLabel="Delete Collection"
        tone="danger"
        loading={deletingCollectionBusy}
        onConfirm={async () => {
          if (!deletingCollection) return;
          setDeletingCollectionBusy(true);
          try {
            await apiFetch(`/api/admin/collections/${deletingCollection.id}`, {
              method: 'DELETE',
              authScope: 'admin',
            });
            if (editingCollection?.id === deletingCollection.id) {
              setEditingCollection(null);
            }
            showToast(`Deleted collection "${deletingCollection.title}"`, 'success');
            setDeletingCollection(null);
            await loadTab();
            await refreshBootstrap();
            window.dispatchEvent(new Event('obkd:catalog-updated'));
          } catch (err: any) {
            showToast(err?.message || 'Failed to delete collection', 'error');
          } finally {
            setDeletingCollectionBusy(false);
          }
        }}
      />

      {/* Clean Light Admin Toast Stack (auto-dismisses errors after 5s, with Copy + Close) */}
      <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 flex flex-col gap-2 max-w-[min(92vw,440px)] pointer-events-none no-print">
        {toasts.map((t) => {
          const isError = t.tone === 'error';
          const key = `toast-${t.id}`;
          return (
            <div
              key={t.id}
              role={isError ? 'alert' : 'status'}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg transition-all admin-fade-in ${
                t.tone === 'success'
                  ? 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]'
                  : isError
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  : 'border-[#E8E8E8] bg-white text-[#1F2937]'
              }`}
            >
              {t.tone === 'success' && <Check className="h-4 w-4 shrink-0 mt-0.5" />}
              {isError && <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />}
              <span className="select-text break-words flex-1 min-w-0 leading-relaxed">{t.message}</span>
              {isError && (
                <div className="flex items-center gap-1 shrink-0 ml-1">
                  <button
                    type="button"
                    onClick={() => copyText(t.message, key)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#FCA5A5] bg-white px-2 py-1 text-[11px] font-medium text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
                    title="Copy error message"
                  >
                    {copiedKey === key ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === key ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissToast(t.id)}
                    aria-label="Close error message"
                    className="rounded-md p-1 text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
