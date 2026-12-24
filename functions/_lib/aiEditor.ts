import { GoogleGenAI } from '@google/genai/web';
import { getSigningSecret } from './auth';
import { loadShowcaseConfig, saveShowcaseConfig } from './catalog';
import { HttpError, safeJsonParse, slugify } from './http';
import type { getSupabaseAdmin } from './supabase';
import type { Env, StaffUser } from './types';

type DbClient = ReturnType<typeof getSupabaseAdmin>;

const AI_MODEL = 'gemini-helium';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function readEnv(env: Env, key: keyof Env): string {
  const fromEnv = env?.[key];
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const fromProc = procEnv?.[String(key)];
  if (typeof fromProc === 'string' && fromProc.trim()) return fromProc.trim();
  return '';
}

export function resolveGeminiApiKey(env: Env): string {
  return (
    readEnv(env, 'MY_GEMINI_KEY') ||
    readEnv(env, 'GOOGLE_API_KEY') ||
    readEnv(env, 'GOOGLE_GENAI_API_KEY') ||
    readEnv(env, 'GEMINI_API_KEY')
  );
}

export function isAiConfigured(env: Env): boolean {
  return Boolean(resolveGeminiApiKey(env));
}

function getAiClient(env: Env): GoogleGenAI {
  const apiKey = resolveGeminiApiKey(env);
  if (!apiKey) {
    throw new HttpError(
      'MY_GEMINI_KEY is not set on this server yet. Add MY_GEMINI_KEY in Settings > Secrets (or Cloudflare Worker Variables & Secrets) and redeploy.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSign(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(data));
  return bytesToBase64Url(new Uint8Array(sig));
}

async function signPayload(env: Env, payload: Record<string, unknown>, ttlSeconds: number): Promise<string> {
  const full = { ...payload, _exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const encoded = bytesToBase64Url(textEncoder.encode(JSON.stringify(full)));
  const secret = await getSigningSecret(env);
  const sig = await hmacSign(secret, encoded);
  return `${encoded}.${sig}`;
}

async function verifyPayload<T extends Record<string, any>>(env: Env, token: string): Promise<T | null> {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const secret = await getSigningSecret(env);
    const expected = await hmacSign(secret, encoded);
    if (!timingSafeEqual(textEncoder.encode(sig), textEncoder.encode(expected))) return null;
    const parsed = JSON.parse(textDecoder.decode(base64UrlToBytes(encoded))) as T;
    if (!parsed._exp || Number(parsed._exp) < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function detectLanguage(text: string): 'ur' | 'roman_urdu' | 'en' {
  if (/[\u0600-\u06FF]{2,}/.test(text)) return 'ur';
  const lower = ` ${text.toLowerCase()} `;
  const romanMarkers = [
    ' ka ', ' ki ', ' ke ', ' kar ', ' karo ', ' kardo ', ' do ', ' hai ', ' ha ',
    ' nahi ', ' badal ', ' naam ', ' rang ', ' qeem ', ' qeemat ', ' price ', ' bana ',
    ' dikha ', ' batao ', ' mera ', ' meri ', ' mujhe ', ' ya ', ' yeh ', ' woh ', ' sa ',
  ];
  let hits = 0;
  for (const m of romanMarkers) {
    if (lower.includes(m)) hits += 1;
  }
  return hits >= 1 ? 'roman_urdu' : 'en';
}

function isSensitiveRequest(text: string): boolean {
  const lower = text.toLowerCase();
  return /\b(password|passcode|api[_ -]?key|secret|supabase|service[_ -]?role|iban|bank account|easypaisa|jazzcash|payment gateway|drop table|sql)\b/.test(
    lower
  );
}

function sanitizeHexColor(val: unknown): string | null {
  const s = String(val || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  return null;
}

const ALLOWED_ACTIONS = [
  'update_product',
  'update_collection',
  'create_collection',
  'delete_collection',
  'update_hero',
  'update_announcement',
  'update_theme',
  'update_contact',
  'update_showcase_config',
] as const;

type AllowedAction = (typeof ALLOWED_ACTIONS)[number];

interface AiStructuredDecision {
  mode: 'data' | 'qa' | 'clarify' | 'refusal';
  language: 'en' | 'roman_urdu' | 'ur';
  reply: string;
  redirectToSettings?: boolean;
  action?: AllowedAction;
  targetId?: number | null;
  targetQuery?: string;
  summary?: string;
  changes?: Record<string, unknown>;
}

const DECISION_SCHEMA = {
  type: 'object',
  properties: {
    mode: {
      type: 'string',
      enum: ['data', 'qa', 'clarify', 'refusal'],
      description: 'Use data when proposing a concrete editable store change, clarify if target/value is missing, refusal for unsafe/sensitive edits, qa for questions or greetings.',
    },
    language: {
      type: 'string',
      enum: ['en', 'roman_urdu', 'ur'],
      description: 'Language matching the user message.',
    },
    reply: {
      type: 'string',
      description: 'Friendly, concise response in the same language as the user.',
    },
    redirectToSettings: {
      type: 'boolean',
      description: 'True if the request should be done manually in Admin Settings (passwords, bank details, API keys).',
    },
    action: {
      type: 'string',
      enum: [...ALLOWED_ACTIONS],
      description: 'Only set when mode is data.',
    },
    targetId: {
      type: 'integer',
      description: 'ID of the product or collection from the provided store context when known.',
    },
    targetQuery: {
      type: 'string',
      description: 'Name/slug clue if targetId is omitted.',
    },
    summary: {
      type: 'string',
      description: 'Short plain-language summary of the proposed change.',
    },
    changesJson: {
      type: 'string',
      description: 'Valid JSON object string containing only allowed fields for the chosen action. Use "{}" when mode is not data.',
    },
  },
  required: ['mode', 'language', 'reply'],
};

async function loadStoreContext(env: Env, db: DbClient) {
  const [settingsRes, productsRes, collectionsRes, sectionsRes, showcaseCfg] = await Promise.all([
    db.from('site_settings').select('store_name, logo_text, primary_color, secondary_color, bg_color, contact_email, contact_phone, whatsapp_number, address, currency, delivery_estimate, free_shipping_threshold, return_days, announcement_messages, announcement_config').eq('id', 1).maybeSingle(),
    db.from('products').select('id, title, slug, status, price, sale_price, stock, fabric, product_type').is('deleted_at', null).order('id', { ascending: false }).limit(60),
    db.from('collections').select('id, title, slug, description, type').order('id', { ascending: true }).limit(40),
    db.from('homepage_sections').select('id, type, title, subtitle, content').eq('type', 'hero').limit(1),
    loadShowcaseConfig(env),
  ]);

  const settings = (settingsRes.data || {}) as Record<string, any>;
  const heroRow = Array.isArray(sectionsRes.data) && sectionsRes.data[0] ? sectionsRes.data[0] : null;
  const heroContent = heroRow ? safeJsonParse<Record<string, any>>(heroRow.content, {}) : {};

  return {
    settings: {
      ...settings,
      announcement_messages: safeJsonParse<string[]>(settings.announcement_messages, []),
      announcement_config: safeJsonParse<Record<string, any>>(settings.announcement_config, {}),
    } as Record<string, any>,
    products: Array.isArray(productsRes.data) ? productsRes.data : [],
    collections: Array.isArray(collectionsRes.data) ? collectionsRes.data : [],
    hero: heroRow
      ? {
          id: heroRow.id,
          title: heroRow.title,
          subtitle: heroRow.subtitle,
          content: heroContent,
        }
      : null,
    showcaseConfig: showcaseCfg,
  };
}

function findProduct(products: any[], targetId?: number | null, targetQuery?: string): any | null {
  if (targetId && Number(targetId) > 0) {
    const exact = products.find((p) => Number(p.id) === Number(targetId));
    if (exact) return exact;
  }
  const q = String(targetQuery || '').trim().toLowerCase();
  if (!q) return null;
  return (
    products.find((p) => String(p.slug || '').toLowerCase() === q) ||
    products.find((p) => String(p.title || '').toLowerCase() === q) ||
    products.find((p) => String(p.title || '').toLowerCase().includes(q)) ||
    null
  );
}

function findCollection(collections: any[], targetId?: number | null, targetQuery?: string): any | null {
  if (targetId && Number(targetId) > 0) {
    const exact = collections.find((c) => Number(c.id) === Number(targetId));
    if (exact) return exact;
  }
  const q = String(targetQuery || '').trim().toLowerCase();
  if (!q) return null;
  return (
    collections.find((c) => String(c.slug || '').toLowerCase() === q) ||
    collections.find((c) => String(c.title || '').toLowerCase() === q) ||
    collections.find((c) => String(c.title || '').toLowerCase().includes(q)) ||
    null
  );
}

async function buildVerifiedProposal(
  env: Env,
  db: DbClient,
  staff: StaffUser,
  decision: AiStructuredDecision,
  ctxData: Awaited<ReturnType<typeof loadStoreContext>>
): Promise<{ proposal: Record<string, any> | null; fallbackClarify?: string }> {
  const action = decision.action;
  const rawChanges = decision.changes && typeof decision.changes === 'object' ? decision.changes : {};
  if (!action || !ALLOWED_ACTIONS.includes(action)) {
    return { proposal: null };
  }

  let targetTable = '';
  let targetId: string | number = '';
  let oldValue: Record<string, any> = {};
  let newValue: Record<string, any> = {};
  let isDangerous = false;
  let warning: string | undefined;

  if (action === 'update_product') {
    const prod = findProduct(ctxData.products, decision.targetId, decision.targetQuery);
    if (!prod) {
      return {
        proposal: null,
        fallbackClarify: 'Which product should I update? Please share the exact product name or ID.',
      };
    }
    targetTable = 'products';
    targetId = prod.id;
    const allowed: Record<string, any> = {};
    for (const k of ['title', 'description', 'fabric', 'product_type']) {
      if (rawChanges[k] !== undefined && String(rawChanges[k]).trim() !== '') {
        allowed[k] = String(rawChanges[k]).trim();
      }
    }
    if (rawChanges.status && ['active', 'draft', 'archived'].includes(String(rawChanges.status))) {
      allowed.status = String(rawChanges.status);
    }
    if (rawChanges.price !== undefined && Number.isFinite(Number(rawChanges.price)) && Number(rawChanges.price) > 0) {
      allowed.price = Math.round(Number(rawChanges.price));
    }
    if (rawChanges.sale_price !== undefined) {
      allowed.sale_price =
        rawChanges.sale_price === null || rawChanges.sale_price === '' || Number(rawChanges.sale_price) <= 0
          ? null
          : Math.round(Number(rawChanges.sale_price));
    }
    if (rawChanges.stock !== undefined && Number.isFinite(Number(rawChanges.stock)) && Number(rawChanges.stock) >= 0) {
      allowed.stock = Math.round(Number(rawChanges.stock));
    }
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'What field should I change on that product (for example price, stock, title, or fabric)?' };
    }
    for (const k of Object.keys(allowed)) oldValue[k] = prod[k] ?? null;
    newValue = allowed;
  } else if (action === 'update_collection') {
    const col = findCollection(ctxData.collections, decision.targetId, decision.targetQuery);
    if (!col) {
      return {
        proposal: null,
        fallbackClarify: 'Which collection should I update? Please share the exact collection name.',
      };
    }
    targetTable = 'collections';
    targetId = col.id;
    const allowed: Record<string, any> = {};
    if (rawChanges.title !== undefined && String(rawChanges.title).trim()) allowed.title = String(rawChanges.title).trim();
    if (rawChanges.description !== undefined) allowed.description = String(rawChanges.description).trim();
    if (rawChanges.slug !== undefined && String(rawChanges.slug).trim()) allowed.slug = slugify(String(rawChanges.slug));
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'Please tell me the new title or description for the collection.' };
    }
    for (const k of Object.keys(allowed)) oldValue[k] = col[k] ?? '';
    newValue = allowed;
  } else if (action === 'create_collection') {
    const title = String(rawChanges.title || decision.targetQuery || '').trim();
    if (!title) {
      return { proposal: null, fallbackClarify: 'What should the new collection be named?' };
    }
    targetTable = 'collections';
    targetId = 'new';
    oldValue = {};
    newValue = {
      title,
      slug: slugify(String(rawChanges.slug || title)),
      description: String(rawChanges.description || '').trim(),
      type: rawChanges.type === 'automatic' ? 'automatic' : 'manual',
    };
  } else if (action === 'delete_collection') {
    const col = findCollection(ctxData.collections, decision.targetId, decision.targetQuery);
    if (!col) {
      return { proposal: null, fallbackClarify: 'Which collection would you like to delete?' };
    }
    targetTable = 'collections';
    targetId = col.id;
    oldValue = { id: col.id, title: col.title, slug: col.slug, description: col.description, type: col.type };
    newValue = { deleted: true };
    isDangerous = true;
    warning = 'This will remove the collection. Products inside it stay safe in your catalog.';
  } else if (action === 'update_hero') {
    const hero = ctxData.hero;
    if (!hero) {
      return { proposal: null, fallbackClarify: 'No hero banner section found yet. Please open the Hero tab first.' };
    }
    targetTable = 'homepage_sections';
    targetId = hero.id;
    const allowed: Record<string, any> = {};
    for (const k of ['title', 'subtitle', 'heading', 'subheading', 'buttonText', 'buttonLink', 'badge']) {
      if (rawChanges[k] !== undefined && String(rawChanges[k]).trim() !== '') {
        allowed[k] = String(rawChanges[k]).trim();
      }
    }
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'Please specify the new banner heading, subtitle, or button text.' };
    }
    const slides = Array.isArray(hero.content?.slides) ? hero.content.slides : [];
    const primarySlide = slides[0] || {};
    oldValue = {
      title: hero.title,
      subtitle: hero.subtitle,
      heading: primarySlide.heading || hero.content?.heading || hero.title,
      subheading: primarySlide.subheading || hero.content?.subheading || hero.subtitle,
      buttonText: primarySlide.buttonText || hero.content?.buttonText || '',
      buttonLink: primarySlide.buttonLink || hero.content?.buttonLink || '',
      badge: primarySlide.badge || hero.content?.badge || '',
    };
    newValue = allowed;
  } else if (action === 'update_announcement') {
    targetTable = 'site_settings';
    targetId = 1;
    const allowed: Record<string, any> = {};
    if (Array.isArray(rawChanges.announcement_messages)) {
      allowed.announcement_messages = rawChanges.announcement_messages.map((m) => String(m || '').trim()).filter(Boolean);
    } else if (typeof rawChanges.message === 'string' && rawChanges.message.trim()) {
      allowed.announcement_messages = [rawChanges.message.trim()];
    }
    if (rawChanges.enabled !== undefined) allowed.enabled = Boolean(rawChanges.enabled);
    const bgHex = sanitizeHexColor(rawChanges.bg_color);
    const textHex = sanitizeHexColor(rawChanges.text_color);
    if (bgHex) allowed.bg_color = bgHex;
    if (textHex) allowed.text_color = textHex;
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'Please provide the announcement message or color you want.' };
    }
    oldValue = {
      announcement_messages: ctxData.settings.announcement_messages || [],
      announcement_config: ctxData.settings.announcement_config || {},
    };
    newValue = allowed;
  } else if (action === 'update_theme') {
    targetTable = 'site_settings';
    targetId = 1;
    const allowed: Record<string, any> = {};
    for (const k of ['primary_color', 'secondary_color', 'bg_color']) {
      const hex = sanitizeHexColor(rawChanges[k]);
      if (hex) allowed[k] = hex;
    }
    for (const k of ['store_name', 'logo_text']) {
      if (rawChanges[k] !== undefined && String(rawChanges[k]).trim()) {
        allowed[k] = String(rawChanges[k]).trim();
      }
    }
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'Please specify a valid color (e.g. #1F2937 or blue) or store name.' };
    }
    for (const k of Object.keys(allowed)) oldValue[k] = ctxData.settings[k] ?? '';
    newValue = allowed;
  } else if (action === 'update_contact') {
    targetTable = 'site_settings';
    targetId = 1;
    const allowed: Record<string, any> = {};
    for (const k of ['contact_email', 'contact_phone', 'whatsapp_number', 'address', 'delivery_estimate']) {
      if (rawChanges[k] !== undefined && String(rawChanges[k]).trim() !== '') {
        allowed[k] = String(rawChanges[k]).trim();
      }
    }
    for (const k of ['free_shipping_threshold', 'return_days']) {
      if (rawChanges[k] !== undefined && Number.isFinite(Number(rawChanges[k])) && Number(rawChanges[k]) >= 0) {
        allowed[k] = Math.round(Number(rawChanges[k]));
      }
    }
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'Please provide the contact detail or shipping threshold to update.' };
    }
    for (const k of Object.keys(allowed)) oldValue[k] = ctxData.settings[k] ?? '';
    newValue = allowed;
  } else if (action === 'update_showcase_config') {
    targetTable = 'showcase_config';
    targetId = 'config';
    const allowed: Record<string, any> = {};
    for (const k of ['dressEyebrow', 'dressHeading', 'dressSubtitle', 'shoeEyebrow', 'shoeHeading', 'shoeSubtitle']) {
      if (rawChanges[k] !== undefined && String(rawChanges[k]).trim() !== '') {
        allowed[k] = String(rawChanges[k]).trim();
      }
    }
    if (Object.keys(allowed).length === 0) {
      return { proposal: null, fallbackClarify: 'Please tell me the new heading or subtitle for the showcase.' };
    }
    for (const k of Object.keys(allowed)) oldValue[k] = (ctxData.showcaseConfig as any)[k] ?? '';
    newValue = allowed;
  }

  const summary = String(decision.summary || `${action.replace(/_/g, ' ')}`).trim();
  const tokenPayload = {
    kind: 'ai_proposal',
    staffId: staff.id,
    staffEmail: staff.email,
    action,
    targetTable,
    targetId,
    oldValue,
    newValue,
    summary,
    isDangerous,
  };
  const token = await signPayload(env, tokenPayload, 30 * 60);

  return {
    proposal: {
      mode: 'data',
      action,
      target: { table: targetTable, id: targetId },
      changes: newValue,
      summary,
      old_value: oldValue,
      new_value: newValue,
      is_dangerous: isDangerous,
      warning,
      action_status: 'pending',
      _proposalToken: token,
    },
  };
}

export async function handleAiChat(
  env: Env,
  db: DbClient,
  staff: StaffUser,
  body: { message?: string; recentTurns?: Array<{ role: string; content: string }> }
) {
  const userMessage = String(body.message || '').trim();
  if (!userMessage) throw new HttpError('Please enter a message.', 400);
  if (userMessage.length > 2000) throw new HttpError('Message is too long (max 2000 characters).', 400);

  const detectedLang = detectLanguage(userMessage);

  if (isSensitiveRequest(userMessage)) {
    const reply =
      detectedLang === 'ur'
        ? 'سیکیورٹی کی وجہ سے پاس ورڈ، API keys یا بینک/پیمنٹ سیٹنگز AI سے تبدیل نہیں کی جا سکتیں۔ براہ کرم بائیں طرف سے Settings ٹیب استعمال کریں۔'
        : detectedLang === 'roman_urdu'
          ? 'Security ki wajah se password, API keys, ya bank/payment details AI se change nahi ho saktin. Meharbani karke Admin Settings tab open karein.'
          : 'For safety, passwords, API keys, and bank/payment settings cannot be edited by AI. Please update them in Admin Settings.';
    return {
      ok: true,
      mode: 'refusal' as const,
      language: detectedLang,
      reply,
      redirectTab: 'settings' as const,
      proposedAction: null,
    };
  }

  // Monthly budget check (non-blocking if ai_settings/ai_usage_logs aren't populated yet)
  const monthKey = new Date().toISOString().slice(0, 7);
  try {
    const [settingsRes, logsRes] = await Promise.all([
      db.from('ai_settings').select('monthly_budget_usd').eq('id', 1).maybeSingle(),
      db.from('ai_usage_logs').select('estimated_cost_usd').eq('month_key', monthKey),
    ]);
    const budget = Number(settingsRes.data?.monthly_budget_usd ?? (readEnv(env, 'AI_MONTHLY_BUDGET_USD') || 5.0));
    const spent = Array.isArray(logsRes.data)
      ? logsRes.data.reduce((s, r: any) => s + Number(r.estimated_cost_usd || 0), 0)
      : 0;
    if (budget > 0 && spent >= budget) {
      throw new HttpError(`Monthly AI budget limit ($${budget.toFixed(2)}) reached. Update the budget limit on the right panel to continue.`, 429);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }

  const ai = getAiClient(env);
  const ctxData = await loadStoreContext(env, db);
  const recentTurns = Array.isArray(body.recentTurns)
    ? body.recentTurns
        .slice(-6)
        .map((t) => `${t.role === 'user' ? 'Admin' : 'AI'}: ${String(t.content || '').slice(0, 500)}`)
        .join('\n')
    : '';

  const compactContext = {
    store: {
      store_name: ctxData.settings.store_name,
      logo_text: ctxData.settings.logo_text,
      primary_color: ctxData.settings.primary_color,
      secondary_color: ctxData.settings.secondary_color,
      bg_color: ctxData.settings.bg_color,
      contact_email: ctxData.settings.contact_email,
      contact_phone: ctxData.settings.contact_phone,
      whatsapp_number: ctxData.settings.whatsapp_number,
      address: ctxData.settings.address,
      delivery_estimate: ctxData.settings.delivery_estimate,
      free_shipping_threshold: ctxData.settings.free_shipping_threshold,
      return_days: ctxData.settings.return_days,
      announcement_messages: ctxData.settings.announcement_messages,
      announcement_config: ctxData.settings.announcement_config,
    },
    hero: ctxData.hero
      ? {
          title: ctxData.hero.title,
          subtitle: ctxData.hero.subtitle,
          heading: ctxData.hero.content?.slides?.[0]?.heading || ctxData.hero.content?.heading || '',
          subheading: ctxData.hero.content?.slides?.[0]?.subheading || ctxData.hero.content?.subheading || '',
          buttonText: ctxData.hero.content?.slides?.[0]?.buttonText || ctxData.hero.content?.buttonText || '',
          buttonLink: ctxData.hero.content?.slides?.[0]?.buttonLink || ctxData.hero.content?.buttonLink || '',
        }
      : null,
    showcaseConfig: ctxData.showcaseConfig,
    collections: ctxData.collections.map((c: any) => ({ id: c.id, title: c.title, slug: c.slug, type: c.type })),
    products: ctxData.products.map((p: any) => ({ id: p.id, title: p.title, price: p.price, sale_price: p.sale_price, stock: p.stock, status: p.status, fabric: p.fabric })),
  };

  const systemInstruction = `You are the AI Website Editor assistant for the clothing store "Outfits By KD".
Always reply in the EXACT same language the admin wrote in (Urdu script, Roman Urdu, or English).
Never claim you already applied a change — explain clearly that you have prepared a preview card and the admin should click "Confirm & Apply".
Use ONLY these allowed actions when mode="data":
- update_product: targetId (from products list) + changesJson keys: title, description, fabric, product_type, status ("active"|"draft"|"archived"), price (number), sale_price (number|null), stock (number)
- update_collection: targetId (from collections list) + changesJson keys: title, description, slug
- create_collection: changesJson keys: title, description, slug, type ("manual"|"automatic")
- delete_collection: targetId (from collections list) + changesJson "{}"
- update_hero: changesJson keys: title, subtitle, heading, subheading, buttonText, buttonLink, badge
- update_announcement: changesJson keys: announcement_messages (string[]), message (string), enabled (boolean), bg_color (#hex), text_color (#hex)
- update_theme: changesJson keys: primary_color (#hex), secondary_color (#hex), bg_color (#hex), store_name, logo_text
- update_contact: changesJson keys: contact_email, contact_phone, whatsapp_number, address, delivery_estimate, free_shipping_threshold (number), return_days (number)
- update_showcase_config: changesJson keys: dressEyebrow, dressHeading, dressSubtitle, shoeEyebrow, shoeHeading, shoeSubtitle

If a color name is requested (e.g. blue/neela), pick a tasteful hex color code (e.g. #1D4ED8).
If the admin asks to change passwords, bank details, API keys, or payment gateways, set mode="refusal" and redirectToSettings=true.
If the requested product/collection doesn't match or the new value is missing, set mode="clarify".
For greetings or store questions, answer using the provided store context with mode="qa".
Be concise and friendly.`;

  const prompt = [
    `Live Store Data (JSON):\n${JSON.stringify(compactContext)}`,
    recentTurns ? `Recent Conversation:\n${recentTurns}` : '',
    `Admin Request:\n${userMessage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  let interaction: Awaited<ReturnType<typeof ai.interactions.create>>;
  try {
    interaction = await ai.interactions.create({
      model: AI_MODEL,
      system_instruction: systemInstruction,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: DECISION_SCHEMA,
      },
      store: false,
    });
  } catch (err: any) {
    const status = Number(err?.status || err?.statusCode || 0);
    const rawMsg = String(err?.message || '');
    if (status === 401 || status === 403 || /API_KEY_INVALID|UNAUTHENTICATED|PERMISSION_DENIED/i.test(rawMsg)) {
      throw new HttpError(
        'Gemini API key is invalid or unauthorized on this server. Please check MY_GEMINI_KEY in Settings > Secrets (or Cloudflare Worker Variables & Secrets).',
        401
      );
    }
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMsg)) {
      throw new HttpError(
        'Gemini API quota limit reached. Please wait a moment or check billing/quota for your MY_GEMINI_KEY.',
        429
      );
    }
    if (status === 404 || /NOT_FOUND/i.test(rawMsg)) {
      throw new HttpError(
        `Configured AI model (${AI_MODEL}) was not found for this API key.`,
        404
      );
    }
    throw new HttpError(`AI request failed: ${rawMsg || 'Unable to reach Gemini service.'}`, 502);
  }

  const rawText = String(interaction.output_text || '{}').trim();
  const parsedRaw = safeJsonParse<Record<string, any>>(rawText, {});
  const decision: AiStructuredDecision = {
    mode: ['data', 'qa', 'clarify', 'refusal'].includes(String(parsedRaw.mode))
      ? (String(parsedRaw.mode) as AiStructuredDecision['mode'])
      : 'qa',
    language: ['en', 'roman_urdu', 'ur'].includes(String(parsedRaw.language))
      ? (String(parsedRaw.language) as AiStructuredDecision['language'])
      : detectedLang,
    reply: String(parsedRaw.reply || 'Done! How else can I help with your store?').trim(),
    redirectToSettings: Boolean(parsedRaw.redirectToSettings),
    action: parsedRaw.action && ALLOWED_ACTIONS.includes(parsedRaw.action) ? (parsedRaw.action as AllowedAction) : undefined,
    targetId: parsedRaw.targetId ? Number(parsedRaw.targetId) : null,
    targetQuery: parsedRaw.targetQuery ? String(parsedRaw.targetQuery) : undefined,
    summary: parsedRaw.summary ? String(parsedRaw.summary) : undefined,
    changes: safeJsonParse<Record<string, any>>(parsedRaw.changesJson, {}),
  };

  // Best-effort token usage logging
  try {
    const usageMeta = (interaction as any).usage || {};
    const inTokens = Number(usageMeta.input_tokens || usageMeta.prompt_tokens || Math.ceil(prompt.length / 4));
    const outTokens = Number(usageMeta.output_tokens || usageMeta.completion_tokens || Math.ceil(rawText.length / 4));
    const estCost = Number(((inTokens / 1_000_000) * 0.1 + (outTokens / 1_000_000) * 0.4).toFixed(6));
    await db.from('ai_usage_logs').insert({
      staff_id: staff.id,
      staff_email: staff.email,
      month_key: monthKey,
      model: AI_MODEL,
      input_tokens: inTokens,
      output_tokens: outTokens,
      estimated_cost_usd: estCost,
      endpoint: 'chat',
    });
  } catch {
    // non-fatal
  }

  let proposedAction: Record<string, any> | null = null;
  let finalMode = decision.mode;
  let finalReply = decision.reply;

  if (decision.mode === 'data') {
    const verified = await buildVerifiedProposal(env, db, staff, decision, ctxData);
    if (verified.proposal) {
      proposedAction = verified.proposal;
    } else if (verified.fallbackClarify) {
      finalMode = 'clarify';
      finalReply = verified.fallbackClarify;
    } else {
      finalMode = 'qa';
    }
  }

  return {
    ok: true,
    mode: finalMode,
    language: decision.language,
    reply: finalReply,
    redirectTab: decision.redirectToSettings ? ('settings' as const) : undefined,
    proposedAction,
  };
}

async function applyActionToDb(
  env: Env,
  db: DbClient,
  action: AllowedAction,
  targetId: string | number,
  values: Record<string, any>
): Promise<{ actualTargetId: string | number }> {
  const nowIso = new Date().toISOString();

  if (action === 'update_product') {
    const pid = Number(targetId);
    const patch: Record<string, any> = { updated_at: nowIso, ...values };
    if (values.title !== undefined) patch.name = values.title;
    if (values.product_type !== undefined) patch.category = values.product_type;
    const { error } = await db.from('products').update(patch).eq('id', pid);
    if (error) throw new HttpError(error.message, 500);
    if (values.price !== undefined || values.sale_price !== undefined) {
      const varPatch: Record<string, any> = {};
      if (values.sale_price !== undefined && values.sale_price !== null) {
        varPatch.price = Number(values.sale_price);
        if (values.price !== undefined) varPatch.compare_at_price = Number(values.price);
      } else if (values.price !== undefined) {
        varPatch.price = Number(values.price);
        varPatch.compare_at_price = null;
      }
      if (Object.keys(varPatch).length > 0) {
        await db.from('product_variants').update(varPatch).eq('product_id', pid);
      }
    }
    if (values.stock !== undefined) {
      await db.from('product_variants').update({ stock_quantity: Number(values.stock) }).eq('product_id', pid);
    }
    return { actualTargetId: pid };
  }

  if (action === 'update_collection') {
    const cid = Number(targetId);
    const { error } = await db.from('collections').update({ ...values, updated_at: nowIso }).eq('id', cid);
    if (error) throw new HttpError(error.message, 500);
    return { actualTargetId: cid };
  }

  if (action === 'create_collection') {
    const { data, error } = await db
      .from('collections')
      .insert({
        title: String(values.title || 'New Collection'),
        slug: slugify(String(values.slug || values.title || 'new-collection')),
        description: String(values.description || ''),
        image: '',
        type: values.type === 'automatic' ? 'automatic' : 'manual',
        rules: '[]',
        sort_order: 99,
      })
      .select('id')
      .single();
    if (error) throw new HttpError(error.message, 500);
    return { actualTargetId: data.id };
  }

  if (action === 'delete_collection') {
    const cid = Number(targetId);
    await db.from('collection_products').delete().eq('collection_id', cid);
    const { error } = await db.from('collections').delete().eq('id', cid);
    if (error) throw new HttpError(error.message, 500);
    return { actualTargetId: cid };
  }

  if (action === 'update_hero') {
    const hid = Number(targetId);
    const { data: row, error: fetchErr } = await db.from('homepage_sections').select('*').eq('id', hid).maybeSingle();
    if (fetchErr || !row) throw new HttpError('Hero section not found.', 404);
    const content = safeJsonParse<Record<string, any>>(row.content, {});
    const slides = Array.isArray(content.slides) && content.slides.length > 0 ? [...content.slides] : [{}];
    const s0 = { ...slides[0] };
    for (const k of ['heading', 'subheading', 'buttonText', 'buttonLink', 'badge']) {
      if (values[k] !== undefined) s0[k] = values[k];
    }
    if (values.title !== undefined && values.heading === undefined) s0.heading = values.title;
    if (values.subtitle !== undefined && values.subheading === undefined) s0.subheading = values.subtitle;
    slides[0] = s0;
    const nextContent = { ...content, ...values, slides };
    const { error } = await db
      .from('homepage_sections')
      .update({
        title: values.title ?? values.heading ?? row.title,
        subtitle: values.subtitle ?? values.subheading ?? row.subtitle,
        content: JSON.stringify(nextContent),
        updated_at: nowIso,
      })
      .eq('id', hid);
    if (error) throw new HttpError(error.message, 500);
    return { actualTargetId: hid };
  }

  if (action === 'update_announcement') {
    const { data: row } = await db.from('site_settings').select('announcement_messages, announcement_config').eq('id', 1).maybeSingle();
    const curCfg = safeJsonParse<Record<string, any>>(row?.announcement_config, {
      enabled: true,
      bg_color: '#18181B',
      text_color: '#FAF9F6',
    });
    const nextCfg = values.announcement_config && typeof values.announcement_config === 'object'
      ? values.announcement_config
      : {
          ...curCfg,
          ...(values.enabled !== undefined ? { enabled: Boolean(values.enabled) } : {}),
          ...(values.bg_color ? { bg_color: values.bg_color } : {}),
          ...(values.text_color ? { text_color: values.text_color } : {}),
        };
    const patch: Record<string, any> = {
      announcement_config: JSON.stringify(nextCfg),
      updated_at: nowIso,
    };
    if (Array.isArray(values.announcement_messages)) {
      patch.announcement_messages = JSON.stringify(values.announcement_messages);
    }
    const { error } = await db.from('site_settings').update(patch).eq('id', 1);
    if (error) throw new HttpError(error.message, 500);
    return { actualTargetId: 1 };
  }

  if (action === 'update_theme' || action === 'update_contact') {
    const { error } = await db.from('site_settings').update({ ...values, updated_at: nowIso }).eq('id', 1);
    if (error) throw new HttpError(error.message, 500);
    return { actualTargetId: 1 };
  }

  if (action === 'update_showcase_config') {
    await saveShowcaseConfig(env, values);
    return { actualTargetId: 'config' };
  }

  throw new HttpError('Unsupported AI action.', 400);
}

export async function handleAiConfirm(
  env: Env,
  db: DbClient,
  staff: StaffUser,
  body: { proposalToken?: string; commandText?: string; language?: string; confirmDangerous?: boolean }
) {
  const tokenData = await verifyPayload<any>(env, String(body.proposalToken || ''));
  if (!tokenData || tokenData.kind !== 'ai_proposal') {
    throw new HttpError('Proposal expired or invalid. Please send the command again.', 400);
  }
  if (Number(tokenData.staffId) !== staff.id) {
    throw new HttpError('This proposal belongs to another staff session.', 403);
  }
  if (tokenData.isDangerous && !body.confirmDangerous) {
    throw new HttpError('Please check the confirmation box for destructive actions.', 400);
  }

  const action = tokenData.action as AllowedAction;
  const { actualTargetId } = await applyActionToDb(env, db, action, tokenData.targetId, tokenData.newValue || {});

  let historyId = Date.now();
  try {
    const { data: hRow } = await db
      .from('ai_change_history')
      .insert({
        staff_id: staff.id,
        staff_email: staff.email,
        staff_name: staff.name || staff.email,
        mode: 'data',
        command_text: String(body.commandText || tokenData.summary || action),
        action_name: action,
        target_table: String(tokenData.targetTable || ''),
        target_id: String(actualTargetId),
        action_json: JSON.stringify(tokenData.newValue || {}),
        old_value: JSON.stringify(tokenData.oldValue || {}),
        new_value: JSON.stringify(tokenData.newValue || {}),
        summary: String(tokenData.summary || action),
        status: 'applied',
      })
      .select('id')
      .maybeSingle();
    if (hRow?.id) historyId = Number(hRow.id);
  } catch {
    // non-fatal
  }

  const rollbackToken = await signPayload(
    env,
    {
      kind: 'ai_rollback',
      staffId: staff.id,
      historyId,
      action,
      targetTable: tokenData.targetTable,
      targetId: actualTargetId,
      oldValue: tokenData.oldValue || {},
    },
    60 * 60 * 12
  );

  const lang = body.language === 'ur' || body.language === 'roman_urdu' ? body.language : 'en';
  const confirmText =
    lang === 'ur'
      ? `تبدیلی کامیابی سے لاگو اور محفوظ کر دی گئی ہے: ${tokenData.summary}`
      : lang === 'roman_urdu'
        ? `Change apply aur save ho gayi hai: ${tokenData.summary}`
        : `Applied and saved: ${tokenData.summary}`;

  return {
    ok: true,
    historyId,
    updatedProposal: {
      mode: 'data' as const,
      action,
      target: { table: tokenData.targetTable, id: actualTargetId },
      changes: tokenData.newValue,
      summary: tokenData.summary,
      old_value: tokenData.oldValue,
      new_value: tokenData.newValue,
      is_dangerous: tokenData.isDangerous,
      action_status: 'applied' as const,
      _proposalToken: body.proposalToken,
    },
    historyEntry: {
      id: historyId,
      staff_email: staff.email,
      staff_name: staff.name || staff.email,
      mode: 'data' as const,
      command_text: String(body.commandText || tokenData.summary || action),
      action_name: action,
      target_table: String(tokenData.targetTable || ''),
      target_id: String(actualTargetId),
      summary: String(tokenData.summary || action),
      old_value: JSON.stringify(tokenData.oldValue || {}),
      new_value: JSON.stringify(tokenData.newValue || {}),
      status: 'applied' as const,
      created_at: new Date().toISOString(),
      rollbackToken,
    },
    confirmationMessage: {
      id: `local-ok-${Date.now()}`,
      role: 'assistant' as const,
      language: lang,
      mode: 'data' as const,
      content: confirmText,
      history_id: historyId,
      created_at: new Date().toISOString(),
    },
  };
}

export async function handleAiCancel(
  env: Env,
  staff: StaffUser,
  body: { proposalToken?: string; language?: string }
) {
  const tokenData = await verifyPayload<any>(env, String(body.proposalToken || ''));
  if (!tokenData || tokenData.kind !== 'ai_proposal') {
    throw new HttpError('Proposal expired or invalid.', 400);
  }
  if (Number(tokenData.staffId) !== staff.id) {
    throw new HttpError('This proposal belongs to another staff session.', 403);
  }
  const lang = body.language === 'ur' || body.language === 'roman_urdu' ? body.language : 'en';
  const cancelText =
    lang === 'ur'
      ? 'تبدیلی منسوخ کر دی گئی — آپ کا اسٹور محفوظ ہے۔'
      : lang === 'roman_urdu'
        ? 'Change cancel kar di gayi — store par koi tabdeeli nahi hui.'
        : 'Change cancelled — your store stayed untouched.';

  return {
    ok: true,
    updatedProposal: {
      mode: 'data' as const,
      action: tokenData.action,
      target: { table: tokenData.targetTable, id: tokenData.targetId },
      changes: tokenData.newValue,
      summary: tokenData.summary,
      old_value: tokenData.oldValue,
      new_value: tokenData.newValue,
      is_dangerous: tokenData.isDangerous,
      action_status: 'cancelled' as const,
    },
    cancelMessage: {
      id: `local-cancel-${Date.now()}`,
      role: 'assistant' as const,
      language: lang,
      mode: 'qa' as const,
      content: cancelText,
      created_at: new Date().toISOString(),
    },
  };
}

export async function handleAiRollback(
  env: Env,
  db: DbClient,
  staff: StaffUser,
  body: { rollbackToken?: string; language?: string }
) {
  const tokenData = await verifyPayload<any>(env, String(body.rollbackToken || ''));
  if (!tokenData || tokenData.kind !== 'ai_rollback') {
    throw new HttpError('Rollback token expired or invalid.', 400);
  }
  if (Number(tokenData.staffId) !== staff.id) {
    throw new HttpError('This rollback belongs to another staff session.', 403);
  }

  const action = tokenData.action as AllowedAction;
  const oldVal = (tokenData.oldValue || {}) as Record<string, any>;
  if (action === 'create_collection') {
    await db.from('collection_products').delete().eq('collection_id', Number(tokenData.targetId));
    await db.from('collections').delete().eq('id', Number(tokenData.targetId));
  } else if (action === 'delete_collection') {
    await db.from('collections').insert({
      title: String(oldVal.title || 'Restored Collection'),
      slug: slugify(String(oldVal.slug || oldVal.title || 'restored-collection')),
      description: String(oldVal.description || ''),
      image: '',
      type: oldVal.type === 'automatic' ? 'automatic' : 'manual',
      rules: '[]',
    });
  } else {
    await applyActionToDb(env, db, action, tokenData.targetId, oldVal);
  }

  try {
    await db
      .from('ai_change_history')
      .update({
        status: 'rolled_back',
        rolled_back_at: new Date().toISOString(),
        rolled_back_by: staff.email,
      })
      .eq('id', Number(tokenData.historyId));
  } catch {
    // non-fatal
  }

  const lang = body.language === 'ur' || body.language === 'roman_urdu' ? body.language : 'en';
  const msg =
    lang === 'ur'
      ? 'آخری تبدیلی واپس لے لی گئی ہے اور پرانا ڈیٹا بحال کر دیا گیا ہے۔'
      : lang === 'roman_urdu'
        ? 'Change undo kar di gayi hai aur pehli state wapas aa gayi hai.'
        : 'Change undone and previous state restored.';

  return {
    ok: true,
    historyId: Number(tokenData.historyId),
    summary: msg,
    rollbackMessage: {
      id: `local-rb-${Date.now()}`,
      role: 'assistant' as const,
      language: lang,
      mode: 'qa' as const,
      content: msg,
      created_at: new Date().toISOString(),
    },
  };
}
