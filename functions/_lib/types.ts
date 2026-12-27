export interface Env {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SESSION_SECRET?: string;
  ADMIN_PASSCODE?: string;
  APP_URL?: string;
  GEMINI_API_KEY?: string;
  MY_GEMINI_KEY?: string;
  GOOGLE_API_KEY?: string;
  GOOGLE_GENAI_API_KEY?: string;
  AI_MONTHLY_BUDGET_USD?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
  ASSETS?: {
    fetch: (request: Request | string | URL) => Promise<Response>;
  };
}

export interface StaffUser {
  id: number;
  email: string;
  name: string;
  role: 'owner' | 'manager' | 'staff';
  permissions: string[];
}

export interface CustomerUser {
  id: number;
  email: string;
  name: string;
  phone?: string;
  store_credit?: number;
}

export interface PagesContext<P extends Record<string, string | string[]> = Record<string, string>> {
  request: Request;
  env: Env;
  params: P;
  waitUntil: (promise: Promise<unknown>) => void;
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  data: Record<string, unknown>;
}
