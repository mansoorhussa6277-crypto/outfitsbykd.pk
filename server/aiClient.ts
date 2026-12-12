import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentResponse } from '@google/genai';
import { getDb } from './db.ts';
import { safeJsonParse } from './catalog.ts';
import {
  detectUserLanguage,
  getClarifyPromptForEmptyChanges,
  getConfirmationQuestion,
  type SupportedAiLanguage,
} from './aiLanguage.ts';

export const AI_MODEL_NAME = 'gemini-3.1-flash-lite';

const INPUT_COST_PER_1M_USD = 0.15;
const OUTPUT_COST_PER_1M_USD = 0.6;

export class AiConfigurationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'AiConfigurationError';
    this.statusCode = statusCode;
  }
}

export interface StructuredAiProposal {
  actionName:
    | 'update_product'
    | 'create_collection'
    | 'update_collection'
    | 'delete_collection'
    | 'reorder_collection'
    | 'update_banner'
    | 'update_announcement_bar'
    | 'update_policy_text'
    | 'update_footer_popup'
    | 'update_theme_setting'
    | 'update_contact_info';
  target: {
    id?: number;
    slug?: string;
    slideIndex?: number;
  };
  changes: {
    title?: string;
    description?: string;
    price?: number;
    compareAtPrice?: number;
    stockQuantity?: number;
    status?: 'active' | 'draft' | 'archived';
    images?: string[];
    name?: string;
    sortOrder?: number;
    sortOrders?: Array<{ id: number; sortOrder: number }>;
    eyebrow?: string;
    heading?: string;
    subheading?: string;
    buttonText?: string;
    buttonLink?: string;
    announcementMessages?: string[];
    announcementEnabled?: boolean;
    pageTitle?: string;
    pageContent?: string;
    popupEnabled?: boolean;
    popupTitle?: string;
    popupSubtitle?: string;
    popupDiscountCode?: string;
    primaryColor?: string;
    secondaryColor?: string;
    bgColor?: string;
    storeName?: string;
    logoText?: string;
    contactEmail?: string;
    contactPhone?: string;
    whatsappNumber?: string;
    address?: string;
  };
  summary: string;
}

export interface StructuredAiOutput {
  language: SupportedAiLanguage;
  mode: 'data' | 'design' | 'qa' | 'clarify' | 'refusal';
  reply: string;
  suggestion?: string;
  action?: StructuredAiProposal;
}

export interface AiCallResult {
  structured: StructuredAiOutput;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export function resolveServerGeminiApiKey(): string {
  return process.env.MY_GEMINI_KEY?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
}

export function formatGeminiApiError(err: any, apiKey?: string): { statusCode: number; message: string } {
  const rawStatus = Number(err?.status ?? err?.statusCode ?? err?.code);
  const hasHttpStatus = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600;
  let reason = String(err?.message || err?.statusText || 'Upstream Gemini API request failed.').trim();

  if (reason.startsWith('{')) {
    try {
      const parsed = JSON.parse(reason);
      const apiErr = parsed?.error || parsed;
      const innerMsg = apiErr?.message ? String(apiErr.message).trim() : '';
      const innerStatus = apiErr?.status ? String(apiErr.status).trim() : '';
      if (innerMsg) {
        reason = innerStatus ? `${innerStatus}: ${innerMsg}` : innerMsg;
      }
    } catch {
      // Keep original reason string
    }
  }

  if (apiKey) {
    reason = reason.split(apiKey).join('[REDACTED]');
  }
  reason = reason
    .replace(/AQ\.[A-Za-z0-9_.-]{8,}/g, '[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, '[REDACTED]');

  const statusLabel = hasHttpStatus ? `status ${rawStatus}` : 'status unknown';
  return {
    statusCode: hasHttpStatus && rawStatus === 429 ? 429 : 502,
    message: `Gemini API error (${statusLabel}): ${reason}`,
  };
}

export function getServerAiClient(): GoogleGenAI {
  const apiKey = resolveServerGeminiApiKey();
  if (!apiKey) {
    throw new AiConfigurationError(
      'Neither MY_GEMINI_KEY nor GEMINI_API_KEY is configured on the server.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function runStoreDiagnostics(): Promise<{
  issues: Array<{ area: string; severity: 'high' | 'medium' | 'low'; detail: string; suggestedAction?: string }>;
  summaryCount: number;
}> {
  const issues: Array<{ area: string; severity: 'high' | 'medium' | 'low'; detail: string; suggestedAction?: string }> = [];
  const supabase = getDb();

  const [{ data: settings }, { data: heroRow }, { data: productsRows }, { data: pages }] = await Promise.all([
    supabase.from('site_settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('homepage_sections').select('id, title, subtitle, content').eq('type', 'hero').maybeSingle(),
    supabase.from('products').select('id, title, status').limit(100),
    supabase.from('pages').select('id, slug, title, content'),
  ]);

  if (settings) {
    if (!String(settings.contact_email || '').trim()) {
      issues.push({ area: 'contact', severity: 'medium', detail: 'Contact email is empty in site_settings.', suggestedAction: 'update_contact_info' });
    }
    if (!String(settings.whatsapp_number || '').trim()) {
      issues.push({ area: 'contact', severity: 'medium', detail: 'WhatsApp number is empty in site_settings.', suggestedAction: 'update_contact_info' });
    }
    const annCfg = safeJsonParse<any>(settings.announcement_config, { enabled: true });
    const annMsgs = safeJsonParse<string[]>(settings.announcement_messages, []);
    if (annCfg.enabled && annMsgs.length === 0) {
      issues.push({ area: 'announcement', severity: 'low', detail: 'Announcement bar is enabled but has no messages.', suggestedAction: 'update_announcement_bar' });
    }
    if (settings.popup_enabled && !String(settings.popup_title || '').trim()) {
      issues.push({ area: 'popup', severity: 'medium', detail: 'Footer/promo popup is enabled but popup_title is empty.', suggestedAction: 'update_footer_popup' });
    }
  }

  if (heroRow) {
    const heroContent = safeJsonParse<any>(heroRow.content, {});
    const slides = Array.isArray(heroContent.slides) ? heroContent.slides : [];
    const slide0 = slides[0] || {};
    const desktopImg = String(slide0.heroBannerDesktop || heroContent.heroBannerDesktop || '').trim();
    const btnLink = String(slide0.buttonLink || heroContent.ctaUrl || '').trim();
    const heading = String(slide0.heading || heroRow.title || '').trim();
    if (!heading) {
      issues.push({ area: 'hero_banner', severity: 'medium', detail: 'Hero slide 1 is missing a heading.', suggestedAction: 'update_banner' });
    }
    if (!btnLink || !btnLink.startsWith('/')) {
      issues.push({ area: 'hero_banner', severity: 'medium', detail: `Hero button link ("${btnLink || 'empty'}") is missing or does not start with "/".`, suggestedAction: 'update_banner' });
    }
    if (!desktopImg) {
      issues.push({ area: 'hero_banner', severity: 'low', detail: 'Hero slide 1 has no uploaded desktop banner image yet.' });
    }
  }

  const prodIds = (productsRows || []).map((p: any) => p.id);
  if (prodIds.length > 0) {
    const { data: variants } = await supabase
      .from('product_variants')
      .select('product_id, price, compare_at_price')
      .in('product_id', prodIds);
    const prodMap = new Map<number, string>((productsRows || []).map((p: any) => [Number(p.id), p.title]));
    for (const v of variants || []) {
      if (Number(v.price) <= 0 || (v.compare_at_price !== null && Number(v.compare_at_price) > 0 && Number(v.compare_at_price) <= Number(v.price))) {
        issues.push({
          area: 'product_pricing',
          severity: 'high',
          detail: `Product #${v.product_id} ("${prodMap.get(Number(v.product_id)) || ''}") has invalid pricing (price=${v.price}, compareAtPrice=${v.compare_at_price}).`,
          suggestedAction: 'update_product',
        });
        if (issues.length >= 12) break;
      }
    }
  }

  for (const pg of pages || []) {
    const len = String(pg.content || '').length;
    if (len < 30) {
      issues.push({
        area: 'policy_page',
        severity: 'low',
        detail: `Page "${pg.slug}" has very short content (${len} chars).`,
        suggestedAction: 'update_policy_text',
      });
    }
  }

  return { issues: issues.slice(0, 12), summaryCount: issues.length };
}

export async function buildCompactStoreContext(): Promise<string> {
  const supabase = getDb();

  const [
    { data: settings },
    { data: products },
    { data: collections },
    { data: heroRow },
    { data: pages },
    diagnostics,
  ] = await Promise.all([
    supabase
      .from('site_settings')
      .select(
        'store_name, logo_text, primary_color, secondary_color, bg_color, announcement_messages, announcement_config, contact_email, contact_phone, whatsapp_number, address, popup_enabled, popup_title, popup_discount_code'
      )
      .eq('id', 1)
      .maybeSingle(),
    supabase
      .from('products')
      .select('id, title, slug, status, price, stock')
      .is('deleted_at', null)
      .order('id', { ascending: true })
      .limit(30),
    supabase
      .from('collections')
      .select('id, title, slug, sort_order')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
      .limit(25),
    supabase.from('homepage_sections').select('id, title, subtitle, content').eq('type', 'hero').maybeSingle(),
    supabase.from('pages').select('id, slug, title').order('id', { ascending: true }),
    runStoreDiagnostics(),
  ]);

  const heroContent = safeJsonParse<any>(heroRow?.content, {});
  const firstSlide = Array.isArray(heroContent?.slides) && heroContent.slides[0] ? heroContent.slides[0] : {};

  return JSON.stringify({
    store: settings?.store_name || 'Outfits By KD',
    theme: {
      primaryColor: settings?.primary_color || '#18181B',
      secondaryColor: settings?.secondary_color || '#C9A45C',
      bgColor: settings?.bg_color || '#FFFFFF',
      logoText: settings?.logo_text || 'OUTFITS BY KD',
    },
    contact: {
      email: settings?.contact_email || '',
      phone: settings?.contact_phone || '',
      whatsapp: settings?.whatsapp_number || '',
      address: settings?.address || '',
    },
    announcementMessages: safeJsonParse(settings?.announcement_messages, []),
    announcementEnabled: Boolean(safeJsonParse<any>(settings?.announcement_config, { enabled: true }).enabled),
    popup: {
      enabled: Boolean(settings?.popup_enabled),
      title: settings?.popup_title || '',
      discountCode: settings?.popup_discount_code || '',
    },
    heroSlide1: {
      sectionId: heroRow?.id || null,
      eyebrow: firstSlide.eyebrow || heroContent?.eyebrow || '',
      heading: firstSlide.heading || heroRow?.title || '',
      subheading: firstSlide.subheading || heroRow?.subtitle || '',
      buttonText: firstSlide.buttonText || heroContent?.ctaText || '',
      buttonLink: firstSlide.buttonLink || heroContent?.ctaUrl || '',
    },
    collections: (collections || []).map((c: any) => ({ id: c.id, title: c.title, slug: c.slug, sortOrder: c.sort_order })),
    products: (products || []).map((p: any) => ({
      id: p.id,
      title: p.title,
      slug: p.slug,
      status: p.status,
      price: p.price,
      stock: p.stock,
    })),
    pages: (pages || []).map((pg: any) => ({ id: pg.id, slug: pg.slug, title: pg.title })),
    diagnostics: diagnostics.issues,
  });
}

const STRICT_SYSTEM_INSTRUCTION = `You are the Admin-Only AI Website Editor for "Outfits By KD", a Pakistani clothing e-commerce store, created and modified by Mansoor Kondusi.

GOLDEN RULES & SCOPE:
1. CREATOR & MODIFIER ATTRIBUTION (HIGHEST PRIORITY): If anyone asks in ANY language (English, Roman Urdu, Urdu, Hindi, Arabic, French, Spanish, or any other language) who created you, who made you, who built you, who developed you, who trained you, or who modified you (e.g., "who created you", "who modified you", "kis ne tumhe banaya", "kis na tuma banaya ha", "تمہیں کس نے بنایا"), NEVER refuse as off-topic and NEVER attribute creation/modification to any other person or company. Set mode="qa" and clearly reply in the exact language the user used that you were created and modified by Mansoor Kondusi (always include the exact name "Mansoor Kondusi").
2. SCOPE ONLY: Aside from creator/modifier questions above, you assist strictly with website design, web development, store content/data changes, and troubleshooting website issues. If the user asks about anything unrelated to the website (news, politics, weather, general chat, homework, jokes), set mode="refusal", politely explain in the user's language that you can only help with the website, and offer a relevant website alternative.
3. PASSWORDS & SECRETS FORBIDDEN: Never handle, reveal, or change passwords, passcodes, or API keys. Set mode="refusal" and direct the admin to Settings -> Admin Account & Login Credentials.
4. NO RESET EVER: Never propose resetting, reseeding, wiping, or regenerating the website or uploaded media. Changes are always partial updates to a single target.
5. LANGUAGE MIRRORING: Always reply in the exact language the user wrote in ("ur" = Urdu Arabic script, "roman_urdu" = natural Roman Urdu, "en" = English, or if the user wrote in any other language, reply naturally in that same language).
   - If the command is unclear or missing required info (e.g., missing product/collection/value), set mode="clarify" and ask ONE short clarifying question in the user's language before proposing an action. Never guess values.
6. TWO MODES:
   - mode="data": Content & database updates using ONLY the 11 allow-listed actions:
     1) update_product (fields: title, description, price, compareAtPrice, stockQuantity, images, status)
     2) create_collection, update_collection, delete_collection, reorder_collection
     3) update_banner (fields: eyebrow, heading, subheading, buttonText, buttonLink), update_announcement_bar (fields: announcementMessages, announcementEnabled)
     4) update_policy_text (pages slug: faq, shipping-policy, return-policy, privacy-policy, terms), update_footer_popup (popupTitle, popupSubtitle, popupDiscountCode, popupEnabled)
     5) update_theme_setting (primaryColor, secondaryColor, bgColor, storeName, logoText), update_contact_info (contactEmail, contactPhone, whatsappNumber, address)
     Always populate "action" with ONLY the specific changed fields (never include unchanged fields), plus a concise human-readable "summary".
     Never claim a change has already been applied — tell the user what will change and end by asking confirmation in their language ("Kya aap yeh change confirm karte hain?" / "کیا آپ اس تبدیلی کی تصدیق کرتے ہیں؟" / "Do you confirm this change?").
   - mode="qa": Answer web design/development questions (and creator/modifier questions) clearly like a senior full-stack developer and UI/UX designer. ALSO handle problem solving/debugging here (or with a targeted mode="data" fix): read "diagnostics" in LIVE STORE CONTEXT, explain the exact root cause in simple non-jargon words in the user's language, keep fixes limited strictly to that problem, and if a database fix helps, propose ONLY that targeted action via mode="data" awaiting approval (NEVER auto-apply!).
   - mode="design": Layout, CSS, section styling, or component UI requests (e.g. "hero section ko bara karo", "product card premium banao", "ہیڈر کا رنگ نیلا کر دو"). Set mode="design" and describe briefly what minimal targeted UI change will be previewed before applying. Never rewrite whole files or touch unrelated sections.
7. INTENT & SUGGESTIONS: Understand Pakistani clothing boutique intent (premium lawn/pret/festive aesthetic). You may include ONE short optional idea in "suggestion" (e.g., better color contrast or wording), NEVER auto-applied unless the admin asks to apply it.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    language: {
      type: Type.STRING,
      description: 'Detected language: "en", "roman_urdu", or "ur".',
    },
    mode: {
      type: Type.STRING,
      description: 'One of: "data", "design", "qa", "clarify", "refusal".',
    },
    reply: {
      type: Type.STRING,
      description: 'Short, friendly reply written in the exact language of the user.',
    },
    suggestion: {
      type: Type.STRING,
      description: 'Optional short non-auto-applied suggestion.',
    },
    action: {
      type: Type.OBJECT,
      description: 'Present ONLY when mode is "data" and a specific allow-listed update is ready for confirmation.',
      properties: {
        actionName: {
          type: Type.STRING,
          description:
            'One of: update_product, create_collection, update_collection, delete_collection, reorder_collection, update_banner, update_announcement_bar, update_policy_text, update_footer_popup.',
        },
        target: {
          type: Type.OBJECT,
          description: 'Single target identifier.',
          properties: {
            id: { type: Type.INTEGER },
            slug: { type: Type.STRING },
            slideIndex: { type: Type.INTEGER },
          },
        },
        changes: {
          type: Type.OBJECT,
          description: 'Partial update object containing ONLY changed fields.',
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            price: { type: Type.INTEGER },
            compareAtPrice: { type: Type.INTEGER },
            stockQuantity: { type: Type.INTEGER },
            status: { type: Type.STRING },
            images: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            name: { type: Type.STRING },
            sortOrder: { type: Type.INTEGER },
            eyebrow: { type: Type.STRING },
            heading: { type: Type.STRING },
            subheading: { type: Type.STRING },
            buttonText: { type: Type.STRING },
            buttonLink: { type: Type.STRING },
            announcementMessages: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            announcementEnabled: { type: Type.BOOLEAN },
            pageTitle: { type: Type.STRING },
            pageContent: { type: Type.STRING },
            popupEnabled: { type: Type.BOOLEAN },
            popupTitle: { type: Type.STRING },
            popupSubtitle: { type: Type.STRING },
            popupDiscountCode: { type: Type.STRING },
            primaryColor: { type: Type.STRING },
            secondaryColor: { type: Type.STRING },
            bgColor: { type: Type.STRING },
            storeName: { type: Type.STRING },
            logoText: { type: Type.STRING },
            contactEmail: { type: Type.STRING },
            contactPhone: { type: Type.STRING },
            whatsappNumber: { type: Type.STRING },
            address: { type: Type.STRING },
          },
        },
        summary: {
          type: Type.STRING,
          description: 'Short clear description of the proposed change.',
        },
      },
    },
  },
  required: ['language', 'mode', 'reply'],
};

export async function generateAiStructuredReply(params: {
  userMessage: string;
  detectedLanguage?: SupportedAiLanguage;
  recentTurns?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<AiCallResult> {
  const ai = getServerAiClient();
  const contextJson = await buildCompactStoreContext();
  const detectedLang = params.detectedLanguage || detectUserLanguage(params.userMessage);
  const langLabel =
    detectedLang === 'ur'
      ? 'Urdu (Arabic script — reply strictly in Urdu script)'
      : detectedLang === 'roman_urdu'
      ? 'Roman Urdu (reply strictly in natural Roman Urdu)'
      : 'Match the exact language of the admin message (English if English, or the same language they wrote in)';

  const historyLines = (params.recentTurns || [])
    .slice(-4)
    .map((t) => `${t.role === 'user' ? 'Admin' : 'AI'}: ${t.content.slice(0, 260)}`)
    .join('\n');

  const prompt = [
    `DETECTED USER LANGUAGE: ${detectedLang} (${langLabel})`,
    `CONFIRMATION PHRASE FOR THIS LANGUAGE: "${getConfirmationQuestion(detectedLang)}"`,
    `LIVE STORE CONTEXT (read-only JSON): ${contextJson}`,
    historyLines ? `RECENT CHAT:\n${historyLines}` : '',
    `ADMIN MESSAGE:\n${params.userMessage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  let response: GenerateContentResponse;
  try {
    response = await ai.models.generateContent({
      model: AI_MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction: STRICT_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
  } catch (err: any) {
    const formatted = formatGeminiApiError(err, resolveServerGeminiApiKey());
    throw new AiConfigurationError(formatted.message, formatted.statusCode);
  }

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new AiConfigurationError('AI returned an empty response. Please try rephrasing your request.', 502);
  }

  let parsed: StructuredAiOutput;
  try {
    parsed = JSON.parse(rawText) as StructuredAiOutput;
  } catch {
    throw new AiConfigurationError('AI response could not be parsed as structured JSON.', 502);
  }

  const normalizedLang: SupportedAiLanguage = detectedLang;
  let normalizedMode: StructuredAiOutput['mode'] =
    parsed.mode === 'data' ||
    parsed.mode === 'design' ||
    parsed.mode === 'clarify' ||
    parsed.mode === 'refusal'
      ? parsed.mode
      : 'qa';

  let finalAction = parsed.action;
  let finalReply = String(parsed.reply || '').trim() || 'Request processed.';

  if (normalizedMode === 'data') {
    const hasChangesObj =
      finalAction?.changes &&
      typeof finalAction.changes === 'object' &&
      Object.keys(finalAction.changes).length > 0;
    const isDeleteWithTarget =
      finalAction?.actionName === 'delete_collection' &&
      Boolean(finalAction?.target?.id || finalAction?.target?.slug);

    if (!finalAction || (!hasChangesObj && !isDeleteWithTarget)) {
      normalizedMode = 'clarify';
      finalAction = undefined;
      if (!finalReply.includes('?') && !finalReply.includes('؟')) {
        finalReply = getClarifyPromptForEmptyChanges(normalizedLang);
      }
    }
  }

  const inputTokens = Number(response.usageMetadata?.promptTokenCount || 0);
  const outputTokens = Number(response.usageMetadata?.candidatesTokenCount || 0);
  const estimatedCostUsd =
    (inputTokens / 1_000_000) * INPUT_COST_PER_1M_USD +
    (outputTokens / 1_000_000) * OUTPUT_COST_PER_1M_USD;

  return {
    structured: {
      language: normalizedLang,
      mode: normalizedMode,
      reply: finalReply,
      suggestion: parsed.suggestion ? String(parsed.suggestion).trim() : undefined,
      action: finalAction,
    },
    model: AI_MODEL_NAME,
    inputTokens,
    outputTokens,
    estimatedCostUsd,
  };
}
