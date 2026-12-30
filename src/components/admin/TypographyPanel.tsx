import React, { useEffect, useState } from 'react';
import { Check, RotateCcw, Save, Type } from 'lucide-react';
import {
  DEFAULT_TYPOGRAPHY,
  formatFontStack,
  getFontOption,
  loadTypographyCatalogPreviewFonts,
  normalizeRoleSetting,
  ROLE_FONT_CATALOG,
  TYPOGRAPHY_PRESETS,
  type TypographyRoleKey,
  type TypographyRoleSetting,
  type TypographySettings,
} from '../../utils/typography';
import { AdminButton, AdminCard } from './AdminUI';

interface TypographyPanelProps {
  value: TypographySettings;
  onChange: (next: TypographySettings) => void;
  onSave: (next?: TypographySettings) => Promise<void>;
  saving?: boolean;
}

const WEIGHT_LABELS: Record<number, string> = {
  300: 'Light (300)',
  400: 'Regular (400)',
  500: 'Medium (500)',
  600: 'SemiBold (600)',
  700: 'Bold (700)',
};

const ROLE_META: Array<{
  key: TypographyRoleKey;
  title: string;
  scope: string;
  specimen: string;
  basePreviewPx: number;
  uppercase?: boolean;
}> = [
  {
    key: 'heading',
    title: 'Headings',
    scope: 'Hero titles, page headings, and main section titles (H1, H2)',
    specimen: 'Tailored Silhouettes for Every Season',
    basePreviewPx: 30,
  },
  {
    key: 'subheading',
    title: 'Subheadings',
    scope: 'Section subtitles, eyebrows, footer titles, and card headings (H3–H6)',
    specimen: 'Outfits By KD Atelier · Handwoven Capsule',
    basePreviewPx: 16,
  },
  {
    key: 'primary',
    title: 'Primary Text',
    scope: 'Body copy, product descriptions, buttons, prices, and navigation',
    specimen: 'Quality natural fabrics tailored for effortless movement, quiet refinement, and everyday wear across Pakistan.',
    basePreviewPx: 14,
  },
];

function isSameTypography(a: TypographySettings, b: TypographySettings): boolean {
  const keys: TypographyRoleKey[] = ['heading', 'subheading', 'primary'];
  return keys.every((k) => {
    const x = a[k];
    const y = b[k];
    return (
      x.fontFamily === y.fontFamily &&
      x.weight === y.weight &&
      Math.abs(x.letterSpacing - y.letterSpacing) < 0.001 &&
      Math.abs(x.sizeScale - y.sizeScale) < 0.005
    );
  });
}

export function TypographyPanel({ value, onChange, onSave, saving = false }: TypographyPanelProps) {
  const [fontsLoaded, setFontsLoaded] = useState(false);

  useEffect(() => {
    loadTypographyCatalogPreviewFonts();
    setFontsLoaded(true);
  }, []);

  const updateRole = (role: TypographyRoleKey, patch: Partial<TypographyRoleSetting>) => {
    const merged = normalizeRoleSetting({ ...value[role], ...patch }, role);
    onChange({
      ...value,
      [role]: merged,
    });
  };

  const applyPreset = (presetTypography: TypographySettings) => {
    onChange({
      heading: { ...presetTypography.heading },
      subheading: { ...presetTypography.subheading },
      primary: { ...presetTypography.primary },
    });
  };

  const handleReset = () => {
    applyPreset(DEFAULT_TYPOGRAPHY);
  };

  const headingStack = formatFontStack(value.heading.fontFamily, 'heading');
  const subheadingStack = formatFontStack(value.subheading.fontFamily, 'subheading');
  const primaryStack = formatFontStack(value.primary.fontFamily, 'primary');

  return (
    <div className="space-y-6">
      {/* Live Full Storefront Typography Preview */}
      <AdminCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1F2937] flex items-center gap-2">
              <Type className="h-4 w-4 text-[#1F2937]" />
              <span>Live Storefront Typography Preview</span>
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              See how your Headings, Subheadings, and Primary Text pair together before publishing.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <AdminButton type="button" size="sm" variant="outline" onClick={handleReset} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset 2026 Default</span>
            </AdminButton>
            <AdminButton type="button" size="sm" onClick={() => onSave(value)} disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save Typography'}</span>
            </AdminButton>
          </div>
        </div>

        <div
          data-typo-preview="true"
          className="rounded-xl border border-[#E6E7EB] bg-[#FAF9F6] px-6 py-8 sm:px-10 sm:py-10"
        >
          <div className="max-w-2xl mx-auto text-center space-y-3">
            <p
              className="uppercase text-[#6B7280]"
              style={{
                fontFamily: subheadingStack,
                fontWeight: value.subheading.weight,
                letterSpacing: `${Math.max(0.08, value.subheading.letterSpacing + 0.14)}em`,
                fontSize: `${Math.round(11 * value.subheading.sizeScale)}px`,
              }}
            >
              Outfits By KD Atelier · 2026 Collection
            </p>
            <h2
              className="text-[#1F2937] leading-[1.08]"
              style={{
                fontFamily: headingStack,
                fontWeight: value.heading.weight,
                letterSpacing: `${value.heading.letterSpacing}em`,
                fontSize: `${Math.round(38 * value.heading.sizeScale)}px`,
                textWrap: 'balance',
              }}
            >
              Crafted for Warm Days &amp; Quiet Evenings
            </h2>
            <p
              className="text-[#4B5563]"
              style={{
                fontFamily: subheadingStack,
                fontWeight: value.subheading.weight,
                letterSpacing: `${value.subheading.letterSpacing}em`,
                fontSize: `${Math.round(16 * value.subheading.sizeScale)}px`,
              }}
            >
              Breathable linen tailoring paired with hand-finished details.
            </p>
            <p
              className="text-[#6B7280] leading-relaxed max-w-lg mx-auto pt-1"
              style={{
                fontFamily: primaryStack,
                fontWeight: value.primary.weight,
                letterSpacing: `${value.primary.letterSpacing}em`,
                fontSize: `${Math.round(14 * value.primary.sizeScale)}px`,
              }}
            >
              Each garment is cut in small batches from natural fibers for lasting drape and all-day comfort, delivered nationwide with 7-day easy exchanges.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 pt-3">
              <span
                className="tabular-nums text-[#1F2937]"
                style={{
                  fontFamily: primaryStack,
                  fontWeight: Math.max(500, value.primary.weight),
                  letterSpacing: `${value.primary.letterSpacing}em`,
                  fontSize: `${Math.round(15 * value.primary.sizeScale)}px`,
                }}
              >
                PKR 8,500
              </span>
              <span
                className="inline-flex items-center rounded-lg bg-[#1F2937] px-5 py-2.5 text-white uppercase tracking-[0.12em]"
                style={{
                  fontFamily: primaryStack,
                  fontWeight: 600,
                  fontSize: `${Math.round(11 * value.primary.sizeScale)}px`,
                }}
              >
                Explore Collection →
              </span>
            </div>
          </div>
        </div>
      </AdminCard>

      {/* Curated 2026 Font Pairing Presets */}
      <AdminCard className="p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#1F2937]">Curated 2026 E-Commerce Pairings</h3>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Apply a balanced, trending fashion font pairing in one click, then fine-tune any role below.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {TYPOGRAPHY_PRESETS.map((preset) => {
            const active = isSameTypography(value, preset.typography);
            return (
              <button
                key={preset.id}
                type="button"
                data-typo-preview="true"
                onClick={() => applyPreset(preset.typography)}
                className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
                  active
                    ? 'border-[#1F2937] bg-[#F7F7F8] ring-1 ring-[#1F2937]'
                    : 'border-[#E8E8E8] bg-white hover:border-[#9CA3AF]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1F2937]">{preset.name}</span>
                  {active && (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1F2937] text-white shrink-0">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <p
                  className="text-xl text-[#1F2937] mt-2 leading-tight truncate"
                  style={{
                    fontFamily: formatFontStack(preset.typography.heading.fontFamily, 'heading'),
                    fontWeight: preset.typography.heading.weight,
                    letterSpacing: `${preset.typography.heading.letterSpacing}em`,
                  }}
                >
                  Outfits By KD
                </p>
                <p
                  className="text-xs text-[#4B5563] mt-1 truncate"
                  style={{
                    fontFamily: formatFontStack(preset.typography.subheading.fontFamily, 'subheading'),
                    fontWeight: preset.typography.subheading.weight,
                  }}
                >
                  {preset.mood}
                </p>
                <div
                  className="mt-3 pt-2.5 border-t border-[#E8E8E8] flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#6B7280]"
                  style={{ fontFamily: formatFontStack(preset.typography.primary.fontFamily, 'primary') }}
                >
                  <span>H: {preset.typography.heading.fontFamily}</span>
                  <span>S: {preset.typography.subheading.fontFamily}</span>
                  <span>P: {preset.typography.primary.fontFamily}</span>
                </div>
              </button>
            );
          })}
        </div>
      </AdminCard>

      {/* Three Separate Typography Categories */}
      <div className="space-y-4">
        {ROLE_META.map((meta) => {
          const roleVal = value[meta.key];
          const catalog = ROLE_FONT_CATALOG[meta.key];
          const serifs = catalog.filter((f) => f.category === 'serif');
          const sans = catalog.filter((f) => f.category === 'sans-serif');
          const activeFont = getFontOption(roleVal.fontFamily, meta.key) || catalog[0];
          const activeStack = formatFontStack(activeFont.family, meta.key);

          return (
            <AdminCard key={meta.key} className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#F0F1F3] pb-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-[#1F2937]">{meta.title}</h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">{meta.scope}</p>
                </div>
                <span className="text-[11px] font-medium text-[#4B5563] bg-[#F7F7F8] border border-[#E8E8E8] rounded-md px-2.5 py-1">
                  {activeFont.family} · {roleVal.weight}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Font Family */}
                <label className="space-y-1.5">
                  <span className="block text-[11px] font-medium uppercase tracking-[0.08em] text-[#6B7280]">
                    Font Family
                  </span>
                  <select
                    value={roleVal.fontFamily}
                    onChange={(e) => {
                      const nextFont = getFontOption(e.target.value, meta.key);
                      const nextWeight = nextFont?.weights.includes(roleVal.weight)
                        ? roleVal.weight
                        : nextFont?.weights[Math.min(1, (nextFont?.weights.length || 1) - 1)] || 400;
                      updateRole(meta.key, {
                        fontFamily: e.target.value,
                        weight: nextWeight,
                      });
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  >
                    {serifs.length > 0 && (
                      <optgroup label="Editorial Serifs">
                        {serifs.map((f) => (
                          <option key={f.family} value={f.family}>
                            {f.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {sans.length > 0 && (
                      <optgroup label="Modern Sans-Serifs">
                        {sans.map((f) => (
                          <option key={f.family} value={f.family}>
                            {f.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <span className="block text-[11px] text-[#9CA3AF]">{activeFont.styleNote}</span>
                </label>

                {/* Weight */}
                <label className="space-y-1.5">
                  <span className="block text-[11px] font-medium uppercase tracking-[0.08em] text-[#6B7280]">
                    Font Weight
                  </span>
                  <select
                    value={roleVal.weight}
                    onChange={(e) => updateRole(meta.key, { weight: Number(e.target.value) })}
                    className="w-full min-h-[40px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  >
                    {activeFont.weights.map((w) => (
                      <option key={w} value={w}>
                        {WEIGHT_LABELS[w] || w}
                      </option>
                    ))}
                  </select>
                  <span className="block text-[11px] text-[#9CA3AF]">Supported weights for {activeFont.label}</span>
                </label>

                {/* Size Scale */}
                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[#6B7280]">
                    <span>Size Scale</span>
                    <span className="tabular-nums text-[#1F2937]">{Math.round(roleVal.sizeScale * 100)}%</span>
                  </div>
                  <div className="min-h-[40px] flex items-center">
                    <input
                      type="range"
                      min={0.85}
                      max={1.25}
                      step={0.01}
                      value={roleVal.sizeScale}
                      onChange={(e) => updateRole(meta.key, { sizeScale: Number(e.target.value) })}
                      className="w-full accent-[#1F2937] cursor-pointer"
                    />
                  </div>
                  <span className="block text-[11px] text-[#9CA3AF]">85% compact – 125% expressive</span>
                </label>

                {/* Letter Spacing */}
                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[#6B7280]">
                    <span>Letter Spacing</span>
                    <span className="tabular-nums text-[#1F2937]">
                      {roleVal.letterSpacing > 0 ? `+${roleVal.letterSpacing}` : roleVal.letterSpacing}em
                    </span>
                  </div>
                  <div className="min-h-[40px] flex items-center">
                    <input
                      type="range"
                      min={-0.04}
                      max={0.14}
                      step={0.005}
                      value={roleVal.letterSpacing}
                      onChange={(e) => updateRole(meta.key, { letterSpacing: Number(e.target.value) })}
                      className="w-full accent-[#1F2937] cursor-pointer"
                    />
                  </div>
                  <span className="block text-[11px] text-[#9CA3AF]">Negative tightens, positive opens up</span>
                </label>
              </div>

              {/* Individual Live Specimen */}
              <div
                data-typo-preview="true"
                className="rounded-lg border border-[#E8E8E8] bg-[#FAFAFB] px-4 py-3.5 overflow-hidden"
              >
                <p
                  className="text-[#1F2937] leading-snug"
                  style={{
                    fontFamily: fontsLoaded ? activeStack : activeFont.fallback,
                    fontWeight: roleVal.weight,
                    letterSpacing: `${roleVal.letterSpacing}em`,
                    fontSize: `${Math.round(meta.basePreviewPx * roleVal.sizeScale)}px`,
                    textTransform: meta.uppercase ? 'uppercase' : 'none',
                  }}
                >
                  {meta.specimen}
                </p>
              </div>
            </AdminCard>
          );
        })}
      </div>
    </div>
  );
}
