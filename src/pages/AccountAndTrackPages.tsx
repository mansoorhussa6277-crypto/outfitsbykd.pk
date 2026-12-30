import React, { useEffect, useState } from 'react';
import { CreditCard, MapPin, MessageCircle, RotateCcw, Trash2, Truck, Wallet } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { formatMoney } from '../utils/format';
import { getReturnDays, getReturnPolicyStatement } from '../utils/returnPolicy';
import { canPayOrderNow, getPaymentStatusMeta, saveOrderPaymentToken } from '../utils/paymentHelpers';
import { Accordion, Badge, Button, Input, ProductCard, ProductCardSkeleton, ProductImage, Skeleton, Tabs } from '../components/ui/DesignSystem';
import type { BlogPost, CustomerAddress, Order, Product, ReturnRequest, StaticPage } from '../types/store';

import { supabase, isSupabaseConfigured as isSupaClientConfigured } from '../lib/supabase';

export function AccountPage() {
  const { customer, setCustomer, logoutCustomer, navigate, currency, addToCart, showToast } = useStore();
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'apple' | null>(null);
  const [authError, setAuthError] = useState('');
  const oauthExchangedRef = React.useRef<string>('');

  const [tab, setTab] = useState<'orders' | 'addresses' | 'wishlist' | 'returns' | 'profile'>('orders');
  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [wishlistProducts, setWishlistProducts] = useState<Product[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [walletBalance, setWalletBalance] = useState<number>(customer?.store_credit || 0);

  // New Address Form
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrLine, setAddrLine] = useState('');
  const [addrCity, setAddrCity] = useState('Lahore');
  const [addrProvince, setAddrProvince] = useState('Punjab');
  const [addrPostal, setAddrPostal] = useState('');

  // Profile Edit
  const [profName, setProfName] = useState('');
  const [profPhone, setProfPhone] = useState('');

  const loadDashboard = async () => {
    try {
      const res = await apiFetch<any>('/api/account/dashboard');
      setOrders(res.orders || []);
      setAddresses(res.addresses || []);
      setWishlistProducts(res.wishlistProducts || []);
      setReturns(res.returns || []);
      if (typeof res.store_credit === 'number') setWalletBalance(res.store_credit);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (customer) {
      setProfName(customer.name);
      setProfPhone(customer.phone || '');
      loadDashboard();
    }
  }, [customer]);

  // Complete Google / Apple OAuth redirect if Supabase session is present
  useEffect(() => {
    if (!supabase || customer) return;
    let cancelled = false;
    const exchangeSession = async (session: any) => {
      const accessToken = session?.access_token;
      if (!accessToken || oauthExchangedRef.current === accessToken) return;
      oauthExchangedRef.current = accessToken;
      const rawProvider = String(session?.user?.app_metadata?.provider || 'google').toLowerCase();
      const provider = rawProvider === 'apple' ? 'apple' : 'google';
      setLoading(true);
      setAuthError('');
      try {
        const res = await apiFetch<{ token: string; customer: any; provider?: string }>('/api/auth/oauth', {
          method: 'POST',
          body: JSON.stringify({ access_token: accessToken, provider }),
        });
        if (!cancelled && res?.customer) {
          setCustomer(res.customer, res.token);
          showToast(`Signed in with ${res.provider || (provider === 'apple' ? 'Apple' : 'Google')}`, 'success');
          if (window.location.hash.includes('access_token') || window.location.search.includes('code=')) {
            window.history.replaceState({}, '', '/account');
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          const msg = err?.message || 'Unable to finish social sign-in.';
          setAuthError(msg);
          showToast(msg, 'error');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) exchangeSession(data.session);
    }).catch(() => {});

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) exchangeSession(session);
    });

    return () => {
      cancelled = true;
      sub?.subscription?.unsubscribe();
    };
  }, [customer, setCustomer, showToast]);

  const handleOAuthSignIn = async (provider: 'google' | 'apple') => {
    setAuthError('');
    const label = provider === 'apple' ? 'Apple' : 'Google';
    if (!isSupaClientConfigured || !supabase) {
      const msg = `${label} sign-in requires Supabase Auth to be configured. You can sign in right now with your Email & Password above.`;
      setAuthError(msg);
      showToast(msg, 'error');
      return;
    }
    setOauthBusy(provider);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/account`,
        },
      });
      if (error) {
        throw error;
      }
    } catch (err: any) {
      const msg =
        err?.message ||
        `${label} sign-in is not enabled yet. Enable the ${label} provider in your Supabase Auth settings or sign in with Email & Password.`;
      setAuthError(msg);
      showToast(msg, 'error');
      setOauthBusy(null);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setLoading(true);
    try {
      if (authMode === 'forgot') {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim() }),
        });
        showToast(res.message, 'success');
        setAuthMode('login');
      } else if (authMode === 'signup') {
        const res = await apiFetch<{ token: string; customer: any }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), email: email.trim(), phone: phone.trim(), password }),
        });
        setCustomer(res.customer, res.token);
        showToast('Account created and signed in', 'success');
      } else {
        const res = await apiFetch<{ token: string; customer: any; created?: boolean }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        });
        setCustomer(res.customer, res.token);
        showToast(
          res.created ? 'Account created and signed in successfully' : 'Signed in successfully',
          'success'
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to sign in. Please check your details and try again.';
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/account/addresses', {
        method: 'POST',
        body: JSON.stringify({
          name: addrName,
          phone: addrPhone,
          address_line: addrLine,
          city: addrCity,
          province: addrProvince,
          postal_code: addrPostal,
          is_default: addresses.length === 0,
        }),
      });
      setAddrName('');
      setAddrPhone('');
      setAddrLine('');
      setAddrPostal('');
      showToast('Address saved', 'success');
      loadDashboard();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleReorder = async (order: Order) => {
    if (!order.items?.length) return;
    try {
      const res = await apiFetch<{ products: Product[] }>('/api/collections/all?limit=48');
      const prodMap = new Map((res?.products || []).map((p) => [p.id, p]));
      let added = 0;
      for (const it of order.items) {
        const p = prodMap.get(it.product_id);
        const v = p?.variants.find((vr) => vr.id === it.variant_id) || p?.variants[0];
        if (p && v && v.stock_quantity > 0) {
          await addToCart(p, v, it.quantity, false);
          added++;
        }
      }
      if (added > 0) navigate('/cart');
      else showToast('Items from that order are currently sold out', 'error');
    } catch {
      showToast('Unable to reorder items', 'error');
    }
  };

  if (!customer) {
    return (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-md px-4 store-section">
          <div className="store-card p-7 sm:p-8 space-y-5">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold text-[var(--text)]">
                {authMode === 'login' ? 'Sign In' : authMode === 'signup' ? 'Create Account' : 'Reset Password'}
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                {authMode === 'login'
                  ? 'Sign in with your email and password — new accounts are created automatically and saved permanently.'
                  : authMode === 'signup'
                  ? 'Join Outfits By KD for faster checkout and return tracking.'
                  : 'Enter your email to receive password reset instructions.'}
              </p>
            </div>

            {authError && (
              <div role="alert" className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] px-3.5 py-2.5 text-xs text-[var(--text)]">
                {authError}
              </div>
            )}

            {authMode !== 'forgot' && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading || oauthBusy !== null}
                  onClick={() => handleOAuthSignIn('google')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-4 text-sm font-medium text-[var(--text)] hover:border-[var(--dark)] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <span>{oauthBusy === 'google' ? 'Connecting to Google...' : 'Continue with Google'}</span>
                </button>

                <button
                  type="button"
                  disabled={loading || oauthBusy !== null}
                  onClick={() => handleOAuthSignIn('apple')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-4 text-sm font-medium text-[var(--white)] hover:bg-[#2a2a2a] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current" aria-hidden="true">
                    <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
                  </svg>
                  <span>{oauthBusy === 'apple' ? 'Connecting to Apple...' : 'Continue with Apple'}</span>
                </button>

                <div className="relative py-1">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-[var(--border)]" />
                  </div>
                  <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                    <span className="bg-[var(--white)] px-2.5 text-[var(--text-muted)]">or with email</span>
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleAuth} className="space-y-4">
              {authMode === 'signup' && (
                <>
                  <Input label="Full Name" required value={name} onChange={(e) => setName(e.target.value)} />
                  <Input label="Mobile Number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-1234567" />
                </>
              )}
              <Input
                label="Email Address"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              {authMode !== 'forgot' && (
                <Input
                  label="Password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
              <Button type="submit" className="w-full min-h-[44px]" disabled={loading || oauthBusy !== null}>
                {loading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : authMode === 'signup' ? 'Create Account' : 'Send Reset Link'}
              </Button>
            </form>

            <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-3 border-t border-[var(--border)]">
              {authMode === 'login' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setAuthMode('signup');
                    }}
                    className="hover:text-[var(--text)] underline cursor-pointer"
                  >
                    Create account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setAuthMode('forgot');
                    }}
                    className="hover:text-[var(--text)] underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAuthError('');
                    setAuthMode('login');
                  }}
                  className="hover:text-[var(--text)] underline cursor-pointer"
                >
                  Back to Sign In
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-6">
          <div className="flex items-center gap-3.5">
            <span className="keep-round flex h-12 w-12 shrink-0 items-center justify-center bg-[var(--dark)] text-base font-semibold uppercase text-[var(--white)]">
              {customer.name?.slice(0, 1) || 'K'}
            </span>
            <div>
              <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">Welcome, {customer.name}</h1>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                {customer.email} · {orders.length} order(s)
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-xs">
              <Wallet className="h-3.5 w-3.5 text-[var(--dark)]" />
              <span className="text-[var(--text-muted)]">Store Credit:</span>
              <strong className="font-semibold text-[var(--text)] tabular-nums">{formatMoney(walletBalance, currency)}</strong>
            </div>
            <Button variant="outline" size="sm" onClick={logoutCustomer}>
              Sign Out
            </Button>
          </div>
        </div>

        <Tabs
          tabs={[
            { id: 'orders', label: `Orders (${orders.length})` },
            { id: 'addresses', label: `Addresses (${addresses.length})` },
            { id: 'wishlist', label: `Wishlist (${wishlistProducts.length})` },
            { id: 'returns', label: `Returns (${returns.length})` },
            { id: 'profile', label: 'Profile' },
          ]}
          active={tab}
          onChange={(id) => setTab(id as any)}
        />

        {tab === 'orders' && (
          <div className="space-y-4">
            {orders.length === 0 ? (
              <div className="store-card p-10 text-center space-y-3">
                <p className="text-sm text-[var(--text-muted)]">You have not placed any orders yet.</p>
                <Button onClick={() => navigate('/shop')}>Start Shopping</Button>
              </div>
            ) : (
              orders.map((o) => {
                const payMeta = getPaymentStatusMeta(o.payment_status, o.payment_method);
                const showPayNow = canPayOrderNow(o);
                return (
                  <div key={o.id} className="store-card p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono font-semibold text-sm text-[var(--text)]">{o.order_number}</span>
                        <Badge tone={o.order_status === 'delivered' ? 'success' : o.order_status === 'cancelled' ? 'danger' : 'neutral'}>
                          {o.order_status}
                        </Badge>
                        <Badge tone={payMeta.tone}>{payMeta.label}</Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                        <span>{new Date(o.created_at).toLocaleDateString()}</span>
                        <span className="font-semibold text-[var(--text)] tabular-nums">{formatMoney(o.total, currency)}</span>
                        {showPayNow && (
                          <Button size="sm" onClick={() => navigate(`/payment/${encodeURIComponent(o.order_number)}`)}>
                            <CreditCard className="h-3.5 w-3.5" />
                            <span>Pay Now</span>
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => handleReorder(o)}>
                          Reorder
                        </Button>
                      </div>
                    </div>
                    {o.payment_rejected_reason && o.payment_status === 'failed' && (
                      <p className="rounded-[var(--radius)] text-xs text-[var(--text)] border border-[var(--dark)] bg-[var(--beige)] px-3 py-2">
                        Payment Note: {o.payment_rejected_reason}
                      </p>
                    )}
                    <div className="space-y-2 text-xs">
                      {(o.items || []).map((it) => (
                        <div key={it.id} className="flex justify-between text-[var(--text-muted)]">
                          <span>
                            {it.title} ({it.variant_title}) × {it.quantity}
                          </span>
                          <span className="text-[var(--text)] font-medium tabular-nums">{formatMoney(it.price * it.quantity, currency)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'addresses' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-3">
              {addresses.map((a) => (
                <div key={a.id} className="store-card p-4 flex items-start justify-between">
                  <div className="text-sm space-y-1">
                    <p className="font-semibold text-[var(--text)]">
                      {a.name} {a.is_default ? <Badge tone="success">Default</Badge> : null}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">{a.address_line}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {a.city}, {a.province} {a.postal_code}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">{a.phone}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/account/addresses/${a.id}`, { method: 'DELETE' });
                        showToast('Address removed', 'success');
                        loadDashboard();
                      } catch (err: any) {
                        showToast(err?.message || 'Unable to remove address', 'error');
                      }
                    }}
                    className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddAddress} className="lg:col-span-5 store-card p-6 space-y-3">
              <h3 className="text-lg font-semibold text-[var(--text)]">Add Address</h3>
              <Input label="Recipient Name" required value={addrName} onChange={(e) => setAddrName(e.target.value)} />
              <Input label="Phone" required value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} />
              <Input label="Street Address" required value={addrLine} onChange={(e) => setAddrLine(e.target.value)} />
              <div className="grid grid-cols-2 gap-3">
                <Input label="City" required value={addrCity} onChange={(e) => setAddrCity(e.target.value)} />
                <Input label="Province" required value={addrProvince} onChange={(e) => setAddrProvince(e.target.value)} />
              </div>
              <Input label="Postal Code" value={addrPostal} onChange={(e) => setAddrPostal(e.target.value)} />
              <Button type="submit" className="w-full">
                Save Address
              </Button>
            </form>
          </div>
        )}

        {tab === 'wishlist' && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5">
            {wishlistProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}

        {tab === 'returns' && (
          <div className="space-y-3">
            {returns.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">No return requests submitted.</p>
            ) : (
              returns.map((r) => (
                <div key={r.id} className="store-card p-4 flex justify-between items-center text-sm">
                  <div>
                    <p className="font-semibold font-mono text-[var(--text)]">{r.order_number}</p>
                    <p className="text-xs text-[var(--text-muted)]">{r.reason}</p>
                  </div>
                  <Badge tone={r.status === 'refunded' ? 'success' : r.status === 'rejected' ? 'danger' : 'neutral'}>{r.status}</Badge>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'profile' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiFetch<{ ok: boolean; customer?: any }>('/api/account/profile', {
                  method: 'PUT',
                  body: JSON.stringify({ name: profName, phone: profPhone, accepts_marketing: true }),
                });
                if (res?.customer) {
                  setCustomer(res.customer);
                }
                showToast('Profile updated', 'success');
              } catch (err: any) {
                showToast(err?.message || 'Unable to update profile', 'error');
              }
            }}
            className="max-w-md store-card p-6 space-y-4"
          >
            <Input label="Full Name" required value={profName} onChange={(e) => setProfName(e.target.value)} />
            <Input label="Phone" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} />
            <Button type="submit">Save Profile</Button>
          </form>
        )}
      </div>
    </div>
  );
}

export function TrackOrderPage() {
  const { currency, settings, showToast, navigate } = useStore();
  const returnDays = getReturnDays(settings);
  const [orderNumber, setOrderNumber] = useState('#1001');
  const [contact, setContact] = useState('ayesha.khan@example.pk');
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);

  // Return request form
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('Size exchange needed');
  const [returnPhoto, setReturnPhoto] = useState('');

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ order: Order }>('/api/orders/track', {
        method: 'POST',
        body: JSON.stringify({ order_number: orderNumber, contact }),
      });
      if (res.order?.payment_token) {
        saveOrderPaymentToken(res.order.order_number, res.order.payment_token);
      }
      setOrder(res.order);
    } catch (err: any) {
      setOrder(null);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    try {
      await apiFetch('/api/returns', {
        method: 'POST',
        body: JSON.stringify({
          order_number: order.order_number,
          email: order.email,
          items: order.items || [],
          reason: returnReason,
          photo: returnPhoto,
        }),
      });
      showToast('Return request submitted successfully', 'success');
      setReturnOpen(false);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const stages = ['placed', 'confirmed', 'packed', 'shipped', 'delivered'];
  const currentStageIdx = order ? Math.max(0, stages.indexOf(order.order_status)) : 0;

  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-3xl px-4 store-section space-y-8">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold text-[var(--text)]">Track Order & Request Return</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Enter your Order Number (e.g. #1001) and the email or phone used at checkout.
          </p>
        </div>

        <form onSubmit={handleLookup} className="store-card p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <Input label="Order Number" required value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="#1001" />
          <Input label="Email or Phone" required value={contact} onChange={(e) => setContact(e.target.value)} placeholder="ayesha.khan@example.pk" />
          <Button type="submit" disabled={loading}>
            {loading ? 'Checking...' : 'Track Shipment'}
          </Button>
        </form>

        {order && (
          <div className="store-card p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
              <div>
                <p className="font-mono text-lg font-semibold text-[var(--text)]">Order {order.order_number}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {order.shipping_address?.city}, {order.shipping_address?.province} · Total {formatMoney(order.total, currency)} ·{' '}
                  <span className="uppercase">{order.payment_method}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={getPaymentStatusMeta(order.payment_status, order.payment_method).tone}>
                  {getPaymentStatusMeta(order.payment_status, order.payment_method).label}
                </Badge>
                <Badge tone={order.order_status === 'delivered' ? 'success' : order.order_status === 'cancelled' ? 'danger' : 'neutral'}>
                  {order.order_status.toUpperCase()}
                </Badge>
              </div>
            </div>

            {canPayOrderNow(order) && (
              <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold text-[var(--text)]">
                    {order.payment_status === 'failed' ? 'Payment Failed / Action Required' : 'Payment Pending'}
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {order.payment_rejected_reason || 'Please complete your payment so we can confirm and dispatch your order.'}
                  </p>
                </div>
                <Button size="sm" onClick={() => navigate(`/payment/${encodeURIComponent(order.order_number)}`)}>
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Pay Now</span>
                </Button>
              </div>
            )}

            {/* 5-Stage Progress Bar */}
            <div className="grid grid-cols-5 gap-2 text-center">
              {stages.map((st, idx) => {
                const reached = idx <= currentStageIdx;
                return (
                  <div key={st} className="space-y-1.5">
                    <div className={`h-1.5 rounded-full ${reached ? 'bg-[var(--dark)]' : 'bg-[var(--beige)]'}`} />
                    <span className={`block text-[11px] capitalize ${reached ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-muted)]'}`}>
                      {st}
                    </span>
                  </div>
                );
              })}
            </div>

            {order.courier && (
              <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text)]">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-[var(--dark)]" />
                  <span>
                    Courier: <strong>{order.courier}</strong> · Tracking: <strong className="font-mono">{order.tracking_number}</strong>
                  </span>
                </div>
              </div>
            )}

            {/* Timeline */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Status Timeline</h3>
              <div className="space-y-2.5 border-l-2 border-[var(--border)] pl-4">
                {(order.events || []).map((ev) => (
                  <div key={ev.id} className="text-xs">
                    <p className="font-medium text-[var(--text)] capitalize">{ev.status} — {ev.note}</p>
                    <p className="text-[var(--text-muted)]">{new Date(ev.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Return Request Trigger */}
            <div className="border-t border-[var(--border)] pt-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="block text-xs font-medium text-[var(--text)]">Need a size exchange or return?</span>
                <span className="block text-[11px] text-[var(--text-muted)]">{getReturnPolicyStatement(returnDays)}</span>
              </div>
              <Button size="sm" variant="outline" onClick={() => setReturnOpen(!returnOpen)}>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{returnOpen ? 'Close Return Form' : 'Request Return / Exchange'}</span>
              </Button>
            </div>

            {returnOpen && (
              <form onSubmit={handleReturnSubmit} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 space-y-3">
                <p className="text-xs font-medium text-[var(--text)]">{getReturnPolicyStatement(returnDays)}</p>
                <Input label="Reason for Return" required value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
                <div>
                  <label className="block text-xs font-medium text-[var(--text)] mb-1">Attach Photo (optional)</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const r = new FileReader();
                      r.onload = () => typeof r.result === 'string' && setReturnPhoto(r.result);
                      r.readAsDataURL(f);
                    }}
                    className="text-xs text-[var(--text-muted)]"
                  />
                </div>
                <Button type="submit" size="sm">
                  Submit Return Request
                </Button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function WishlistPage() {
  const { wishlistIds, navigate } = useStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch<{ products: Product[] }>('/api/collections/all?limit=48')
      .then((res) => {
        if (!cancelled) {
          setProducts((res.products || []).filter((p) => wishlistIds.includes(p.id)));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [wishlistIds]);

  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
        <div className="border-b border-[var(--border)] pb-4">
          <h1 className="text-3xl font-semibold text-[var(--text)]">Saved Wishlist ({products.length})</h1>
        </div>
        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5">
            {[1, 2, 3, 4].map((i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <p className="text-sm text-[var(--text-muted)]">Your wishlist is currently empty.</p>
            <Button onClick={() => navigate('/shop')}>Explore Pieces</Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BlogListPage({ slug }: { slug?: string }) {
  const { navigate } = useStore();
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [single, setSingle] = useState<{ post: BlogPost; related: BlogPost[] } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (slug) {
      apiFetch<any>(`/api/blog/${slug}`)
        .then((res) => {
          if (!cancelled) setSingle(res);
        })
        .catch(() => {
          if (!cancelled) setSingle(null);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      apiFetch<{ posts: BlogPost[] }>('/api/blog')
        .then((r) => {
          if (!cancelled) setPosts(r.posts || []);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) {
    return slug ? (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-3xl px-4 store-section space-y-6">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="aspect-[16/9] w-full border border-[var(--border)]" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    ) : (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
          <div className="border-b border-[var(--border)] pb-4 space-y-2">
            <Skeleton className="h-9 w-56" />
            <Skeleton className="h-4 w-80" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {[1, 2].map((i) => (
              <div key={i} className="store-card overflow-hidden">
                <Skeleton className="aspect-[16/9] w-full rounded-none" />
                <div className="p-6 space-y-2">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-6 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (slug && single) {
    return (
      <div className="bg-[var(--white)]">
        <article className="mx-auto max-w-3xl px-4 store-section space-y-8">
          <button type="button" onClick={() => navigate('/blog')} className="text-xs font-medium text-[var(--text)] hover:underline cursor-pointer">
            ← Back to Atelier Journal
          </button>
          <div className="space-y-3">
            <p className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
              {single.post.author} · {new Date(single.post.published_at).toLocaleDateString()}
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold text-[var(--text)]">{single.post.title}</h1>
          </div>
          <div className="aspect-[16/9] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)]">
            <ProductImage src={single.post.cover_image} alt={single.post.title} className="h-full w-full" />
          </div>
          <div className="space-y-4 text-base leading-relaxed text-[var(--text-muted)] whitespace-pre-line">
            {single.post.content}
          </div>
          {single.related.length > 0 && (
            <div className="border-t border-[var(--border)] pt-8 space-y-4">
              <h2 className="text-2xl font-semibold text-[var(--text)]">Related Stories</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {single.related.map((rp) => (
                  <button
                    key={rp.id}
                    type="button"
                    onClick={() => navigate(`/blog/${rp.slug}`)}
                    className="text-left store-card p-4 cursor-pointer"
                  >
                    <p className="font-semibold text-sm text-[var(--text)]">{rp.title}</p>
                    <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">{rp.excerpt}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </article>
      </div>
    );
  }

  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
        <div className="border-b border-[var(--border)] pb-4">
          <h1 className="text-3xl font-semibold text-[var(--text)]">Atelier Journal</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">Essays on textile heritage, craft, and Pakistani tailoring.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {posts.map((post) => (
            <button
              key={post.id}
              type="button"
              onClick={() => navigate(`/blog/${post.slug}`)}
              className="group text-left store-card overflow-hidden cursor-pointer"
            >
              <div className="aspect-[16/9] overflow-hidden bg-[var(--off-white)]">
                <ProductImage src={post.cover_image} alt={post.title} className="h-full w-full group-hover:scale-105 transition-transform duration-300" />
              </div>
              <div className="p-6 space-y-2">
                <p className="text-xs uppercase tracking-wider text-[var(--text-muted)]">{post.author}</p>
                <h2 className="text-xl font-semibold text-[var(--text)]">{post.title}</h2>
                <p className="text-sm text-[var(--text-muted)] line-clamp-2">{post.excerpt}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function StaticContentPage({ slug }: { slug: string }) {
  const { settings, showToast } = useStore();
  const [page, setPage] = useState<StaticPage | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cMsg, setCMsg] = useState('');
  const [lastWaUrl, setLastWaUrl] = useState('');

  useEffect(() => {
    const returnDaysFallback = getReturnDays(settings);
    const FALLBACK_PAGES: Record<string, StaticPage> = {
      'shipping-policy': {
        id: 0,
        title: 'Shipping Policy',
        slug: 'shipping-policy',
        content:
          'We deliver all over Pakistan via trusted nationwide couriers.\n\nOrder Dispatch:\nOrders placed before 2:00 PM PKT (Monday to Saturday) are typically processed and dispatched within 24–48 business hours.\n\nEstimated Delivery Times:\n• Rawalpindi & Islamabad: 1–3 working days\n• Lahore, Karachi, Faisalabad & major cities: 2–4 working days\n• Other cities & remote areas: 3–6 working days\n\nCash on Delivery (COD) & Bank Transfer:\nBoth payment options are supported nationwide. You will receive tracking details once your parcel is handed over to the courier.',
        updated_at: '',
      },
      'return-policy': {
        id: 0,
        title: 'Return & Exchange Policy',
        slug: 'return-policy',
        content: `We stand behind the quality of every piece at Outfits By KD.\n\n${getReturnPolicyStatement(returnDaysFallback)}\n\nEligibility:\n• Items must be unworn, unwashed, and in original condition with all tags and packaging intact.\n• Exchanges for size or store credit are handled quickly via our WhatsApp support team.\n\nHow to Request an Exchange or Return:\nReach out on WhatsApp (${settings?.contact_phone || '+923709317114'}) with your order number and photos of the item. Our team will guide you through the pickup or return steps.`,
        updated_at: '',
      },
      faq: {
        id: 0,
        title: 'Frequently Asked Questions',
        slug: 'faq',
        content:
          'Q: Do you deliver all over Pakistan?\nA: Yes, we ship nationwide to every city and town in Pakistan via reliable courier partners.\n\nQ: How long does delivery take?\nA: Major cities typically receive parcels within 2–4 working days, while remote areas may take 3–6 working days.\n\nQ: Can I track my order?\nA: Yes! Visit the Track Order page and enter your order number to check live fulfillment and payment status.\n\nQ: What is your return and exchange policy?\nA: We offer an easy return and exchange window for unworn items with original tags. Contact our WhatsApp team with your order number for quick assistance.\n\nQ: What payment methods do you accept?\nA: We support Cash on Delivery (COD) and direct bank/wallet transfers across Pakistan.',
        updated_at: '',
      },
      'privacy-policy': {
        id: 0,
        title: 'Privacy Policy',
        slug: 'privacy-policy',
        content:
          'Your privacy matters to Outfits By KD. Information you provide during checkout or account creation (name, phone number, email, and shipping address) is used solely to process orders, provide tracking updates, and assist with customer support. We never sell your personal details to third parties.',
        updated_at: '',
      },
      terms: {
        id: 0,
        title: 'Terms of Service',
        slug: 'terms',
        content:
          'By placing an order with Outfits By KD, you agree to provide accurate delivery and contact information. Prices are displayed in PKR and subject to confirmation upon order placement. Please review our Shipping Policy and Return & Exchange Policy for full details.',
        updated_at: '',
      },
    };

    if (slug === 'contact') {
      setPage({ id: 0, title: 'Contact Outfits By KD', slug: 'contact', content: '', updated_at: '' });
      return;
    }
    setPage(null);
    apiFetch<{ page: StaticPage }>(`/api/pages/${encodeURIComponent(slug)}`)
      .then((res) => setPage(res.page || FALLBACK_PAGES[slug] || null))
      .catch(() => setPage(FALLBACK_PAGES[slug] || { id: 0, title: 'Page Not Found', slug, content: 'This page could not be loaded right now. Please check back shortly or contact our team on WhatsApp.', updated_at: '' }));
  }, [slug, settings]);

  if (slug === 'contact') {
    const handleContactSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const name = cName.trim();
      const phone = cPhone.trim();
      const message = cMsg.trim();
      if (!name || !phone || !message) return;

      const text = `Assalam-o-Alaikum Outfits By KD!\n\nName: ${name}\nPhone: ${phone}\nMessage: ${message}`;
      const waUrl = `https://wa.me/923709317114?text=${encodeURIComponent(text)}`;
      setLastWaUrl(waUrl);

      const link = document.createElement('a');
      link.href = waUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();

      apiFetch('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, phone, message }),
      }).catch(() => {});

      showToast('Opening WhatsApp with your message...', 'success');
      setCName('');
      setCPhone('');
      setCMsg('');
    };

    return (
      <div className="bg-[var(--off-white)] border-b border-[var(--border)]">
        <div className="mx-auto max-w-4xl px-4 store-section space-y-10">
          <div className="space-y-2 border-b border-[var(--border)] pb-4">
            <h1 className="text-3xl font-semibold text-[var(--text)]">Contact Outfits By KD</h1>
            <p className="text-sm text-[var(--text-muted)]">Reach our team directly on WhatsApp for bespoke sizing, order inquiries, delivery all over Pakistan, or wholesale.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
            <form
              onSubmit={handleContactSubmit}
              className="md:col-span-7 store-card p-6 space-y-4"
            >
              <Input label="Name" required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Your full name" />
              <Input label="Phone / WhatsApp" type="tel" required value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="0300-1234567" />
              <div>
                <label className="block text-xs font-medium text-[var(--text)] mb-1.5">Message</label>
                <textarea
                  required
                  rows={4}
                  value={cMsg}
                  onChange={(e) => setCMsg(e.target.value)}
                  placeholder="How can our studio assist you?"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] placeholder:text-[var(--text-muted)] px-3.5 py-2.5 text-sm focus:border-[var(--dark)] focus:outline-none"
                />
              </div>
              <Button type="submit" className="w-full sm:w-auto">
                <MessageCircle className="h-4 w-4" />
                <span>Send via WhatsApp</span>
              </Button>

              {lastWaUrl && (
                <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--text)]">WhatsApp didn&apos;t open automatically?</span>
                  <a
                    href={lastWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--text)] underline"
                  >
                    Open WhatsApp Chat →
                  </a>
                </div>
              )}
            </form>

            <div className="md:col-span-5 space-y-4">
              <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] p-6 space-y-3 text-sm">
                <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                  <MapPin className="h-4 w-4 text-[var(--dark)]" />
                  <span>Rawalpindi Studio</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">{settings?.address}</p>
                <p className="text-xs text-[var(--text-muted)]">Mon – Sat: 11:00 AM – 8:00 PM PKT</p>
                <p className="text-xs text-[var(--text-muted)]">{settings?.contact_phone || '+923709317114'}</p>
                <p className="text-xs text-[var(--text-muted)]">{settings?.contact_email || 'mansoorbalti112@gmail.com'}</p>
                <a
                  href="https://wa.me/923709317114"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text)] hover:underline pt-2"
                >
                  <MessageCircle className="h-4 w-4" />
                  Chat directly on WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!page) {
    return (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-3xl px-4 store-section space-y-6">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-12 w-full" />
          <div className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      </div>
    );
  }

  const returnDays = getReturnDays(settings);
  const showReturnBanner = ['return-policy', 'shipping-policy', 'faq', 'terms'].includes(slug);

  if (slug === 'faq') {
    const blocks = page.content.split('\n\n').filter(Boolean);
    const qa = blocks.map((b) => {
      const lines = b.split('\n');
      return {
        title: lines[0]?.replace(/^Q:\s*/i, '') || 'Question',
        content: <p>{lines.slice(1).join(' ').replace(/^A:\s*/i, '')}</p>,
      };
    });
    return (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-3xl px-4 store-section space-y-8">
          <h1 className="text-3xl font-semibold text-[var(--text)]">{page.title}</h1>
          <Accordion items={qa} />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-3xl px-4 store-section space-y-6">
        <h1 className="text-3xl font-semibold text-[var(--text)] border-b border-[var(--border)] pb-4">{page.title}</h1>
        {showReturnBanner && (
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] px-4 py-3 text-sm font-medium text-[var(--text)]">
            {getReturnPolicyStatement(returnDays)}
          </div>
        )}
        <div className="text-base leading-relaxed text-[var(--text-muted)] whitespace-pre-line">{page.content}</div>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { navigate } = useStore();
  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-xl px-4 store-section text-center space-y-4">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--text-muted)]">404</p>
        <h1 className="text-4xl font-semibold text-[var(--text)]">Page Not Found</h1>
        <p className="text-sm text-[var(--text-muted)]">The route you requested does not exist in our studio catalog.</p>
        <Button onClick={() => navigate('/')}>Return to Storefront</Button>
      </div>
    </div>
  );
}
