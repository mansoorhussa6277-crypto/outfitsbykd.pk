import crypto from 'crypto';
import { getSigningSecret } from './auth.ts';
import { safeJsonParse } from './catalog.ts';

export interface BankDetails {
  bank_name: string;
  account_title: string;
  account_no: string;
  iban: string;
  instructions: string;
}

export type GatewayMode = 'coming_soon' | 'sandbox' | 'live';

export interface GatewayEnvStatus {
  jazzcashConfigured: boolean;
  easypaisaConfigured: boolean;
  sandboxEnvEnabled: boolean;
  webhookSecretConfigured: boolean;
}

function getPaymentSigningSecret(): string {
  return getSigningSecret();
}

export function sanitizeProofObjectName(filename: string | null | undefined): string | null {
  const raw = String(filename || '').trim().replace(/^\/+/, '');
  const clean = raw.includes('/') ? raw.split('/').pop() || '' : raw;
  if (!clean || !/^[a-zA-Z0-9._-]+$/.test(clean)) return null;
  return clean;
}

export function signProofAccess(filename: string | null | undefined, ttlSeconds = 3600): string | null {
  const clean = sanitizeProofObjectName(filename);
  if (!clean) return null;
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac('sha256', getPaymentSigningSecret())
    .update(`${clean}:${exp}`)
    .digest('hex');
  return `/api/payment-proofs/${encodeURIComponent(clean)}?exp=${exp}&sig=${sig}`;
}

export function verifyProofAccess(filename: string, expParam: string, sigParam: string): boolean {
  const clean = sanitizeProofObjectName(filename);
  if (!clean || clean !== filename) return false;
  const exp = Number(expParam);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = crypto
    .createHmac('sha256', getPaymentSigningSecret())
    .update(`${clean}:${exp}`)
    .digest('hex');
  if (!sigParam || sigParam.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sigParam), Buffer.from(expected));
}

export function resolveBankDetails(rawSettings: any): BankDetails {
  const dbParsed = safeJsonParse<Partial<BankDetails>>(rawSettings?.bank_details, {});
  return {
    bank_name: String(dbParsed.bank_name || process.env.BANK_NAME || '').trim(),
    account_title: String(dbParsed.account_title || process.env.ACCOUNT_TITLE || '').trim(),
    account_no: String(dbParsed.account_no || process.env.ACCOUNT_NO || '').trim(),
    iban: String(dbParsed.iban || process.env.IBAN || '').trim(),
    instructions: String(
      dbParsed.instructions ||
        'Transfer the exact order total using IBFT / Raast, then enter your Transaction ID and upload the receipt screenshot within 24 hours.'
    ).trim(),
  };
}

export function getGatewayEnvStatus(): GatewayEnvStatus {
  const jazzcashConfigured = Boolean(
    process.env.JAZZCASH_MERCHANT_ID?.trim() &&
      process.env.JAZZCASH_PASSWORD?.trim() &&
      process.env.JAZZCASH_INTEGRITY_SALT?.trim()
  );
  const easypaisaConfigured = Boolean(
    process.env.EASYPAISA_STORE_ID?.trim() &&
      process.env.EASYPAISA_HASH_KEY?.trim() &&
      process.env.EASYPAISA_ACCOUNT_NUM?.trim()
  );
  return {
    jazzcashConfigured,
    easypaisaConfigured,
    sandboxEnvEnabled: process.env.PAYMENT_SANDBOX_MODE === 'true',
    webhookSecretConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim()),
  };
}

export function getEffectiveGatewayMode(rawSettings: any): GatewayMode {
  const rawMode = String(rawSettings?.gateway_mode || '').trim();
  if (rawMode === 'sandbox' || rawMode === 'live' || rawMode === 'coming_soon') {
    return rawMode;
  }
  return process.env.PAYMENT_SANDBOX_MODE === 'true' ? 'sandbox' : 'coming_soon';
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = String(a || '').trim().toUpperCase();
  const normB = String(b || '').trim().toUpperCase();
  if (!normA || normA.length !== normB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(normA, 'utf8'), Buffer.from(normB, 'utf8'));
}

// --- JazzCash Hosted Checkout HMAC-SHA256 Signing & Verification ---
export function generateJazzCashHash(params: Record<string, string>, integritySalt: string): string {
  const sortedKeys = Object.keys(params)
    .filter((k) => k.startsWith('pp_') && k !== 'pp_SecureHash' && String(params[k] ?? '').trim() !== '')
    .sort();
  const hashString = `${integritySalt}&${sortedKeys.map((k) => params[k]).join('&')}`;
  return crypto.createHmac('sha256', integritySalt).update(hashString).digest('hex').toUpperCase();
}

export function verifyJazzCashHash(payload: Record<string, unknown>, integritySalt: string): boolean {
  const receivedHash = String(payload?.pp_SecureHash || '');
  if (!receivedHash || !integritySalt) return false;
  const stringParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k.startsWith('pp_') && k !== 'pp_SecureHash' && v !== undefined && v !== null) {
      stringParams[k] = String(v);
    }
  }
  const expected = generateJazzCashHash(stringParams, integritySalt);
  return timingSafeEqualHex(receivedHash, expected);
}

export function getJazzCashSecretForMode(mode: GatewayMode): string {
  const envSalt = process.env.JAZZCASH_INTEGRITY_SALT?.trim();
  if (envSalt) return envSalt;
  if (mode === 'sandbox') {
    return crypto.createHmac('sha256', getPaymentSigningSecret()).update('jazzcash_sandbox_salt').digest('hex');
  }
  return '';
}

export function buildJazzCashCheckoutPayload(args: {
  orderNumber: string;
  amountPkr: number;
  customerEmail: string;
  customerPhone: string;
  baseUrl: string;
  mode: GatewayMode;
  txnRefNo: string;
}) {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) =>
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const exp = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const merchantId = process.env.JAZZCASH_MERCHANT_ID?.trim() || 'SANDBOX_MC';
  const password = process.env.JAZZCASH_PASSWORD?.trim() || 'SANDBOX_PWD';
  const salt = getJazzCashSecretForMode(args.mode);
  const returnUrl = process.env.JAZZCASH_RETURN_URL?.trim() || `${args.baseUrl}/api/gateway/jazzcash/return`;
  const actionUrl =
    process.env.JAZZCASH_API_URL?.trim() ||
    'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform';

  const fields: Record<string, string> = {
    pp_Version: '1.1',
    pp_TxnType: 'MWALLET',
    pp_Language: 'EN',
    pp_MerchantID: merchantId,
    pp_Password: password,
    pp_TxnRefNo: args.txnRefNo,
    pp_Amount: String(Math.round(args.amountPkr * 100)),
    pp_TxnCurrency: 'PKR',
    pp_TxnDateTime: fmt(now),
    pp_BillReference: args.orderNumber.replace(/^#/, ''),
    pp_Description: `Outfits By KD Order ${args.orderNumber}`,
    pp_TxnExpiryDateTime: fmt(exp),
    pp_ReturnURL: returnUrl,
    ppmpf_1: args.customerPhone,
    ppmpf_2: args.customerEmail,
  };
  fields.pp_SecureHash = generateJazzCashHash(fields, salt);

  return { actionUrl, fields };
}

// --- Easypaisa Gateway HMAC-SHA256 Signing & Verification ---
export function generateEasypaisaHash(params: Record<string, string>, hashKey: string): string {
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'merchantHashedReq' && String(params[k] ?? '').trim() !== '')
    .sort();
  const canonical = sortedKeys.map((k) => `${k}=${params[k]}`).join('&');
  return crypto.createHmac('sha256', hashKey).update(canonical).digest('hex').toUpperCase();
}

export function verifyEasypaisaHash(payload: Record<string, unknown>, hashKey: string): boolean {
  const receivedHash = String(payload?.merchantHashedReq || payload?.secureHash || '');
  if (!receivedHash || !hashKey) return false;
  const stringParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k !== 'merchantHashedReq' && k !== 'secureHash' && v !== undefined && v !== null) {
      stringParams[k] = String(v);
    }
  }
  const expected = generateEasypaisaHash(stringParams, hashKey);
  return timingSafeEqualHex(receivedHash, expected);
}

export function getEasypaisaSecretForMode(mode: GatewayMode): string {
  const envKey = process.env.EASYPAISA_HASH_KEY?.trim();
  if (envKey) return envKey;
  if (mode === 'sandbox') {
    return crypto.createHmac('sha256', getPaymentSigningSecret()).update('easypaisa_sandbox_key').digest('hex');
  }
  return '';
}

export function buildEasypaisaCheckoutPayload(args: {
  orderNumber: string;
  amountPkr: number;
  customerEmail: string;
  customerPhone: string;
  baseUrl: string;
  mode: GatewayMode;
  txnRefNo: string;
}) {
  const storeId = process.env.EASYPAISA_STORE_ID?.trim() || 'SANDBOX_STORE';
  const accountNum = process.env.EASYPAISA_ACCOUNT_NUM?.trim() || '000000';
  const hashKey = getEasypaisaSecretForMode(args.mode);
  const returnUrl = process.env.EASYPAISA_RETURN_URL?.trim() || `${args.baseUrl}/api/gateway/easypaisa/return`;
  const actionUrl = process.env.EASYPAISA_API_URL?.trim() || 'https://easypaystg.easypaisa.com.pk/easypay/Index.jsf';

  const fields: Record<string, string> = {
    storeId,
    accountNum,
    amount: Number(args.amountPkr).toFixed(2),
    orderRefNum: args.orderNumber.replace(/^#/, ''),
    transactionId: args.txnRefNo,
    postBackURL: returnUrl,
    autoRedirect: '1',
    paymentMethod: 'MA_PAYMENT_METHOD',
    emailAddr: args.customerEmail,
    mobileNum: args.customerPhone,
  };
  fields.merchantHashedReq = generateEasypaisaHash(fields, hashKey);

  return { actionUrl, fields };
}
