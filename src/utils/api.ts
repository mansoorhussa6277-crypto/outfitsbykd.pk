let customerMemoryToken: string | null = null;
let adminMemoryToken: string | null = null;

export function setCustomerMemoryToken(token: string | null) {
  customerMemoryToken = token;
}

export function setAdminMemoryToken(token: string | null) {
  adminMemoryToken = token;
}

export function getAdminAuthHeaders(): Record<string, string> {
  return {
    'X-Requested-With': 'XMLHttpRequest',
    ...(adminMemoryToken ? { Authorization: `Bearer ${adminMemoryToken}` } : {}),
  };
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit & { authScope?: 'customer' | 'admin' } = {}
): Promise<T> {
  const { authScope = 'customer', headers, ...rest } = options;
  const token = authScope === 'admin' ? adminMemoryToken : customerMemoryToken;

  const mergedHeaders: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(headers as Record<string, string>),
  };

  const res = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    headers: mergedHeaders,
    ...rest,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const errMsg = typeof data === 'object' && data?.error ? data.error : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  if (url.startsWith('/api/') && !contentType.includes('application/json')) {
    throw new Error('Expected JSON response from API.');
  }
  return data as T;
}
