import type { ProductOption, ProductVariant } from '../../types/store';

export type ShoeSilhouette = 'runner' | 'court' | 'hightop' | 'knit' | 'trail' | 'classic';
export type ShoeMaterialFinish = 'leather' | 'suede' | 'knit';

export interface ShoeItem {
  id: string;
  productId?: number | null;
  productType?: string;
  name: string;
  tagline: string;
  /** Regular price in PKR */
  price: number;
  /** Optional discounted sale price in PKR */
  salePrice?: number | null;
  /** Sizes (supports numeric shoe sizes like 40, 41 and clothing sizes like S, M, L, XL) */
  sizes: Array<string | number>;
  /** Optional product colors */
  colors?: string[];
  /** Optional fabric/material text */
  fabric?: string;
  /** Full dynamic product options (Size, Color, etc.) when linked to a catalog product */
  options?: ProductOption[];
  /** Full dynamic product variants when linked to a catalog product */
  variants?: ProductVariant[];
  /**
   * Optional .glb 3D model URL (e.g. "/models/air-runner.glb" or HTTPS CDN URL).
   * Used when ShoeShowcase3D is rendered with mode="3d".
   */
  modelUrl: string;
  /**
   * Optional second .glb 3D model URL for the second shoe in the pair.
   * When omitted, the primary model is duplicated and mirrored (scale.x = -1).
   */
  secondModelUrl?: string;
  /**
   * Transparent PNG cutout image URL used for the 2.5D floating carousel
   * and inside the View Details preview.
   */
  image: string;
  /**
   * Optional transparent PNG image URL for the second shoe in the pair.
   * When omitted, the primary image is duplicated and mirrored (scaleX(-1)).
   */
  secondImage?: string;
  /** Primary body color (hex) */
  color: string;
  /** Accent trim / center floor glow tint (hex) */
  accentColor: string;
  /** Secondary upper panel color (hex) */
  secondaryColor?: string;
  /** Midsole color (hex) */
  soleColor?: string;
  /** Outsole rubber color (hex) */
  outsoleColor?: string;
  /** Lace color (hex) */
  laceColor?: string;
  /** Optional silhouette variant */
  silhouette?: ShoeSilhouette;
  /** Upper surface finish */
  materialFinish?: ShoeMaterialFinish;
  /** Short editorial description shown in the View Details drawer */
  description?: string;
}

/**
 * 6 realistic studio sneakers ready to display in the 2.5D floating showcase.
 * To swap in your own shoes:
 *   1. Replace each `image` with your own transparent PNG URL.
 *   2. Update name, tagline, price (PKR), sizes, and accentColor.
 */
export const SAMPLE_SHOES: ShoeItem[] = [
  {
    id: 'kd-shoe-crimson-pulse',
    name: 'Aero Pulse Low',
    tagline: 'Sculpted comfort meets street velocity',
    price: 12900,
    sizes: [39, 40, 41, 42, 43, 44],
    modelUrl: '',
    image: '/src/assets/images/shoe_aero_pulse_cutout.webp',
    color: '#D9466C',
    accentColor: '#FF4F87',
    secondaryColor: '#F4F3F6',
    soleColor: '#F8F7F9',
    outsoleColor: '#232028',
    laceColor: '#FFFFFF',
    silhouette: 'runner',
    materialFinish: 'knit',
    description:
      'Engineered with a breathable micro-knit upper, responsive dual-density midsole, and sculpted heel stabilizer for all-day urban stride.',
  },
  {
    id: 'kd-shoe-obsidian-court',
    name: 'Obsidian Court 88',
    tagline: 'Tumbled leather, understated edge',
    price: 14500,
    sizes: [40, 41, 42, 43, 44, 45],
    modelUrl: '',
    image: '/src/assets/images/shoe_obsidian_court_cutout.webp?v=2',
    color: '#2A2D36',
    accentColor: '#8B95B5',
    secondaryColor: '#414654',
    soleColor: '#EAE8E4',
    outsoleColor: '#191B21',
    laceColor: '#2A2D36',
    silhouette: 'classic',
    materialFinish: 'leather',
    description:
      'Low-profile heritage court silhouette built from full-grain matte leather with a padded ankle collar and stitched cupsole.',
  },
  {
    id: 'kd-shoe-ivory-cloud',
    name: 'Cloudstride Ivory',
    tagline: 'Minimalist silhouette for daily rotation',
    price: 11800,
    sizes: [38, 39, 40, 41, 42, 43],
    modelUrl: '',
    image: '/src/assets/images/shoe_cloudstride_ivory_cutout.webp?v=2',
    color: '#EAE5DC',
    accentColor: '#D4B48F',
    secondaryColor: '#D6CEC1',
    soleColor: '#FBF9F6',
    outsoleColor: '#8E7B68',
    laceColor: '#F5F2EC',
    silhouette: 'court',
    materialFinish: 'leather',
    description:
      'Clean tonal leather paired with warm sand suede accents and a gum-inspired outsole. Effortlessly bridges tailored and casual wear.',
  },
  {
    id: 'kd-shoe-cobalt-high',
    name: 'Apex High Cobalt',
    tagline: 'Heritage high-top rebuilt for now',
    price: 16200,
    sizes: [40, 41, 42, 43, 44],
    modelUrl: '',
    image: '/src/assets/images/shoe_apex_cobalt_cutout.webp',
    color: '#2759C9',
    accentColor: '#4D94FF',
    secondaryColor: '#F2F4F8',
    soleColor: '#F5F6FA',
    outsoleColor: '#1E3C8C',
    laceColor: '#F4F6FA',
    silhouette: 'hightop',
    materialFinish: 'leather',
    description:
      'Extended padded ankle cuff for locked-in support, perforated toe box for airflow, and crisp contrast paneling inspired by classic hardwood icons.',
  },
  {
    id: 'kd-shoe-terracotta-trail',
    name: 'Dune Runner Suede',
    tagline: 'Brushed suede built for rugged grace',
    price: 13600,
    sizes: [39, 40, 41, 42, 43, 44],
    modelUrl: '',
    image: '/src/assets/images/shoe_dune_terracotta_cutout.webp',
    color: '#B85D3B',
    accentColor: '#E5885A',
    secondaryColor: '#DFC7B1',
    soleColor: '#EFECE6',
    outsoleColor: '#2E2622',
    laceColor: '#D9C3AE',
    silhouette: 'trail',
    materialFinish: 'suede',
    description:
      'Plush water-repellent suede layered over ripstop mesh with deep-lug traction pods tuned for city pavement and weekend trails alike.',
  },
  {
    id: 'kd-shoe-sage-knit',
    name: 'Verdant Knit Pro',
    tagline: 'Featherweight weave with spring return',
    price: 12400,
    sizes: [38, 39, 40, 41, 42, 43, 44],
    modelUrl: '',
    image: '/src/assets/images/shoe_verdant_knit_cutout.webp',
    color: '#3D7A68',
    accentColor: '#58C4A3',
    secondaryColor: '#E8EEEA',
    soleColor: '#F6F8F7',
    outsoleColor: '#203630',
    laceColor: '#E6ECE9',
    silhouette: 'knit',
    materialFinish: 'knit',
    description:
      'Sock-fit engineered weave hugs the foot with minimal seams, mounted over a sculpted energy-return midsole with heel air chamber.',
  },
];
