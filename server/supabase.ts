import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { NextFunction, Request, Response } from 'express';

export const STORAGE_BUCKET = 'store-media';
export const PROOFS_BUCKET = 'payment-proofs';

export class SupabaseConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'SupabaseConfigError';
    this.statusCode = statusCode;
  }
}

export function resolveSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
}

export function resolveSupabaseAnonKey(): string {
  return (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
}

export function resolveSupabaseServiceRoleKey(): string {
  return (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

export function isSupabaseServerConfigured(): boolean {
  return Boolean(resolveSupabaseUrl() && resolveSupabaseServiceRoleKey());
}

let cachedAdminClient: SupabaseClient | null = null;
let cachedAuthClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdminClient) return cachedAdminClient;
  const url = resolveSupabaseUrl();
  const serviceRoleKey = resolveSupabaseServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw new SupabaseConfigError(
      'Supabase server credentials missing. Set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }
  cachedAdminClient = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return cachedAdminClient;
}

export function getSupabaseAuthClient(): SupabaseClient {
  if (cachedAuthClient) return cachedAuthClient;
  const url = resolveSupabaseUrl();
  const key = resolveSupabaseAnonKey() || resolveSupabaseServiceRoleKey();
  if (!url || !key) {
    throw new SupabaseConfigError(
      'Supabase auth credentials missing. Set SUPABASE_URL and SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.'
    );
  }
  cachedAuthClient = createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return cachedAuthClient;
}

export function asyncHandler<T extends Request = Request>(
  fn: (req: T, res: Response, next: NextFunction) => unknown | Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as T, res, next)).catch(next);
  };
}

export function getPublicStorageUrl(objectPath: string, bucket = STORAGE_BUCKET): string {
  const clean = objectPath.replace(/^\/+/, '');
  const { data } = getSupabaseAdmin().storage.from(bucket).getPublicUrl(clean);
  return data.publicUrl;
}

export async function uploadBufferToStorage(
  bucket: string,
  objectPath: string,
  buffer: Buffer,
  contentType: string,
  upsert = true
): Promise<string> {
  const cleanPath = objectPath.replace(/^\/+/, '');
  const client = getSupabaseAdmin();
  const { error } = await client.storage.from(bucket).upload(cleanPath, buffer, {
    contentType,
    upsert,
    cacheControl: cleanPath.startsWith('hero/') ? '3600' : '31536000',
  });
  if (error) {
    throw new Error(`Supabase Storage upload failed (${bucket}/${cleanPath}): ${error.message}`);
  }
  if (bucket === STORAGE_BUCKET) {
    return `${getPublicStorageUrl(cleanPath, bucket)}?v=${Date.now()}`;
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

export async function deleteStorageObject(urlOrPath: string, bucket = STORAGE_BUCKET): Promise<void> {
  const objectPath = extractStorageObjectPath(urlOrPath, bucket);
  if (!objectPath) return;
  try {
    await getSupabaseAdmin().storage.from(bucket).remove([objectPath]);
  } catch {
    // Non-fatal storage cleanup
  }
}

export async function downloadStorageBuffer(
  bucket: string,
  objectPath: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cleanPath = objectPath.replace(/^\/+/, '');
  const { data, error } = await getSupabaseAdmin().storage.from(bucket).download(cleanPath);
  if (error || !data) return null;
  const arr = await data.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    contentType: data.type || 'application/octet-stream',
  };
}

export async function listStorageFiles(bucket = STORAGE_BUCKET, folder = ''): Promise<string[]> {
  try {
    const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
    const { data, error } = await getSupabaseAdmin().storage.from(bucket).list(cleanFolder, { limit: 1000 });
    if (error || !Array.isArray(data)) return [];
    const results: string[] = [];
    for (const item of data) {
      const fullPath = cleanFolder ? `${cleanFolder}/${item.name}` : item.name;
      if (item.id === null) {
        const nested = await listStorageFiles(bucket, fullPath);
        results.push(...nested);
      } else {
        results.push(fullPath);
      }
    }
    return results;
  } catch {
    return [];
  }
}
