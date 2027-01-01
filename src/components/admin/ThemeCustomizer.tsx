import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  GripVertical,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../utils/api';
import {
  compressFileToWebP,
  createDefaultHeroSlide,
  DEFAULT_HERO_SLIDER,
  getHeroFocalPoint,
  getHeroSlideButtons,
  hexToRgba,
  normalizeHeroConfig,
  resolveHeroBannerSources,
  resolveHeroButtonColors,
  resolveReadableContrast,
} from '../../utils/themeDefaults';
import { applyTypographyToDocument, normalizeTypography, type TypographySettings } from '../../utils/typography';
import type { AnnouncementConfig, HeroButton, HeroSlide, HeroSliderSettings } from '../../types/store';
import { AdminBadge, AdminButton, AdminCard, AdminConfirmDialog, AdminInput, AdminSectionHeader } from './AdminUI';
import { TypographyPanel } from './TypographyPanel';

interface ThemeCustomizerProps {
  contentData: {
    sections: any[];
    pages: any[];
    posts: any[];
    menus: any[];
    menuItems: any[];
    announcementMessages?: string[];
    announcementConfig?: AnnouncementConfig;
    typography?: TypographySettings;
    bgImage?: string;
  };
  setContentData: React.Dispatch<React.SetStateAction<any>>;
  settings: any;
  uploadGalleryPhoto: (
    file: File,
    opts?: { maxWidth?: number; maxHeight?: number; maxBytes?: number; category?: 'product' | 'hero' | 'general' | 'logo' }
  ) => Promise<string>;
  uploadDataUrl: (dataUrl: string, category?: 'product' | 'hero' | 'general' | 'logo') => Promise<string>;
  refreshBootstrap: () => Promise<void>;
  loadTab: () => void;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
  initialPanel?: 'banner' | 'sections' | 'typography' | 'announcement' | 'footer';
}

const SECTION_LABELS: Record<string, string> = {
  hero: 'Hero Banner Slider',
  collections: 'Featured Collections',
  featured_products: 'Featured Products',
  sale_banner: 'Seasonal Sale Banner',
  new_arrivals: 'New Arrivals',
  best_sellers: 'Best Sellers',
  trust_badges: 'Studio Trust Badges',
  reviews: 'Reviews & Journal',
  newsletter: 'Newsletter Dispatch',
};

export function ThemeCustomizer({
  contentData,
  setContentData,
  settings,
  uploadGalleryPhoto,
  refreshBootstrap,
  loadTab,
  showToast,
  initialPanel = 'banner',
}: ThemeCustomizerProps) {
  const heroIdx = contentData.sections.findIndex((s: any) => s.type === 'hero');
  const heroSec = heroIdx >= 0 ? contentData.sections[heroIdx] : null;
  const normalizedHero = normalizeHeroConfig(heroSec);

  const [slides, setSlides] = useState<HeroSlide[]>(normalizedHero.slides);
  const [sliderSettings, setSliderSettings] = useState<HeroSliderSettings>(normalizedHero.slider);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [activePanel, setActivePanel] = useState<'banner' | 'sections' | 'typography' | 'announcement' | 'footer'>(initialPanel);
  const [typographyLocal, setTypographyLocal] = useState<TypographySettings>(() =>
    normalizeTypography(contentData.typography || settings?.typography)
  );
  const [savingTypography, setSavingTypography] = useState(false);

  useEffect(() => {
    setActivePanel(initialPanel);
  }, [initialPanel]);

  const [annMessages, setAnnMessages] = useState<string[]>(
    contentData.announcementMessages?.length
      ? contentData.announcementMessages
      : settings?.announcement_messages || ['Complimentary express delivery across Pakistan on orders above Rs. 5,000']
  );
  const [annConfig, setAnnConfig] = useState<AnnouncementConfig>(
    contentData.announcementConfig ||
      settings?.announcement_config || { enabled: true, bg_color: '#F7F7F8', text_color: '#1F2937' }
  );

  const [menuItemsLocal, setMenuItemsLocal] = useState<any[]>(contentData.menuItems || []);
  const [selectedFooterHandle, setSelectedFooterHandle] = useState<'footer_shop' | 'footer_help'>('footer_shop');
  const [newPost, setNewPost] = useState({ title: '', excerpt: '', content: '' });

  const [savingAll, setSavingAll] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState<'desktop' | 'mobile' | 'bg' | null>(null);
  const [dragSlideIdx, setDragSlideIdx] = useState<number | null>(null);
  const [dragSectionIdx, setDragSectionIdx] = useState<number | null>(null);
  const [dragMenuIdx, setDragMenuIdx] = useState<number | null>(null);

  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  const skipNextContentSyncRef = useRef(false);

  useEffect(() => {
    if (skipNextContentSyncRef.current) {
      skipNextContentSyncRef.current = false;
      return;
    }
    const hero = contentData.sections.find((s: any) => s.type === 'hero');
    const norm = normalizeHeroConfig(hero);
    setSlides(norm.slides);
    setSliderSettings(norm.slider);
    setMenuItemsLocal(contentData.menuItems || []);
    if (contentData.announcementMessages) setAnnMessages(contentData.announcementMessages);
    if (contentData.announcementConfig) setAnnConfig(contentData.announcementConfig);
    if (contentData.typography) setTypographyLocal(normalizeTypography(contentData.typography));
  }, [contentData]);

  useEffect(() => {
    if (activeSlideIdx >= slides.length && slides.length > 0) {
      setActiveSlideIdx(slides.length - 1);
    }
  }, [slides.length, activeSlideIdx]);

  const currentSlide = slides[activeSlideIdx] || slides[0];

  const findMenuByAliases = (menusList: any[], aliases: string[]) => {
    const normalized = new Set(aliases.map((a) => a.toLowerCase()));
    return (menusList || []).find((m: any) => normalized.has(String(m?.handle || '').toLowerCase()));
  };

  const syncHeroIntoSections = (nextSlides: HeroSlide[], nextSlider: HeroSliderSettings) => {
    if (heroIdx < 0) return contentData.sections;
    const primary = nextSlides.find((s) => s.visible) || nextSlides[0];
    const copy = [...contentData.sections];
    const existingHero = copy[heroIdx];
    const nextHeading =
      primary?.heading !== undefined && primary?.heading !== null ? String(primary.heading) : String(existingHero.title ?? '');
    copy[heroIdx] = {
      ...existingHero,
      title: nextHeading,
      subtitle: '',
      content: {
        ...(existingHero.content || {}),
        heroBannerDesktop: primary?.heroBannerDesktop || '',
        heroBannerMobile: primary?.heroBannerMobile || '',
        eyebrow: '',
        ctaText: primary?.buttonText !== undefined ? String(primary.buttonText) : 'Shop Now',
        ctaUrl: primary?.buttonLink !== undefined ? String(primary.buttonLink) : '/collections/all',
        secondaryText: '',
        secondaryUrl: '',
        slides: nextSlides,
        slider: nextSlider,
      },
    };
    skipNextContentSyncRef.current = true;
    setContentData((prev: any) => ({ ...prev, sections: copy }));
    return copy;
  };

  const updateSlide = (patch: Partial<HeroSlide>) => {
    const next = slides.map((s, idx) => (idx === activeSlideIdx ? { ...s, ...patch } : s));
    setSlides(next);
    syncHeroIntoSections(next, sliderSettings);
  };

  const updateSliderSettings = (patch: Partial<HeroSliderSettings>) => {
    const next = { ...sliderSettings, ...patch };
    setSliderSettings(next);
    syncHeroIntoSections(slides, next);
  };

  const patchSingleHeroSlot = (targetIdx: number, slot: 'desktop' | 'mobile', value: string) => {
    const fieldKey: 'heroBannerDesktop' | 'heroBannerMobile' =
      slot === 'desktop' ? 'heroBannerDesktop' : 'heroBannerMobile';

    setSlides((prev) => prev.map((s, idx) => (idx === targetIdx ? { ...s, [fieldKey]: value } : s)));
    setContentData((prev: any) => {
      if (!prev || !Array.isArray(prev.sections)) return prev;
      const idxHero = prev.sections.findIndex((s: any) => s.type === 'hero');
      if (idxHero < 0) return prev;
      const sec = prev.sections[idxHero];
      const norm = normalizeHeroConfig(sec);
      const nextSlides = norm.slides.map((s, idx) => (idx === targetIdx ? { ...s, [fieldKey]: value } : s));
      const nextContent: Record<string, any> = {
        ...(sec.content || {}),
        slides: nextSlides,
        slider: norm.slider,
      };
      if (targetIdx === 0) {
        nextContent[fieldKey] = value;
      }
      delete nextContent.image;
      const nextSections = [...prev.sections];
      nextSections[idxHero] = { ...sec, content: nextContent };
      return { ...prev, sections: nextSections };
    });
  };

  const isAllowedBannerFile = (file: File) => {
    const type = String(file.type || '').toLowerCase();
    if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp') {
      return true;
    }
    return /\.(jpe?g|png|webp)$/i.test(file.name || '');
  };

  const handleSlideImageUpload = async (file: File, target: 'desktop' | 'mobile') => {
    if (!isAllowedBannerFile(file)) {
      showToast('Sirf JPG, PNG, ya WebP image allowed hai.', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('Source image size 10 MB ya us se kam hona chahiye.', 'error');
      return;
    }
    const targetIdx = activeSlideIdx;
    const targetSlideId = currentSlide?.id;
    setUploadingTarget(target);
    try {
      const compressed = await compressFileToWebP(file, {
        maxWidth: target === 'desktop' ? 1920 : 1080,
        maxHeight: target === 'desktop' ? 900 : 1350,
        maxBytes: 200 * 1024,
      });
      const res = await apiFetch<{
        ok: boolean;
        url: string;
        slot: 'desktop' | 'mobile';
      }>(`/api/admin/hero-banner/${target}`, {
        method: 'POST',
        authScope: 'admin',
        body: JSON.stringify({
          dataUrl: compressed.dataUrl,
          slideId: targetSlideId,
          slideIndex: targetIdx,
        }),
      });
      patchSingleHeroSlot(targetIdx, target, res.url);
      setPreviewSlideIdx(targetIdx);
      await refreshBootstrap();
      showToast(
        `${target === 'desktop' ? 'Desktop / PC' : 'Mobile'} banner WebP uploaded (${Math.round(compressed.byteSize / 1024)}KB)`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to upload banner image', 'error');
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleSlideImageDelete = async (target: 'desktop' | 'mobile') => {
    const targetIdx = activeSlideIdx;
    const targetSlideId = currentSlide?.id;
    setUploadingTarget(target);
    try {
      const qs = new URLSearchParams();
      if (targetSlideId) qs.set('slideId', targetSlideId);
      qs.set('slideIndex', String(targetIdx));
      await apiFetch<{ ok: boolean }>(`/api/admin/hero-banner/${target}?${qs.toString()}`, {
        method: 'DELETE',
        authScope: 'admin',
      });
      patchSingleHeroSlot(targetIdx, target, '');
      setPreviewSlideIdx(targetIdx);
      await refreshBootstrap();
      showToast(
        `${target === 'desktop' ? 'Desktop / PC' : 'Mobile'} banner deleted`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to delete banner image', 'error');
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleSaveAll = async (sectionsOverride?: any[]) => {
    setSavingAll(true);
    try {
      const sectionsToSave = sectionsOverride || syncHeroIntoSections(slides, sliderSettings);
      const secRes = await apiFetch<{ ok: boolean; sections?: any[] }>('/api/admin/homepage-sections', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ sections: sectionsToSave }),
      });

      const annRes = await apiFetch<{
        ok: boolean;
        announcementMessages?: string[];
        announcementConfig?: AnnouncementConfig;
      }>('/api/admin/announcement-bar', {
        method: 'PATCH',
        authScope: 'admin',
        body: JSON.stringify({
          messages: annMessages.map((m) => m.trim()).filter(Boolean),
          config: annConfig,
        }),
      });

      const typoRes = await apiFetch<{ ok: boolean; typography?: TypographySettings }>('/api/admin/typography', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ typography: typographyLocal }),
      });

      const footerShopMenu = findMenuByAliases(contentData.menus, ['footer_shop', 'footer-shop']);
      const footerHelpMenu = findMenuByAliases(contentData.menus, ['footer_help', 'footer-help']);
      let nextMenuItems = [...menuItemsLocal];
      for (const m of [footerShopMenu, footerHelpMenu].filter(Boolean)) {
        const items = menuItemsLocal
          .filter((it) => it.menu_id === m.id)
          .map((it) => ({
            label: it.label,
            url: it.url,
            is_visible: it.is_visible === 0 ? 0 : 1,
          }));
        const menuRes = await apiFetch<{ ok: boolean; items?: any[] }>(`/api/admin/menus/${m.id}/items`, {
          method: 'PUT',
          authScope: 'admin',
          body: JSON.stringify({ items }),
        });
        if (Array.isArray(menuRes?.items)) {
          nextMenuItems = [...nextMenuItems.filter((it) => it.menu_id !== m.id), ...menuRes.items];
        }
      }

      const persistedSections = Array.isArray(secRes?.sections) && secRes.sections.length > 0 ? secRes.sections : sectionsToSave;
      const persistedHero = persistedSections.find((s: any) => s.type === 'hero');
      const normHero = normalizeHeroConfig(persistedHero);
      setSlides(normHero.slides);
      setSliderSettings(normHero.slider);
      setMenuItemsLocal(nextMenuItems);
      if (Array.isArray(annRes?.announcementMessages)) setAnnMessages(annRes.announcementMessages);
      if (annRes?.announcementConfig) setAnnConfig(annRes.announcementConfig);
      if (typoRes?.typography) {
        const nextTypo = normalizeTypography(typoRes.typography);
        setTypographyLocal(nextTypo);
        applyTypographyToDocument(nextTypo);
      }

      skipNextContentSyncRef.current = true;
      setContentData((prev: any) => ({
        ...prev,
        sections: persistedSections,
        menuItems: nextMenuItems,
        announcementMessages: Array.isArray(annRes?.announcementMessages)
          ? annRes.announcementMessages
          : prev?.announcementMessages,
        announcementConfig: annRes?.announcementConfig || prev?.announcementConfig,
        typography: typoRes?.typography ? normalizeTypography(typoRes.typography) : prev?.typography,
      }));

      try {
        window.localStorage.removeItem('obkd_bootstrap_cache_v1');
        window.localStorage.removeItem('obkd_home_cache_v1');
      } catch {
        // ignore storage errors
      }
      await refreshBootstrap();
      window.dispatchEvent(new Event('obkd:catalog-updated'));
      showToast('Saved successfully', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to save theme changes', 'error');
    } finally {
      setSavingAll(false);
    }
  };

  const handleSaveTypographyOnly = async (nextOverride?: TypographySettings) => {
    const payload = normalizeTypography(nextOverride || typographyLocal);
    setSavingTypography(true);
    try {
      const res = await apiFetch<{ ok: boolean; typography?: TypographySettings }>('/api/admin/typography', {
        method: 'PUT',
        authScope: 'admin',
        body: JSON.stringify({ typography: payload }),
      });
      const persisted = normalizeTypography(res?.typography || payload);
      setTypographyLocal(persisted);
      applyTypographyToDocument(persisted);
      skipNextContentSyncRef.current = true;
      setContentData((prev: any) => ({ ...prev, typography: persisted }));
      try {
        window.localStorage.removeItem('obkd_bootstrap_cache_v1');
        window.localStorage.removeItem('obkd_home_cache_v1');
      } catch {
        // ignore storage errors
      }
      await refreshBootstrap();
      window.dispatchEvent(new Event('obkd:catalog-updated'));
      showToast('Typography saved and published live', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to save typography', 'error');
    } finally {
      setSavingTypography(false);
    }
  };

  const handleResetDefaults = async () => {
    const defaultSlides = [
      createDefaultHeroSlide({
        id: 'slide-1',
        heroBannerDesktop: '',
        heroBannerMobile: '',
      }),
    ];
    const defaultSlider = { ...DEFAULT_HERO_SLIDER };
    setSlides(defaultSlides);
    setSliderSettings(defaultSlider);
    setActiveSlideIdx(0);
    setPreviewSlideIdx(0);
    setAnnConfig({ enabled: true, bg_color: '#F7F7F8', text_color: '#1F2937' });
    const updated = syncHeroIntoSections(defaultSlides, defaultSlider);
    setResetConfirmOpen(false);
    await handleSaveAll(updated);
  };

  const activeFooterMenu = findMenuByAliases(
    contentData.menus,
    selectedFooterHandle === 'footer_shop' ? ['footer_shop', 'footer-shop'] : ['footer_help', 'footer-help']
  );
  const footerMenuItems = activeFooterMenu ? menuItemsLocal.filter((it) => it.menu_id === activeFooterMenu.id) : [];

  const updateFooterItemsForMenu = (menuId: number, nextMenuItems: any[]) => {
    const others = menuItemsLocal.filter((it) => it.menu_id !== menuId);
    setMenuItemsLocal([...others, ...nextMenuItems]);
  };

  const visiblePreviewSlides = slides.filter((s) => s.visible !== false);
  const previewSlides = visiblePreviewSlides.length > 0 ? visiblePreviewSlides : slides;
  const previewSlide = previewSlides[previewSlideIdx % Math.max(1, previewSlides.length)] || currentSlide;
  const previewBannerSources = resolveHeroBannerSources(previewSlide);
  const previewImg =
    previewDevice === 'mobile' ? previewBannerSources.displayMobile : previewBannerSources.displayDesktop;
  const currentBannerSources = resolveHeroBannerSources(currentSlide);
  const previewHeightPx =
    previewDevice === 'mobile'
      ? Math.round((sliderSettings.heightMobileVh / 100) * 440)
      : Math.round((sliderSettings.heightDesktopVh / 100) * 340);

  return (
    <div className="space-y-6 admin-fade-in">
      <AdminSectionHeader
        eyebrow="Storefront Visuals"
        title={
          activePanel === 'banner'
            ? 'Hero Banner Manager'
            : activePanel === 'typography'
              ? 'Typography'
              : 'Theme, Sections & Navigation'
        }
        subtitle={
          activePanel === 'typography'
            ? 'Customize Primary Text, Headings, and Subheadings independently with modern 2026 e-commerce font pairings.'
            : 'Upload separate Desktop and Mobile hero banners, tune overlay framing, and configure homepage sections.'
        }
        actions={
          <>
            <AdminButton type="button" size="sm" variant="outline" onClick={() => setResetConfirmOpen(true)}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Defaults</span>
            </AdminButton>
            <AdminButton type="button" size="sm" disabled={savingAll} onClick={() => handleSaveAll()}>
              <Save className="h-3.5 w-3.5" />
              <span>{savingAll ? 'Saving...' : 'Save & Publish'}</span>
            </AdminButton>
          </>
        }
      />

      {/* LIVE STOREFRONT PREVIEW */}
      {activePanel !== 'typography' && (
      <AdminCard className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1F2937]">Live Storefront Banner Preview</h3>
            <p className="text-xs text-[#6B7280]">
              Switch between Desktop and Mobile to check your hero image framing, text contrast, and height.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 text-xs">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                previewDevice === 'desktop' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                previewDevice === 'mobile' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Mobile</span>
            </button>
          </div>
        </div>

        <div className="flex justify-center rounded-xl bg-[#F3F4F6] border border-[#E8E8E8] p-3 sm:p-5 overflow-hidden">
          <div
            className={`w-full overflow-hidden rounded-lg border border-[#E8E8E8] bg-white shadow-sm transition-all ${
              previewDevice === 'mobile' ? 'max-w-[375px]' : 'max-w-full'
            }`}
          >
            {annConfig.enabled && (
              <div
                className="px-4 py-1.5 text-center text-[10px] tracking-[0.12em] uppercase truncate border-b border-[#E8E8E8]"
                style={{
                  backgroundColor: annConfig.bg_color || '#F7F7F8',
                  color: annConfig.text_color || '#1F2937',
                }}
              >
                {annMessages[0] || 'Delivery All Over Pakistan | Easy 7-Day Exchange'}
              </div>
            )}

            <div className="flex items-center justify-between border-b border-[#E8E8E8] bg-white px-4 py-2 text-[10px]">
              <span className="inline-flex items-center gap-1.5 font-semibold tracking-wider text-[#1F2937]">
                {settings?.logo_url ? (
                  <img
                    src={settings.logo_url}
                    alt={settings?.logo_text || 'Outfits By KD'}
                    referrerPolicy="no-referrer"
                    className="h-5 w-auto max-w-[64px] object-contain"
                  />
                ) : null}
                <span>{settings?.logo_text || 'OUTFITS BY KD'}</span>
              </span>
              {previewDevice === 'desktop' ? (
                <div className="flex gap-3 text-[#6B7280]">
                  <span className="text-[#1F2937] font-medium underline underline-offset-4">Home</span>
                  <span>New In</span>
                  <span>Collections</span>
                  <span>Journal</span>
                </div>
              ) : (
                <span className="text-[#6B7280]">☰ Menu</span>
              )}
            </div>

            {previewSlide && (() => {
              const rawText = String(previewSlide.textColor || '').trim().toLowerCase();
              const isDefaultOrWhite =
                !rawText || ['#ffffff', '#f2efe9', '#faf9f6', '#fff', '#f7f7f8', '#1f2937'].includes(rawText);
              const normalizedText = isDefaultOrWhite
                ? '#EAE7E1'
                : previewSlide.textColor || '#EAE7E1';
              return (
                <div
                  style={{ minHeight: `${previewHeightPx}px` }}
                  className={`relative w-full overflow-hidden bg-[#F7F7F8] flex ${
                    previewSlide.verticalAlign === 'top'
                      ? 'items-start pt-6'
                      : previewSlide.verticalAlign === 'bottom'
                      ? 'items-end pb-7'
                      : 'items-center py-6'
                  }`}
                >
                  {previewImg ? (() => {
                    const previewFocal = getHeroFocalPoint(previewSlide, previewDevice);
                    return (
                      <img
                        src={previewImg}
                        alt="Hero preview"
                        style={
                          previewSlide.fit === 'cover'
                            ? { objectPosition: `${previewFocal.x}% ${previewFocal.y}%` }
                            : undefined
                        }
                        className={`absolute inset-0 h-full w-full ${
                          previewSlide.fit === 'contain' ? 'object-contain bg-[#F7F7F8]' : 'object-cover'
                        }`}
                      />
                    );
                  })() : (
                    <div
                      className="absolute inset-0 h-full w-full bg-[radial-gradient(circle_at_top_right,#FFFFFF_0%,#F7F7F8_55%,#EFEFEF_100%)]"
                      aria-hidden="true"
                    />
                  )}
                  {previewSlide.overlayOpacity > 0 && (
                    <div
                      className="pointer-events-none absolute inset-0 z-[5]"
                      style={{ backgroundColor: hexToRgba(previewSlide.overlayColor || '#000000', previewSlide.overlayOpacity) }}
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className="relative z-10 w-full px-6 flex flex-col items-start text-left gap-2.5"
                    style={{ color: normalizedText }}
                  >
                    <p
                      className={`font-semibold leading-tight max-w-md ${
                        previewSlide.fontSize === 'sm'
                          ? 'text-lg sm:text-xl'
                          : previewSlide.fontSize === 'md'
                          ? 'text-xl sm:text-2xl'
                          : previewSlide.fontSize === 'xl'
                          ? 'text-2xl sm:text-4xl'
                          : 'text-xl sm:text-3xl'
                      }`}
                      style={{
                        textShadow: isDefaultOrWhite ? '0 1px 10px rgba(0, 0, 0, 0.28)' : 'none',
                      }}
                    >
                      {previewSlide.heading}
                    </p>
                    {(() => {
                      const previewBtns = getHeroSlideButtons(previewSlide).filter((b) => String(b.text || '').trim().length > 0);
                      if (previewBtns.length === 0) return null;
                      return (
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          {previewBtns.map((btn) => {
                            const colors = resolveHeroButtonColors(btn, normalizedText);
                            return (
                              <span
                                key={btn.id}
                                style={colors}
                                className="inline-flex items-center gap-1 rounded-lg border px-3.5 py-1.5 text-[10px] uppercase tracking-[0.12em] font-semibold"
                              >
                                <span>{btn.text}</span>
                                {btn.showArrow !== false && <ArrowRight className="h-3 w-3" />}
                              </span>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>

                  {sliderSettings.showArrows && previewSlides.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewSlideIdx((i) => (i - 1 + previewSlides.length) % previewSlides.length)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 z-20 rounded-full border border-[#E8E8E8] bg-white/90 p-1 text-[#1F2937] cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewSlideIdx((i) => (i + 1) % previewSlides.length)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 z-20 rounded-full border border-[#E8E8E8] bg-white/90 p-1 text-[#1F2937] cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  {sliderSettings.showDots && previewSlides.length > 1 && (
                    <div className="absolute bottom-2 inset-x-0 z-20 flex justify-center gap-1.5">
                      {previewSlides.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setPreviewSlideIdx(idx)}
                          className={`h-1.5 rounded-full cursor-pointer ${
                            idx === previewSlideIdx % previewSlides.length ? 'w-5 bg-[#1F2937]' : 'w-1.5 bg-[#1F2937]/30'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </AdminCard>
      )}

      {/* Sub-navigation pills */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'banner', label: `Hero Banner Slides (${slides.length})` },
          { id: 'typography', label: 'Typography' },
          { id: 'announcement', label: 'Announcement Bar & Backdrop' },
          { id: 'sections', label: 'Homepage Sections & Journal' },
          { id: 'footer', label: 'Footer Links' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActivePanel(item.id as any)}
            className={`rounded-lg border px-4 py-2 text-xs font-medium cursor-pointer transition-colors ${
              activePanel === item.id
                ? 'border-[#1F2937] bg-[#1F2937] text-white'
                : 'border-[#E8E8E8] bg-white text-[#4B5563] hover:border-[#D1D5DB] hover:text-[#1F2937]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* PANEL 1: HERO BANNER SLIDER */}
      {activePanel === 'banner' && currentSlide && (
        <div className="space-y-6">
          <AdminCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#1F2937]">Hero Slides</h3>
                <p className="text-xs text-[#6B7280]">
                  Drag slides to reorder or select one to edit its separate Desktop and Mobile banner images.
                </p>
              </div>
              <AdminButton
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const next = [
                    ...slides,
                    createDefaultHeroSlide({
                      id: `slide-${Date.now()}`,
                      heading: `New Seasonal Slide ${slides.length + 1}`,
                    }),
                  ];
                  setSlides(next);
                  setActiveSlideIdx(next.length - 1);
                  setPreviewSlideIdx(next.length - 1);
                  syncHeroIntoSections(next, sliderSettings);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Slide</span>
              </AdminButton>
            </div>

            <div className="flex flex-wrap gap-3">
              {slides.map((sl, idx) => (
                <div
                  key={sl.id}
                  draggable
                  onDragStart={() => setDragSlideIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragSlideIdx !== null && dragSlideIdx !== idx) {
                      const copy = [...slides];
                      const [moved] = copy.splice(dragSlideIdx, 1);
                      copy.splice(idx, 0, moved);
                      setSlides(copy);
                      setActiveSlideIdx(idx);
                      syncHeroIntoSections(copy, sliderSettings);
                    }
                    setDragSlideIdx(null);
                  }}
                  onClick={() => {
                    setActiveSlideIdx(idx);
                    setPreviewSlideIdx(idx);
                  }}
                  className={`flex items-center gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-all ${
                    activeSlideIdx === idx
                      ? 'border-[#1F2937] bg-[#F7F7F8] ring-1 ring-[#1F2937]'
                      : 'border-[#E8E8E8] bg-white hover:border-[#D1D5DB]'
                  } ${sl.visible === false ? 'opacity-50' : ''}`}
                >
                  <GripVertical className="h-3.5 w-3.5 text-[#9CA3AF] shrink-0" />
                  {resolveHeroBannerSources(sl).displayDesktop ? (
                    <img
                      src={resolveHeroBannerSources(sl).displayDesktop}
                      alt={sl.heading}
                      className="h-10 w-16 rounded-md object-cover border border-[#E8E8E8]"
                    />
                  ) : (
                    <div className="h-10 w-16 rounded-md border border-[#E8E8E8] bg-[#F3F4F6] flex items-center justify-center text-[10px] font-medium text-[#6B7280]">
                      Empty
                    </div>
                  )}
                  <div className="min-w-0 max-w-[140px]">
                    <p className="text-xs font-semibold text-[#1F2937] truncate">Slide {idx + 1}</p>
                    <p className="text-[11px] text-[#6B7280] truncate">{sl.heading || 'Untitled'}</p>
                  </div>
                  <button
                    type="button"
                    title={sl.visible === false ? 'Show slide' : 'Hide slide'}
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = slides.map((s, i) => (i === idx ? { ...s, visible: s.visible === false } : s));
                      setSlides(next);
                      syncHeroIntoSections(next, sliderSettings);
                    }}
                    className="p-1 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                  >
                    {sl.visible === false ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  {slides.length > 1 && (
                    <button
                      type="button"
                      title="Delete slide"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = slides.filter((_, i) => i !== idx);
                        setSlides(next);
                        setActiveSlideIdx(Math.max(0, idx - 1));
                        syncHeroIntoSections(next, sliderSettings);
                      }}
                      className="p-1 text-[#DC2626] hover:opacity-80 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </AdminCard>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Desktop + Mobile Separate Banner Uploaders */}
            <AdminCard className="lg:col-span-6 p-5 space-y-5">
              <h3 className="text-sm font-semibold text-[#1F2937]">Slide {activeSlideIdx + 1} Images & Framing</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Desktop Banner Uploader */}
                <div
                  onClick={() => setPreviewDevice('desktop')}
                  className={`rounded-xl border bg-[#F7F7F8] p-4 space-y-3 flex flex-col cursor-pointer transition-colors ${
                    previewDevice === 'desktop' ? 'border-[#1F2937] ring-1 ring-[#1F2937]/15' : 'border-[#E8E8E8] hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#1F2937]">Desktop Banner (PC)</p>
                      <p className="text-[11px] text-[#6B7280]">Recommended 1920 × 800 px</p>
                    </div>
                    <AdminBadge
                      tone={
                        currentBannerSources.hasDesktopOwn
                          ? 'success'
                          : 'neutral'
                      }
                    >
                      {currentBannerSources.hasDesktopOwn ? 'Own Image' : 'Not Uploaded'}
                    </AdminBadge>
                  </div>

                  <div className="aspect-[16/9] w-full overflow-hidden rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center">
                    {currentBannerSources.displayDesktop ? (() => {
                      const df = getHeroFocalPoint(currentSlide, 'desktop');
                      return (
                        <img
                          src={currentBannerSources.displayDesktop}
                          alt="Desktop banner preview"
                          style={{ objectPosition: `${df.x}% ${df.y}%` }}
                          className={`h-full w-full ${currentSlide.fit === 'contain' ? 'object-contain' : 'object-cover'}`}
                        />
                      );
                    })() : (
                      <span className="text-[11px] text-[#6B7280]">No Desktop Banner</span>
                    )}
                  </div>

                  <input
                    ref={desktopInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleSlideImageUpload(f, 'desktop');
                    }}
                  />
                  <div className="flex items-center gap-2 mt-auto pt-1">
                    <AdminButton
                      type="button"
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={uploadingTarget !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewDevice('desktop');
                        desktopInputRef.current?.click();
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {uploadingTarget === 'desktop'
                          ? 'Uploading...'
                          : currentBannerSources.hasDesktopOwn
                          ? 'Replace'
                          : 'Upload Desktop'}
                      </span>
                    </AdminButton>
                    <AdminButton
                      type="button"
                      size="sm"
                      variant="danger"
                      disabled={!currentBannerSources.hasDesktopOwn || uploadingTarget !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSlideImageDelete('desktop');
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </AdminButton>
                  </div>
                </div>

                {/* Mobile Banner Uploader */}
                <div
                  onClick={() => setPreviewDevice('mobile')}
                  className={`rounded-xl border bg-[#F7F7F8] p-4 space-y-3 flex flex-col cursor-pointer transition-colors ${
                    previewDevice === 'mobile' ? 'border-[#1F2937] ring-1 ring-[#1F2937]/15' : 'border-[#E8E8E8] hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#1F2937]">Mobile Banner</p>
                      <p className="text-[11px] text-[#6B7280]">Recommended 1080 × 1350 px</p>
                    </div>
                    <AdminBadge
                      tone={
                        currentBannerSources.hasMobileOwn
                          ? 'success'
                          : 'neutral'
                      }
                    >
                      {currentBannerSources.hasMobileOwn ? 'Own Image' : 'Not Uploaded'}
                    </AdminBadge>
                  </div>

                  <div className="aspect-[4/5] max-h-36 mx-auto w-28 overflow-hidden rounded-lg border border-[#E8E8E8] bg-white flex items-center justify-center">
                    {currentBannerSources.displayMobile ? (() => {
                      const mf = getHeroFocalPoint(currentSlide, 'mobile');
                      return (
                        <img
                          src={currentBannerSources.displayMobile}
                          alt="Mobile banner preview"
                          style={{ objectPosition: `${mf.x}% ${mf.y}%` }}
                          className={`h-full w-full ${currentSlide.fit === 'contain' ? 'object-contain' : 'object-cover'}`}
                        />
                      );
                    })() : (
                      <span className="text-[10px] text-[#6B7280]">No Mobile Banner</span>
                    )}
                  </div>

                  <input
                    ref={mobileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleSlideImageUpload(f, 'mobile');
                    }}
                  />
                  <div className="flex items-center gap-2 mt-auto pt-1">
                    <AdminButton
                      type="button"
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={uploadingTarget !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewDevice('mobile');
                        mobileInputRef.current?.click();
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {uploadingTarget === 'mobile'
                          ? 'Uploading...'
                          : currentBannerSources.hasMobileOwn
                          ? 'Replace'
                          : 'Upload Mobile'}
                      </span>
                    </AdminButton>
                    <AdminButton
                      type="button"
                      size="sm"
                      variant="danger"
                      disabled={!currentBannerSources.hasMobileOwn || uploadingTarget !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSlideImageDelete('mobile');
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </AdminButton>
                  </div>
                </div>
              </div>

              {/* Fit, Overlay & Focal Point */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start pt-2 border-t border-[#E8E8E8]">
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">Image Fit</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['cover', 'contain'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateSlide({ fit: mode })}
                          className={`rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                            currentSlide.fit === mode
                              ? 'border-[#1F2937] bg-[#1F2937] text-white'
                              : 'border-[#E8E8E8] bg-white text-[#4B5563] hover:text-[#1F2937]'
                          }`}
                        >
                          {mode === 'cover' ? 'Cover (Fill)' : 'Contain (Full)'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#374151]">Overlay Tint</span>
                      <span className="font-mono text-[#1F2937]">{currentSlide.overlayOpacity}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={currentSlide.overlayColor}
                        onChange={(e) => updateSlide({ overlayColor: e.target.value })}
                        className="h-8 w-10 rounded border border-[#E8E8E8] bg-white cursor-pointer"
                      />
                      <input
                        type="range"
                        min={0}
                        max={85}
                        value={currentSlide.overlayOpacity}
                        onChange={(e) => updateSlide({ overlayOpacity: Number(e.target.value) })}
                        className="flex-1 accent-[#1F2937]"
                      />
                    </div>
                  </div>
                </div>

                {(() => {
                  const isMobileTarget = previewDevice === 'mobile';
                  const activeFocal = getHeroFocalPoint(currentSlide, previewDevice);
                  const targetImg = isMobileTarget
                    ? currentBannerSources.displayMobile
                    : currentBannerSources.displayDesktop;
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#374151] inline-flex items-center gap-1">
                          <Crosshair className="h-3.5 w-3.5 text-[#1F2937]" /> Focal Point
                        </span>
                        <div className="inline-flex rounded-md border border-[#E8E8E8] bg-[#F7F7F8] p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setPreviewDevice('desktop')}
                            className={`rounded px-2 py-0.5 font-medium cursor-pointer transition-colors ${
                              !isMobileTarget ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
                            }`}
                          >
                            PC
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewDevice('mobile')}
                            className={`rounded px-2 py-0.5 font-medium cursor-pointer transition-colors ${
                              isMobileTarget ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
                            }`}
                          >
                            Mobile
                          </button>
                        </div>
                        <span className="font-mono text-[11px] text-[#6B7280]">
                          {activeFocal.x}% · {activeFocal.y}%
                        </span>
                      </div>
                      <div
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const fx = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
                          const fy = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
                          if (isMobileTarget) {
                            updateSlide({ focalXMobile: fx, focalYMobile: fy });
                          } else {
                            updateSlide({ focalXDesktop: fx, focalYDesktop: fy, focalX: fx, focalY: fy });
                          }
                        }}
                        className={`relative w-full overflow-hidden rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] cursor-crosshair ${
                          isMobileTarget ? 'aspect-[4/5] max-h-48 mx-auto w-auto' : 'aspect-[16/10]'
                        }`}
                      >
                        {targetImg ? (
                          <img src={targetImg} alt={isMobileTarget ? 'Mobile focal target' : 'PC focal target'} className="h-full w-full object-contain" />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-[10px] text-[#6B7280] px-2 text-center">
                            {isMobileTarget ? 'Upload Mobile Banner' : 'Upload Desktop Banner'}
                          </div>
                        )}
                        <span
                          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#1F2937] shadow"
                          style={{ left: `${activeFocal.x}%`, top: `${activeFocal.y}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-[#6B7280]">
                        {isMobileTarget
                          ? 'Editing Mobile focal point only — PC focal point stays separate.'
                          : 'Editing PC focal point only — Mobile focal point stays separate.'}
                      </p>
                    </div>
                  );
                })()}
              </div>
            </AdminCard>

            {/* Copy, Placement & Buttons */}
            <AdminCard className="lg:col-span-6 p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#1F2937]">Slide {activeSlideIdx + 1} Text & Buttons</h3>
              <AdminInput
                label="Heading"
                value={currentSlide.heading}
                onChange={(e) => updateSlide({ heading: e.target.value })}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-[#374151] mb-1">Vertical Align</label>
                  <select
                    value={currentSlide.verticalAlign}
                    onChange={(e) => updateSlide({ verticalAlign: e.target.value as any })}
                    className="w-full rounded-lg border border-[#E8E8E8] bg-white px-2.5 py-2 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  >
                    <option value="top">Top</option>
                    <option value="middle">Middle</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#374151] mb-1">Font Size</label>
                  <select
                    value={currentSlide.fontSize}
                    onChange={(e) => updateSlide({ fontSize: e.target.value as any })}
                    className="w-full rounded-lg border border-[#E8E8E8] bg-white px-2.5 py-2 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  >
                    <option value="sm">Small</option>
                    <option value="md">Medium</option>
                    <option value="lg">Large</option>
                    <option value="xl">Extra Large</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#374151] mb-1">Heading Color</label>
                  <input
                    type="color"
                    value={
                      !currentSlide.textColor ||
                      ['#fff', '#ffffff', '#f2efe9', '#faf9f6', '#f7f7f8', '#1f2937'].includes(
                        String(currentSlide.textColor).trim().toLowerCase()
                      )
                        ? '#EAE7E1'
                        : currentSlide.textColor
                    }
                    onChange={(e) => updateSlide({ textColor: e.target.value })}
                    className="h-[34px] w-full rounded-lg border border-[#E8E8E8] bg-white cursor-pointer"
                  />
                </div>
              </div>

              {/* Dynamic Buttons Editor */}
              {(() => {
                const effectiveHeadingHex =
                  !currentSlide.textColor ||
                  ['#fff', '#ffffff', '#f2efe9', '#faf9f6', '#f7f7f8', '#1f2937'].includes(
                    String(currentSlide.textColor).trim().toLowerCase()
                  )
                    ? '#EAE7E1'
                    : currentSlide.textColor;
                const slideButtons = getHeroSlideButtons(currentSlide);
                const commitButtons = (nextButtons: HeroButton[]) => {
                  updateSlide({
                    buttons: nextButtons,
                    buttonText: nextButtons[0]?.text ?? '',
                    buttonLink: nextButtons[0]?.link ?? '/collections/all',
                  });
                };

                return (
                  <div className="space-y-3 border-t border-[#E8E8E8] pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#1F2937]">Buttons ({slideButtons.length})</p>
                        <p className="text-[11px] text-[#6B7280]">
                          Buttons follow the heading color by default, or customize each button individually.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextBtn: HeroButton = {
                            id: `btn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            text: slideButtons.length === 0 ? 'Shop Now' : 'View Collection',
                            link: '/collections/all',
                            style: slideButtons.length === 0 ? 'solid' : 'outline',
                            syncWithHeading: true,
                            showArrow: slideButtons.length === 0,
                          };
                          commitButtons([...slideButtons, nextBtn]);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#1F2937] bg-[#1F2937] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#374151] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Button</span>
                      </button>
                    </div>

                    {slideButtons.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[#E8E8E8] bg-[#F7F7F8] px-3 py-4 text-center text-xs text-[#6B7280]">
                        No buttons on this slide. Click <strong className="text-[#1F2937]">Add Button</strong> to add one.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {slideButtons.map((btn, bi) => {
                          const patchBtn = (patch: Partial<HeroButton>) => {
                            commitButtons(slideButtons.map((b, idx) => (idx === bi ? { ...b, ...patch } : b)));
                          };
                          const followHeading = btn.syncWithHeading !== false;
                          const resolvedPreview = resolveHeroButtonColors(btn, effectiveHeadingHex);

                          return (
                            <div
                              key={btn.id}
                              className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-3 space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#1F2937]">
                                  Button {bi + 1}
                                </span>
                                <div className="flex items-center gap-1">
                                  {bi > 0 && (
                                    <button
                                      type="button"
                                      aria-label="Move button up"
                                      onClick={() => {
                                        const arr = [...slideButtons];
                                        [arr[bi - 1], arr[bi]] = [arr[bi], arr[bi - 1]];
                                        commitButtons(arr);
                                      }}
                                      className="rounded border border-[#E8E8E8] bg-white p-1 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </button>
                                  )}
                                  {bi < slideButtons.length - 1 && (
                                    <button
                                      type="button"
                                      aria-label="Move button down"
                                      onClick={() => {
                                        const arr = [...slideButtons];
                                        [arr[bi + 1], arr[bi]] = [arr[bi], arr[bi + 1]];
                                        commitButtons(arr);
                                      }}
                                      className="rounded border border-[#E8E8E8] bg-white p-1 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                                    >
                                      <ArrowDown className="h-3 w-3" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label="Delete button"
                                    onClick={() => commitButtons(slideButtons.filter((_, idx) => idx !== bi))}
                                    className="rounded border border-[#FECACA] bg-white p-1 text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <AdminInput
                                  label="Button Text"
                                  value={btn.text}
                                  onChange={(e) => patchBtn({ text: e.target.value })}
                                  placeholder="Shop Now"
                                />
                                <AdminInput
                                  label="Button Link"
                                  value={btn.link}
                                  onChange={(e) => patchBtn({ link: e.target.value })}
                                  placeholder="/collections/all"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#374151]">
                                <div className="inline-flex rounded-md border border-[#E8E8E8] bg-white p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => patchBtn({ style: 'solid' })}
                                    className={`rounded px-2 py-1 font-medium cursor-pointer ${
                                      btn.style !== 'outline' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280]'
                                    }`}
                                  >
                                    Solid
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => patchBtn({ style: 'outline' })}
                                    className={`rounded px-2 py-1 font-medium cursor-pointer ${
                                      btn.style === 'outline' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280]'
                                    }`}
                                  >
                                    Outline
                                  </button>
                                </div>

                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={btn.showArrow !== false}
                                    onChange={(e) => patchBtn({ showArrow: e.target.checked })}
                                    className="accent-[#1F2937]"
                                  />
                                  <span>Show arrow</span>
                                </label>

                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={followHeading}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        patchBtn({ syncWithHeading: true });
                                      } else {
                                        patchBtn({
                                          syncWithHeading: false,
                                          bgColor: btn.bgColor || effectiveHeadingHex,
                                          textColor:
                                            btn.textColor ||
                                            (btn.style === 'outline'
                                              ? effectiveHeadingHex
                                              : resolveReadableContrast(effectiveHeadingHex)),
                                          borderColor: btn.borderColor || effectiveHeadingHex,
                                        });
                                      }
                                    }}
                                    className="accent-[#1F2937]"
                                  />
                                  <span>Follow heading color</span>
                                </label>
                              </div>

                              {!followHeading && (
                                <div className="grid grid-cols-3 gap-2 pt-1">
                                  <div>
                                    <label className="block text-[10px] font-medium text-[#6B7280] mb-1">
                                      Background
                                    </label>
                                    <input
                                      type="color"
                                      disabled={btn.style === 'outline'}
                                      value={
                                        btn.bgColor && btn.bgColor.startsWith('#')
                                          ? btn.bgColor
                                          : effectiveHeadingHex
                                      }
                                      onChange={(e) => patchBtn({ bgColor: e.target.value })}
                                      className="h-[32px] w-full rounded border border-[#E8E8E8] bg-white cursor-pointer disabled:opacity-40"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-medium text-[#6B7280] mb-1">
                                      Text
                                    </label>
                                    <input
                                      type="color"
                                      value={
                                        btn.textColor && btn.textColor.startsWith('#')
                                          ? btn.textColor
                                          : resolvedPreview.color
                                      }
                                      onChange={(e) => patchBtn({ textColor: e.target.value })}
                                      className="h-[32px] w-full rounded border border-[#E8E8E8] bg-white cursor-pointer"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-medium text-[#6B7280] mb-1">
                                      Border
                                    </label>
                                    <input
                                      type="color"
                                      value={
                                        btn.borderColor && btn.borderColor.startsWith('#')
                                          ? btn.borderColor
                                          : resolvedPreview.borderColor
                                      }
                                      onChange={(e) => patchBtn({ borderColor: e.target.value })}
                                      className="h-[32px] w-full rounded border border-[#E8E8E8] bg-white cursor-pointer"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </AdminCard>
          </div>

          {/* Height & Playback Controls */}
          <AdminCard className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#1F2937]">Banner Height & Playback</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#374151]">Desktop Height</span>
                  <span className="font-mono text-[#1F2937]">{sliderSettings.heightDesktopVh}vh</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={100}
                  value={sliderSettings.heightDesktopVh}
                  onChange={(e) => updateSliderSettings({ heightDesktopVh: Number(e.target.value) })}
                  className="w-full accent-[#1F2937]"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#374151]">Tablet Height</span>
                  <span className="font-mono text-[#1F2937]">{sliderSettings.heightTabletVh}vh</span>
                </div>
                <input
                  type="range"
                  min={35}
                  max={95}
                  value={sliderSettings.heightTabletVh}
                  onChange={(e) => updateSliderSettings({ heightTabletVh: Number(e.target.value) })}
                  className="w-full accent-[#1F2937]"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#374151]">Mobile Height</span>
                  <span className="font-mono text-[#1F2937]">{sliderSettings.heightMobileVh}svh</span>
                </div>
                <input
                  type="range"
                  min={35}
                  max={95}
                  value={sliderSettings.heightMobileVh}
                  onChange={(e) => updateSliderSettings({ heightMobileVh: Number(e.target.value) })}
                  className="w-full accent-[#1F2937]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 border-t border-[#E8E8E8] pt-4 text-xs text-[#1F2937]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sliderSettings.autoplay}
                  onChange={(e) => updateSliderSettings({ autoplay: e.target.checked })}
                  className="accent-[#1F2937]"
                />
                <span>Autoplay Slides</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sliderSettings.showArrows}
                  onChange={(e) => updateSliderSettings({ showArrows: e.target.checked })}
                  className="accent-[#1F2937]"
                />
                <span>Show Arrows</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sliderSettings.showDots}
                  onChange={(e) => updateSliderSettings({ showDots: e.target.checked })}
                  className="accent-[#1F2937]"
                />
                <span>Show Dots</span>
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[#6B7280]">Speed:</span>
                <input
                  type="range"
                  min={2000}
                  max={10000}
                  step={500}
                  value={sliderSettings.speedMs}
                  onChange={(e) => updateSliderSettings({ speedMs: Number(e.target.value) })}
                  className="w-28 accent-[#1F2937]"
                />
                <span className="font-mono text-[#1F2937]">{(sliderSettings.speedMs / 1000).toFixed(1)}s</span>
              </div>
            </div>
          </AdminCard>
        </div>
      )}

      {/* PANEL 2: ANNOUNCEMENT BAR & BACKDROP */}
      {activePanel === 'announcement' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <AdminCard className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#1F2937]">Announcement Bar</h3>
                <p className="text-xs text-[#6B7280]">Customize rotating top bar notices and visibility.</p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1F2937] cursor-pointer">
                <input
                  type="checkbox"
                  checked={annConfig.enabled}
                  onChange={(e) => setAnnConfig({ ...annConfig, enabled: e.target.checked })}
                  className="accent-[#1F2937]"
                />
                <span>Visible</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Background Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={annConfig.bg_color}
                    onChange={(e) => setAnnConfig({ ...annConfig, bg_color: e.target.value })}
                    className="h-9 w-12 rounded border border-[#E8E8E8] bg-white cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[#6B7280]">{annConfig.bg_color}</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Text Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={annConfig.text_color}
                    onChange={(e) => setAnnConfig({ ...annConfig, text_color: e.target.value })}
                    className="h-9 w-12 rounded border border-[#E8E8E8] bg-white cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[#6B7280]">{annConfig.text_color}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#374151]">Messages</span>
                <AdminButton
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAnnMessages([...annMessages, 'New seasonal offer available across Pakistan'])}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Message</span>
                </AdminButton>
              </div>
              <div className="space-y-2">
                {annMessages.map((msg, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={msg}
                      onChange={(e) => {
                        const next = [...annMessages];
                        next[idx] = e.target.value;
                        setAnnMessages(next);
                      }}
                      className="flex-1 min-h-[38px] rounded-lg border border-[#E8E8E8] bg-white px-3 py-1.5 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={annMessages.length <= 1}
                      onClick={() => setAnnMessages(annMessages.filter((_, i) => i !== idx))}
                      className="p-2 text-[#DC2626] disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </AdminCard>

          <AdminCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#1F2937]">Storefront Backdrop Photo</h3>
                <p className="text-xs text-[#6B7280]">Optional texture photo behind the public storefront canvas.</p>
              </div>
              {(settings?.bg_image || contentData.bgImage) && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiFetch('/api/admin/theme-background', {
                        method: 'PATCH',
                        authScope: 'admin',
                        body: JSON.stringify({ bg_image: '' }),
                      });
                      setContentData((prev: any) => (prev ? { ...prev, bgImage: '' } : prev));
                      try {
                        window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                      } catch {
                        // ignore
                      }
                      await refreshBootstrap();
                      window.dispatchEvent(new Event('obkd:catalog-updated'));
                      showToast('Storefront background reset', 'success');
                    } catch (err: any) {
                      showToast(err?.message || 'Failed to reset background', 'error');
                    }
                  }}
                  className="text-xs text-[#DC2626] hover:underline cursor-pointer"
                >
                  Remove Photo
                </button>
              )}
            </div>
            <div className="h-44 w-full overflow-hidden rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] flex items-center justify-center">
              {(contentData.bgImage || settings?.bg_image) ? (
                <img src={contentData.bgImage || settings?.bg_image} alt="Storefront background preview" className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs text-[#6B7280]">Default Storefront Canvas</span>
              )}
            </div>
            <label className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#1F2937] bg-[#1F2937] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition-colors cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingTarget === 'bg' ? 'Uploading photo...' : 'Upload Background Photo'}</span>
              <input
                type="file"
                accept="image/*"
                disabled={uploadingTarget !== null}
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setUploadingTarget('bg');
                  try {
                    const url = await uploadGalleryPhoto(file, {
                      maxWidth: 1920,
                      maxHeight: 1080,
                      maxBytes: 200 * 1024,
                      category: 'hero',
                    });
                    await apiFetch('/api/admin/theme-background', {
                      method: 'PATCH',
                      authScope: 'admin',
                      body: JSON.stringify({ bg_image: url }),
                    });
                    setContentData((prev: any) => (prev ? { ...prev, bgImage: url } : prev));
                    try {
                      window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                    } catch {
                      // ignore
                    }
                    await refreshBootstrap();
                    window.dispatchEvent(new Event('obkd:catalog-updated'));
                    showToast('Theme background photo updated', 'success');
                  } catch (err: any) {
                    showToast(err.message || 'Failed to upload background photo', 'error');
                  } finally {
                    setUploadingTarget(null);
                  }
                }}
              />
            </label>
          </AdminCard>
        </div>
      )}

      {/* PANEL 3: HOMEPAGE SECTIONS */}
      {activePanel === 'sections' && (
        <div className="space-y-6">
          <AdminCard className="p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#1F2937]">Homepage Sections Order</h3>
              <p className="text-xs text-[#6B7280]">Reorder sections, toggle visibility, or edit headings.</p>
            </div>
            <div className="space-y-2.5">
              {contentData.sections.map((sec: any, idx: number) => (
                <div
                  key={sec.id}
                  draggable
                  onDragStart={() => setDragSectionIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragSectionIdx !== null && dragSectionIdx !== idx) {
                      const copy = [...contentData.sections];
                      const [moved] = copy.splice(dragSectionIdx, 1);
                      copy.splice(idx, 0, moved);
                      setContentData({ ...contentData, sections: copy });
                    }
                    setDragSectionIdx(null);
                  }}
                  className={`rounded-xl border border-[#E8E8E8] p-3.5 flex flex-col sm:flex-row sm:items-center gap-3 ${
                    sec.is_visible ? 'bg-white' : 'bg-[#F7F7F8] opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <GripVertical className="h-4 w-4 text-[#9CA3AF] cursor-grab" />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        const copy = [...contentData.sections];
                        [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                        setContentData({ ...contentData, sections: copy });
                      }}
                      className="p-1.5 rounded border border-[#E8E8E8] bg-white text-[#1F2937] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === contentData.sections.length - 1}
                      onClick={() => {
                        const copy = [...contentData.sections];
                        [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                        setContentData({ ...contentData, sections: copy });
                      }}
                      className="p-1.5 rounded border border-[#E8E8E8] bg-white text-[#1F2937] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <AdminBadge tone="neutral">{SECTION_LABELS[sec.type] || sec.type}</AdminBadge>
                  </div>
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={sec.title ?? ''}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        const copy = [...contentData.sections];
                        if (sec.type === 'hero') {
                          const norm = normalizeHeroConfig(sec);
                          const primaryIdx = Math.max(
                            0,
                            norm.slides.findIndex((s) => s.visible !== false)
                          );
                          const nextSlides = norm.slides.map((s, sIdx) =>
                            sIdx === primaryIdx ? { ...s, heading: nextVal } : s
                          );
                          copy[idx] = {
                            ...sec,
                            title: nextVal,
                            content: { ...(sec.content || {}), slides: nextSlides, slider: norm.slider },
                          };
                          setSlides(nextSlides);
                        } else {
                          copy[idx] = { ...sec, title: nextVal };
                        }
                        skipNextContentSyncRef.current = true;
                        setContentData({ ...contentData, sections: copy });
                      }}
                      className="min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs font-medium text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={sec.subtitle ?? ''}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        const copy = [...contentData.sections];
                        copy[idx] = { ...sec, subtitle: nextVal };
                        skipNextContentSyncRef.current = true;
                        setContentData({ ...contentData, sections: copy });
                      }}
                      className="min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1F2937] cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Boolean(sec.is_visible)}
                      onChange={(e) => {
                        const copy = [...contentData.sections];
                        copy[idx] = { ...sec, is_visible: e.target.checked ? 1 : 0 };
                        skipNextContentSyncRef.current = true;
                        setContentData({ ...contentData, sections: copy });
                      }}
                      className="accent-[#1F2937]"
                    />
                    <span>Visible</span>
                  </label>
                </div>
              ))}
            </div>
          </AdminCard>

          <AdminCard className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#1F2937]">Publish Journal Article</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/api/admin/blog', { method: 'POST', authScope: 'admin', body: JSON.stringify(newPost) });
                  setNewPost({ title: '', excerpt: '', content: '' });
                  loadTab();
                  showToast('Journal article published', 'success');
                } catch (err: any) {
                  showToast(err?.message || 'Failed to publish journal article', 'error');
                }
              }}
              className="space-y-3"
            >
              <AdminInput
                label="Article Title"
                required
                value={newPost.title}
                onChange={(e) => setNewPost({ ...newPost, title: e.target.value })}
              />
              <AdminInput
                label="Excerpt"
                value={newPost.excerpt}
                onChange={(e) => setNewPost({ ...newPost, excerpt: e.target.value })}
              />
              <textarea
                required
                rows={3}
                value={newPost.content}
                onChange={(e) => setNewPost({ ...newPost, content: e.target.value })}
                placeholder="Article body..."
                className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3.5 py-2.5 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
              />
              <AdminButton type="submit" size="sm">
                Publish Article
              </AdminButton>
            </form>
          </AdminCard>
        </div>
      )}

      {/* PANEL 4: FOOTER LINKS */}
      {activePanel === 'footer' && (
        <AdminCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1F2937]">Footer Links</h3>
              <p className="text-xs text-[#6B7280]">Show/hide, reorder, or rename links shown in the store footer.</p>
            </div>
            <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-1 text-xs">
              <button
                type="button"
                onClick={() => setSelectedFooterHandle('footer_shop')}
                className={`rounded-md px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                  selectedFooterHandle === 'footer_shop' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
                }`}
              >
                Shop Links
              </button>
              <button
                type="button"
                onClick={() => setSelectedFooterHandle('footer_help')}
                className={`rounded-md px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                  selectedFooterHandle === 'footer_help' ? 'bg-[#1F2937] text-white' : 'text-[#6B7280] hover:text-[#1F2937]'
                }`}
              >
                Help & Company
              </button>
            </div>
          </div>

          {activeFooterMenu && (
            <div className="space-y-2.5">
              {footerMenuItems.map((item, idx) => (
                <div
                  key={`${item.id}-${idx}`}
                  draggable
                  onDragStart={() => setDragMenuIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragMenuIdx !== null && dragMenuIdx !== idx) {
                      const copy = [...footerMenuItems];
                      const [moved] = copy.splice(dragMenuIdx, 1);
                      copy.splice(idx, 0, moved);
                      updateFooterItemsForMenu(activeFooterMenu.id, copy);
                    }
                    setDragMenuIdx(null);
                  }}
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-xl border border-[#E8E8E8] p-2.5 ${
                    item.is_visible === 0 ? 'bg-[#F7F7F8] opacity-60' : 'bg-white'
                  }`}
                >
                  <GripVertical className="h-4 w-4 text-[#9CA3AF] cursor-grab shrink-0" />
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      const copy = [...footerMenuItems];
                      [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                      updateFooterItemsForMenu(activeFooterMenu.id, copy);
                    }}
                    className="p-1.5 rounded border border-[#E8E8E8] bg-white text-[#1F2937] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === footerMenuItems.length - 1}
                    onClick={() => {
                      const copy = [...footerMenuItems];
                      [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                      updateFooterItemsForMenu(activeFooterMenu.id, copy);
                    }}
                    className="p-1.5 rounded border border-[#E8E8E8] bg-white text-[#1F2937] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <input
                    type="text"
                    value={item.label}
                    placeholder="Link label"
                    onChange={(e) => {
                      const copy = [...footerMenuItems];
                      copy[idx] = { ...copy[idx], label: e.target.value };
                      updateFooterItemsForMenu(activeFooterMenu.id, copy);
                    }}
                    className="flex-1 min-w-[120px] min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-xs font-medium text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={item.url}
                    placeholder="/collections/all"
                    onChange={(e) => {
                      const copy = [...footerMenuItems];
                      copy[idx] = { ...copy[idx], url: e.target.value };
                      updateFooterItemsForMenu(activeFooterMenu.id, copy);
                    }}
                    className="flex-1 min-w-[140px] min-h-[36px] rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-xs font-mono text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#1F2937] cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={item.is_visible !== 0}
                      onChange={(e) => {
                        const copy = [...footerMenuItems];
                        copy[idx] = { ...copy[idx], is_visible: e.target.checked ? 1 : 0 };
                        updateFooterItemsForMenu(activeFooterMenu.id, copy);
                      }}
                      className="accent-[#1F2937]"
                    />
                    <span>Show</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const copy = footerMenuItems.filter((_, i) => i !== idx);
                      updateFooterItemsForMenu(activeFooterMenu.id, copy);
                    }}
                    className="p-1.5 text-[#DC2626] hover:opacity-80 cursor-pointer"
                    title="Delete link"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              <AdminButton
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const next = [
                    ...footerMenuItems,
                    {
                      id: -Date.now(),
                      menu_id: activeFooterMenu.id,
                      parent_id: null,
                      label: 'New Link',
                      url: '/collections/all',
                      position: footerMenuItems.length + 1,
                      is_visible: 1,
                    },
                  ];
                  updateFooterItemsForMenu(activeFooterMenu.id, next);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Footer Link</span>
              </AdminButton>
            </div>
          )}
        </AdminCard>
      )}

      {/* PANEL: TYPOGRAPHY */}
      {activePanel === 'typography' && (
        <TypographyPanel
          value={typographyLocal}
          onChange={setTypographyLocal}
          onSave={handleSaveTypographyOnly}
          saving={savingTypography || savingAll}
        />
      )}

      <AdminConfirmDialog
        open={resetConfirmOpen}
        title="Reset Hero Banner to Defaults?"
        message="Reset hero banner slides, heights, and announcement bar colors back to studio defaults?"
        confirmLabel="Confirm Reset"
        tone="danger"
        onConfirm={handleResetDefaults}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </div>
  );
}
