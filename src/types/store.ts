import type { TypographySettings } from '../utils/typography';

export type { TypographyRoleKey, TypographyRoleSetting, TypographySettings } from '../utils/typography';

export type CurrencyCode = 'PKR' | 'USD';
export type LangCode = 'en' | 'ur';

export interface ProductImage {
  id: number;
  product_id: number;
  url: string;
  alt_text: string;
  position: number;
  variant_id?: number | null;
  focal_x?: number;
  focal_y?: number;
}

export interface ProductOption {
  id: number;
  product_id: number;
  name: string;
  position: number;
  values: string[];
}

export interface ProductVariant {
  id: number;
  product_id: number;
  sku: string;
  barcode?: string | null;
  price: number;
  compare_at_price?: number | null;
  cost?: number | null;
  stock_quantity: number;
  weight: number;
  option1?: string | null;
  option2?: string | null;
  option3?: string | null;
  image_id?: number | null;
  allow_backorder: number;
  track_inventory: number;
}

export interface Product {
  id: number;
  title: string;
  slug: string;
  description: string;
  vendor: string;
  product_type: string;
  tags: string[];
  status: 'draft' | 'active' | 'archived';
  seo_title?: string | null;
  seo_description?: string | null;
  is_featured: number;
  is_new: number;
  sale_ends_at?: string | null;
  fit_note?: string;
  care_instructions?: string;
  image_fit?: 'cover' | 'contain';
  fabric?: string;
  colors?: string[];
  back_image?: string;
  side_image?: string;
  show_in_showcase?: number;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
  images: ProductImage[];
  options: ProductOption[];
  variants: ProductVariant[];
  avg_rating?: number;
  review_count?: number;
  sales_count?: number;
}

export interface HeroButton {
  id: string;
  text: string;
  link: string;
  style?: 'solid' | 'outline';
  syncWithHeading?: boolean;
  bgColor?: string;
  textColor?: string;
  borderColor?: string;
  showArrow?: boolean;
}

export interface HeroSlide {
  id: string;
  visible: boolean;
  heroBannerDesktop: string;
  heroBannerMobile: string;
  fit: 'cover' | 'contain';
  focalX: number;
  focalY: number;
  focalXDesktop?: number;
  focalYDesktop?: number;
  focalXMobile?: number;
  focalYMobile?: number;
  overlayColor: string;
  overlayOpacity: number;
  eyebrow: string;
  heading: string;
  subheading: string;
  buttonText: string;
  buttonLink: string;
  buttons?: HeroButton[];
  secondaryText?: string;
  secondaryLink?: string;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
  textColor: string;
  fontSize: 'sm' | 'md' | 'lg' | 'xl';
}

export interface HeroSliderSettings {
  autoplay: boolean;
  speedMs: number;
  showArrows: boolean;
  showDots: boolean;
  heightDesktopVh: number;
  heightTabletVh: number;
  heightMobileVh: number;
}

export interface AnnouncementConfig {
  enabled: boolean;
  bg_color: string;
  text_color: string;
}

export interface CollectionRule {
  field: 'price' | 'tag' | 'vendor' | 'product_type' | 'is_featured' | 'is_new';
  operator: 'lt' | 'gt' | 'eq' | 'contains';
  value: string | number;
}

export interface Collection {
  id: number;
  title: string;
  slug: string;
  description: string;
  image: string;
  type: 'manual' | 'automatic';
  rules: CollectionRule[];
  seo_title?: string | null;
  seo_description?: string | null;
  sort_order: number;
  product_count?: number;
}

export interface HomepageSection {
  id: number;
  type: 'hero' | 'collections' | 'featured_products' | 'sale_banner' | 'new_arrivals' | 'best_sellers' | 'trust_badges' | 'reviews' | 'social_feed' | 'newsletter';
  title: string;
  subtitle: string;
  content: Record<string, any>;
  position: number;
  is_visible: number;
}

export interface MenuItem {
  id: number;
  menu_id: number;
  parent_id?: number | null;
  label: string;
  url: string;
  position: number;
  is_visible?: number;
  featured_image?: string | null;
  children?: MenuItem[];
}

export interface SiteSettings {
  id: number;
  store_name: string;
  logo_text: string;
  logo_url?: string;
  footer_logo_url?: string;
  footer_logo_text?: string;
  primary_color: string;
  secondary_color: string;
  bg_color: string;
  bg_image?: string;
  announcement_messages: string[];
  announcement_config?: AnnouncementConfig;
  typography?: TypographySettings;
  contact_email: string;
  contact_phone: string;
  whatsapp_number: string;
  address: string;
  social_links: Record<string, string>;
  currency: string;
  tax_percent: number;
  free_shipping_threshold: number;
  low_stock_threshold: number;
  return_days?: number;
  delivery_estimate?: string;
  popup_enabled: number;
  popup_title: string;
  popup_subtitle: string;
  popup_discount_code: string;
  ga4_id: string;
  meta_pixel_id: string;
  payment_methods: {
    cod: boolean;
    jazzcash: boolean;
    easypaisa: boolean;
    bank_transfer: boolean;
    card: boolean;
  };
  gateway_mode?: 'coming_soon' | 'sandbox' | 'live';
  gateway_status?: {
    jazzcashConfigured: boolean;
    easypaisaConfigured: boolean;
    sandboxEnvEnabled: boolean;
    webhookSecretConfigured: boolean;
  };
  bank_details?: {
    bank_name: string;
    account_title: string;
    account_no: string;
    iban?: string;
    easypaisa_title?: string;
    easypaisa_no?: string;
    jazzcash_title?: string;
    jazzcash_no?: string;
    instructions?: string;
  };
}

export interface ShippingZone {
  id: number;
  name: string;
  city: string;
  province: string;
  base_rate: number;
  rate_per_kg: number;
  free_shipping_above: number;
  estimated_days: string;
  is_active: number;
}

export interface SaleHighlight {
  id: number;
  title: string;
  slug: string;
  price: number;
  compare_at_price: number;
  discountPct: number;
}

export interface CartItem {
  product_id: number;
  variant_id: number;
  slug: string;
  title: string;
  variant_title: string;
  sku: string;
  price: number;
  compare_at_price?: number | null;
  quantity: number;
  weight: number;
  image: string;
}

export interface Review {
  id: number;
  product_id: number;
  product_title?: string;
  customer_id?: number | null;
  author_name: string;
  rating: number;
  title: string;
  body: string;
  photos: string[];
  status: 'pending' | 'approved' | 'rejected';
  reply?: string | null;
  verified_purchase: number;
  created_at: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  variant_id: number;
  title: string;
  variant_title: string;
  sku?: string;
  price: number;
  quantity: number;
  image: string;
}

export interface OrderEvent {
  id: number;
  order_id: number;
  status: string;
  note: string;
  created_at: string;
}

export interface Order {
  id: number;
  order_number: string;
  customer_id?: number | null;
  email: string;
  phone: string;
  shipping_address: {
    name: string;
    phone: string;
    address_line: string;
    city: string;
    province: string;
    postal_code?: string;
  };
  billing_address?: Record<string, any> | null;
  subtotal: number;
  discount_total: number;
  shipping_total: number;
  tax_total: number;
  credit_used?: number;
  total: number;
  payment_method: string;
  payment_status: 'pending' | 'awaiting_verification' | 'paid' | 'failed' | 'cod' | 'refunded';
  payment_reference?: string | null;
  payment_proof_url?: string | null;
  payment_proof_signed_url?: string | null;
  payment_deadline?: string | null;
  payment_submitted_at?: string | null;
  payment_verified_at?: string | null;
  payment_rejected_reason?: string | null;
  payment_token?: string | null;
  gateway_transaction_id?: string | null;
  fulfillment_status: 'unfulfilled' | 'packed' | 'shipped' | 'delivered';
  order_status: 'placed' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'returned' | 'cancelled';
  notes?: string | null;
  tracking_number?: string | null;
  courier?: string | null;
  discount_code?: string | null;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
  events?: OrderEvent[];
}

export interface CustomerUser {
  id: number;
  email: string;
  name: string;
  phone: string;
  accepts_marketing: number;
  tags: string[];
  total_spent: number;
  orders_count: number;
  store_credit?: number;
  created_at: string;
}

export interface CustomerAddress {
  id: number;
  customer_id: number;
  name: string;
  phone: string;
  address_line: string;
  city: string;
  province: string;
  postal_code: string;
  is_default: number;
}

export interface ReturnRequest {
  id: number;
  order_id: number;
  order_number: string;
  customer_email: string;
  items: any[];
  reason: string;
  photo?: string | null;
  status: 'requested' | 'approved' | 'rejected' | 'refunded';
  refund_amount: number;
  admin_note?: string | null;
  created_at: string;
}

export interface Discount {
  id: number;
  code: string;
  type: 'percentage' | 'fixed' | 'bogo' | 'free_shipping';
  value: number;
  min_order: number;
  usage_limit?: number | null;
  used_count: number;
  per_customer_limit: number;
  starts_at?: string | null;
  ends_at?: string | null;
  applies_to: 'all' | 'collection' | 'product';
  is_active: number;
}

export interface BlogPost {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  cover_image: string;
  author: string;
  published_at: string;
  seo_title?: string | null;
  seo_description?: string | null;
}

export interface StaticPage {
  id: number;
  title: string;
  slug: string;
  content: string;
  updated_at: string;
}

export interface StaffUser {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'manager' | 'staff';
  permissions: string[];
  is_active: number;
  created_at: string;
}

export interface AdminCategory {
  id: number;
  name: string;
  slug: string;
  sort_order: number;
  is_default: number;
  product_count?: number;
  created_at: string;
}

export interface AdminShowcaseItem {
  id: number;
  key: string;
  product_id?: number | null;
  product_type?: string;
  title: string;
  front_image: string;
  back_image: string;
  side_image?: string;
  price: number;
  sale_price: number | null;
  fabric: string;
  sizes: string[];
  colors?: string[];
  options?: ProductOption[];
  variants?: ProductVariant[];
  description: string;
  is_active: number;
  is_center: number;
  sort_order: number;
}

export interface ShowcaseDress {
  id: string;
  productId?: number | null;
  productType?: string;
  name: string;
  frontImage: string;
  backImage: string;
  sideImage?: string;
  price: number;
  salePrice?: number | null;
  compareAtPrice?: number | null;
  fabric: string;
  sizes: string[];
  colors?: string[];
  options?: ProductOption[];
  variants?: ProductVariant[];
  description: string;
  isDefaultCenter?: boolean;
}

export interface ShowcaseConfig {
  dressEyebrow: string;
  dressHeading: string;
  dressSubtitle: string;
  shoeEyebrow: string;
  shoeHeading: string;
  shoeSubtitle: string;
  rotateEyebrow?: string;
  rotateHeading?: string;
  rotateSubtitle?: string;
  rotateEffectsEnabled?: boolean;
  showDressShowcase?: boolean;
  showShoeShowcase?: boolean;
  showRotateShowcase?: boolean;
}
