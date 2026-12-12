import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb, mustMaybe } from './db.ts';
import {
  getSupabaseAdmin,
  getSupabaseAuthClient,
  isSupabaseServerConfigured,
} from './supabase.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  const srk = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (srk && srk.length >= 32) {
    return crypto.createHash('sha256').update(`session_secret:${srk}`).digest('hex');
  }
  return EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export interface TokenPayload {
  sub: number;
  email: string;
  kind: 'customer' | 'staff';
  role?: 'owner' | 'manager' | 'staff';
  exp: number;
}

export function signToken(payload: Omit<TokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 24 * 7): string {
  const full: TokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function signSignedData(payload: unknown): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedData<T = unknown>(token: string): T | null {
  try {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function extractRawBearer(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function extractBearerOrCookie(req: Request, cookieName: string): TokenPayload | null {
  const rawBearer = extractRawBearer(req);
  if (rawBearer) {
    const parsed = verifyToken(rawBearer);
    if (parsed) return parsed;
  }
  const cookieVal = req.cookies?.[cookieName];
  if (typeof cookieVal === 'string' && cookieVal.length > 0) {
    return verifyToken(cookieVal);
  }
  return null;
}

export function setAuthCookie(res: Response, name: string, token: string) {
  res.cookie(name, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 1000 * 60 * 60 * 24 * 7,
    path: '/',
  });
}

export function clearAuthCookie(res: Response, name: string) {
  res.clearCookie(name, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function verifyCsrfIfCookieAuth(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const fullPath = req.originalUrl.split('?')[0];
  if (
    fullPath === '/api/payment/webhook' ||
    fullPath === '/api/gateway/jazzcash/return' ||
    fullPath === '/api/gateway/easypaisa/return'
  ) {
    return next();
  }
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (hasBearer) return next();
  const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (hasCustomHeader) return next();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // fall through
    }
  }
  return res.status(403).json({ error: 'Invalid request origin or missing security header.' });
}

// Simple sliding-window in-memory rate limiter
const rateBuckets = new Map<string, number[]>();

export function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const list = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    list.push(now);
    rateBuckets.set(key, list);
    next();
  };
}

export interface AuthedRequest extends Request {
  customer?: { id: number; email: string; name: string };
  staff?: { id: number; email: string; name: string; role: 'owner' | 'manager' | 'staff'; permissions: string[] };
}

export async function attachCustomer(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    const payload = extractBearerOrCookie(req, 'zayr_customer_session');
    if (payload && payload.kind === 'customer' && isSupabaseServerConfigured()) {
      const row = await mustMaybe<{ id: number; email: string; name: string }>(
        getDb().from('customers').select('id, email, name').eq('id', payload.sub).maybeSingle()
      );
      if (row) req.customer = row;
    }
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireCustomer(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    await new Promise<void>((resolve, reject) => {
      attachCustomer(req, res, (err?: unknown) => {
        if (err) reject(err);
        else resolve();
      });
    });
    if (!req.customer) {
      return res.status(401).json({ error: 'Please sign in to access your customer account.' });
    }
    next();
  } catch (err) {
    next(err);
  }
}

export async function syncStaffToSupabaseAuth(email: string, password: string, name: string): Promise<void> {
  if (!isSupabaseServerConfigured() || !password) return;
  try {
    const admin = getSupabaseAdmin();
    const cleanEmail = email.trim().toLowerCase();
    const { data: listed } = await admin.auth.admin.listUsers({ page: 1, perPage: 500 });
    const existing = listed?.users?.find((u) => (u.email || '').toLowerCase() === cleanEmail);
    if (existing) {
      await admin.auth.admin.updateUserById(existing.id, {
        password,
        email_confirm: true,
        user_metadata: { name, role: 'admin' },
      });
    } else {
      await admin.auth.admin.createUser({
        email: cleanEmail,
        password,
        email_confirm: true,
        user_metadata: { name, role: 'admin' },
      });
    }
  } catch (err) {
    console.warn('[Auth] Non-fatal Supabase Auth sync warning:', err instanceof Error ? err.message : err);
  }
}

export async function signInStaffSupabaseSession(email: string, password: string): Promise<{
  access_token: string;
  refresh_token: string;
} | null> {
  if (!isSupabaseServerConfigured() || !password) return null;
  try {
    const authClient = getSupabaseAuthClient();
    const { data, error } = await authClient.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error || !data.session) return null;
    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    };
  } catch {
    return null;
  }
}

export function requireStaff(roles?: Array<'owner' | 'manager' | 'staff'>) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const payload = extractBearerOrCookie(req, 'zayr_admin_session');

      if (!payload || payload.kind !== 'staff') {
        // Also allow Supabase Auth JWT passed as Bearer header if user exists in active staff_users
        const rawBearer = extractRawBearer(req);
        if (rawBearer && isSupabaseServerConfigured()) {
          const { data: userRes } = await getSupabaseAdmin().auth.getUser(rawBearer);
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
              getDb()
                .from('staff_users')
                .select('id, name, email, role, permissions, is_active')
                .ilike('email', supaEmail)
                .eq('is_active', 1)
                .maybeSingle()
            );
            if (staffRow) {
              if (roles && !roles.includes(staffRow.role)) {
                return res.status(403).json({ error: 'Insufficient role permissions for this action.' });
              }
              req.staff = {
                id: staffRow.id,
                name: staffRow.name,
                email: staffRow.email,
                role: staffRow.role,
                permissions: JSON.parse(staffRow.permissions || '[]'),
              };
              return next();
            }
          }
        }
        return res.status(401).json({ error: 'Admin authentication required.' });
      }

      // Check env passcode virtual owner session
      if (payload.sub === 0 && process.env.ADMIN_PASSCODE) {
        req.staff = {
          id: 0,
          email: payload.email,
          name: 'Store Owner',
          role: 'owner',
          permissions: ['*'],
        };
        return next();
      }

      const staffRow = await mustMaybe<{
        id: number;
        name: string;
        email: string;
        role: 'owner' | 'manager' | 'staff';
        permissions: string;
        is_active: number;
      }>(
        getDb()
          .from('staff_users')
          .select('id, name, email, role, permissions, is_active')
          .eq('id', payload.sub)
          .maybeSingle()
      );

      if (!staffRow || !staffRow.is_active) {
        return res.status(401).json({ error: 'Staff session is invalid or inactive.' });
      }
      if (roles && !roles.includes(staffRow.role)) {
        return res.status(403).json({ error: 'Insufficient role permissions for this action.' });
      }
      req.staff = {
        id: staffRow.id,
        name: staffRow.name,
        email: staffRow.email,
        role: staffRow.role,
        permissions: JSON.parse(staffRow.permissions || '[]'),
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function recordAudit(
  staff: AuthedRequest['staff'] | undefined,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details = ''
) {
  try {
    if (!isSupabaseServerConfigured()) return;
    await getDb()
      .from('audit_logs')
      .insert({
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
