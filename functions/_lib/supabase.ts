import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env } from './types';
import { HttpError } from './http';

export const STORAGE_BUCKET = 'store-media';
export const PROOFS_BUCKET = 'payment-proofs';

function readEnv(env: Env, key: keyof Env): string {
  const fromEnv = env?.[key];
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const fromProc = procEnv?.[String(key)];
  if (typeof fromProc === 'string' && fromProc.trim()) return fromProc.trim();
  return '';
}

export function resolveSupabaseUrl(env: Env): string {
  return readEnv(env, 'SUPABASE_URL') || readEnv(env, 'VITE_SUPABASE_URL');
}

export function resolveSupabaseAnonKey(env: Env): string {
  return readEnv(env, 'SUPABASE_ANON_KEY') || readEnv(env, 'VITE_SUPABASE_ANON_KEY');
}

export function resolveSupabaseServiceRoleKey(env: Env): string {
  return (
    readEnv(env, 'SUPABASE_SERVICE_ROLE_KEY') ||
    readEnv(env, 'SUPABASE_SECRET_KEY') ||
    readEnv(env, 'SUPABASE_SERVICE_KEY')
  );
}

export function isSupabaseConfigured(env: Env): boolean {
  return Boolean(resolveSupabaseUrl(env) && resolveSupabaseServiceRoleKey(env));
}

export function getSupabaseAdmin(env: Env): SupabaseClient {
  const url = resolveSupabaseUrl(env);
  const key = resolveSupabaseServiceRoleKey(env);
  if (!url || !key) {
    throw new HttpError(
      'Database connection is not configured yet. Add your server credentials in environment secrets.',
      503
    );
  }
  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function getSupabaseAuthClient(env: Env): SupabaseClient {
  const url = resolveSupabaseUrl(env);
  const key = resolveSupabaseAnonKey(env) || resolveSupabaseServiceRoleKey(env);
  if (!url || !key) {
    throw new HttpError('Supabase auth credentials missing.', 503);
  }
  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function must<T>(
  promiseLike: PromiseLike<{ data: T | null; error: { message: string } | null }>
): Promise<T> {
  const { data, error } = await promiseLike;
  if (error) throw new HttpError(error.message, 500);
  return (data ?? ([] as unknown as T)) as T;
}

export async function mustMaybe<T>(
  promiseLike: PromiseLike<{ data: T | null; error: { message: string } | null }>
): Promise<T | null> {
  const { data, error } = await promiseLike;
  if (error) throw new HttpError(error.message, 500);
  return data;
}

export async function mustExec(
  promiseLike: PromiseLike<{ error: { message: string } | null }>
): Promise<void> {
  const { error } = await promiseLike;
  if (error) throw new HttpError(error.message, 500);
}

export function getPublicStorageUrl(env: Env, objectPath: string, bucket = STORAGE_BUCKET): string {
  const clean = objectPath.replace(/^\/+/, '');
  const { data } = getSupabaseAdmin(env).storage.from(bucket).getPublicUrl(clean);
  return data.publicUrl;
}

export async function uploadBytesToStorage(
  env: Env,
  bucket: string,
  objectPath: string,
  bytes: Uint8Array,
  contentType: string,
  upsert = true
): Promise<string> {
  const cleanPath = objectPath.replace(/^\/+/, '');
  const client = getSupabaseAdmin(env);
  const { error } = await client.storage.from(bucket).upload(cleanPath, bytes, {
    contentType,
    upsert,
    cacheControl: cleanPath.startsWith('hero/') ? '3600' : '31536000',
  });
  if (error) {
    throw new HttpError(`Storage upload failed (${bucket}/${cleanPath}): ${error.message}`, 500);
  }
  if (bucket === STORAGE_BUCKET) {
    return `${getPublicStorageUrl(env, cleanPath, bucket)}?v=${Date.now()}`;
  }
  return cleanPath;
}

export function extractStorageObjectPath(urlOrPath: string, bucket = STORAGE_BUCKET): string | null {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return null;
  const clean = raw.split('?')[0];
  const publicMarker = `/storage/v1/object/public/${bucket}/`;
  const idxPublic = clean.indexOf(publicMarker);
  if (idxPublic !== -1) {
    return decodeURIComponent(clean.slice(idxPublic + publicMarker.length));
  }
  const signedMarker = `/storage/v1/object/sign/${bucket}/`;
  const idxSign = clean.indexOf(signedMarker);
  if (idxSign !== -1) {
    return decodeURIComponent(clean.slice(idxSign + signedMarker.length));
  }
  if (!clean.startsWith('http') && !clean.startsWith('/') && !clean.startsWith('svg:')) {
    return clean;
  }
  return null;
}

export async function deleteStorageObject(env: Env, urlOrPath: string, bucket = STORAGE_BUCKET): Promise<void> {
  const objectPath = extractStorageObjectPath(urlOrPath, bucket);
  if (!objectPath) return;
  try {
    await getSupabaseAdmin(env).storage.from(bucket).remove([objectPath]);
  } catch {
    // Non-fatal cleanup
  }
}
