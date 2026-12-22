import type { CustomerUser, Env, StaffUser } from './types';
import { HttpError, parseCookies, safeJsonParse } from './http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe, resolveSupabaseServiceRoleKey } from './supabase';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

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

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const bytes = new Uint8Array(new ArrayBuffer(clean.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function verifySecretEqual(input: string, expected: string): boolean {
  if (!expected) return false;
  return timingSafeEqual(textEncoder.encode(input), textEncoder.encode(expected));
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export async function getSigningSecret(env: Env): Promise<string> {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const envSecret = (env.SESSION_SECRET || procEnv?.SESSION_SECRET || '').trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  const srk = resolveSupabaseServiceRoleKey(env);
  if (srk && srk.length >= 24) {
    return sha256Hex(`session_secret:${srk}`);
  }
  throw new HttpError('Authentication service is not configured yet.', 503);
}

async function hmacSignBase64Url(secret: string, data: string): Promise<string> {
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

export interface TokenPayload {
  sub: number;
  email: string;
  kind: 'customer' | 'staff';
  role?: 'owner' | 'manager' | 'staff';
  exp: number;
}

export async function signToken(
  env: Env,
  payload: Omit<TokenPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 7
): Promise<string> {
  const full: TokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = bytesToBase64Url(textEncoder.encode(JSON.stringify(full)));
  const secret = await getSigningSecret(env);
  const sig = await hmacSignBase64Url(secret, encoded);
  return `${encoded}.${sig}`;
}

export async function verifyToken(env: Env, token: string): Promise<TokenPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const secret = await getSigningSecret(env);
    const expectedSig = await hmacSignBase64Url(secret, encoded);
    if (!timingSafeEqual(textEncoder.encode(sig), textEncoder.encode(expectedSig))) return null;
    const decoded = JSON.parse(textDecoder.decode(base64UrlToBytes(encoded))) as TokenPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100_000, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2:${saltHex}:${bytesToHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (storedHash.startsWith('pbkdf2:')) {
    const [, saltHex, hashHex] = storedHash.split(':');
    if (!saltHex || !hashHex) return false;
    const saltBytes = hexToBytes(saltHex);
    const expected = hexToBytes(hashHex);
    const key = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: 100_000, hash: 'SHA-256' },
      key,
      expected.length * 8
    );
    return timingSafeEqual(new Uint8Array(bits), expected);
  }
  return false;
}

export function extractRawBearer(request: Request): string | null {
  const auth = request.headers.get('authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export async function extractBearerOrCookie(
  request: Request,
  env: Env,
  cookieName: string
): Promise<TokenPayload | null> {
  const bearer = extractRawBearer(request);
  if (bearer) {
    const parsed = await verifyToken(env, bearer);
    if (parsed) return parsed;
  }
  const cookies = parseCookies(request);
  const cookieVal = cookies[cookieName];
  if (cookieVal) {
    return verifyToken(env, cookieVal);
  }
  return null;
}

export async function attachCustomer(request: Request, env: Env): Promise<CustomerUser | null> {
  const payload = await extractBearerOrCookie(request, env, 'zayr_customer_session');
  if (!payload || payload.kind !== 'customer' || !isSupabaseConfigured(env)) return null;
  const row = await mustMaybe<CustomerUser>(
    getSupabaseAdmin(env).from('customers').select('id, email, name, phone, store_credit').eq('id', payload.sub).maybeSingle()
  );
  return row;
}

export async function requireCustomer(request: Request, env: Env): Promise<CustomerUser> {
  const customer = await attachCustomer(request, env);
  if (!customer) throw new HttpError('Please sign in to access your customer account.', 401);
  return customer;
}

export async function requireStaff(
  request: Request,
  env: Env,
  roles?: Array<'owner' | 'manager' | 'staff'>
): Promise<StaffUser> {
  const payload = await extractBearerOrCookie(request, env, 'zayr_admin_session');

  if (!payload || payload.kind !== 'staff') {
    const rawBearer = extractRawBearer(request);
    if (rawBearer && isSupabaseConfigured(env)) {
      const { data: userRes } = await getSupabaseAdmin(env).auth.getUser(rawBearer);
      const supaEmail = userRes?.user?.email?.toLowerCase();
      if (supaEmail) {
        const staffRow = await mustMaybe<{
          id: number;
          name: string;
          email: string;
          role: 'owner' | 'manager' | 'staff';
          permissions: string;
          is_active: number;
        }>(
          getSupabaseAdmin(env)
            .from('staff_users')
            .select('id, name, email, role, permissions, is_active')
            .ilike('email', supaEmail)
            .eq('is_active', 1)
            .maybeSingle()
        );
        if (staffRow) {
          if (roles && !roles.includes(staffRow.role)) {
            throw new HttpError('Insufficient role permissions for this action.', 403);
          }
          return {
            id: staffRow.id,
            name: staffRow.name,
            email: staffRow.email,
            role: staffRow.role,
            permissions: safeJsonParse<string[]>(staffRow.permissions, []),
          };
        }
      }
    }
    throw new HttpError('Admin authentication required.', 401);
  }

  if (payload.sub === 0 && env.ADMIN_PASSCODE) {
    return {
      id: 0,
      email: payload.email,
      name: 'Store Owner',
      role: 'owner',
      permissions: ['*'],
    };
  }

  const staffRow = await mustMaybe<{
    id: number;
    name: string;
    email: string;
    role: 'owner' | 'manager' | 'staff';
    permissions: string;
    is_active: number;
  }>(
    getSupabaseAdmin(env)
      .from('staff_users')
      .select('id, name, email, role, permissions, is_active')
      .eq('id', payload.sub)
      .maybeSingle()
  );

  if (!staffRow || !staffRow.is_active) {
    throw new HttpError('Staff session is invalid or inactive.', 401);
  }
  if (roles && !roles.includes(staffRow.role)) {
    throw new HttpError('Insufficient role permissions for this action.', 403);
  }
  return {
    id: staffRow.id,
    name: staffRow.name,
    email: staffRow.email,
    role: staffRow.role,
    permissions: safeJsonParse<string[]>(staffRow.permissions, []),
  };
}

export async function recordAudit(
  env: Env,
  staff: StaffUser | undefined,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details = ''
): Promise<void> {
  try {
    if (!isSupabaseConfigured(env)) return;
    await getSupabaseAdmin(env).from('audit_logs').insert({
      staff_id: staff?.id ?? null,
      staff_email: staff?.email ?? 'system',
      action,
      entity_type: entityType,
      entity_id: entityId !== null && entityId !== undefined ? String(entityId) : null,
      details,
    });
  } catch {
    // Non-blocking audit log
  }
}
