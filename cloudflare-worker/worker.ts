/**
 * MindGPT Cloudflare Worker
 * Handles:
 *  - Existing AI Chat (/api/chat) & Image Generation/Edit (/api/images/generate, /api/images/edit)
 *  - Firebase Authentication JWT Verification (RS256 against Google SecureToken JWKs)
 *  - Razorpay Test Mode One-Time Order Creation, Payment Signature Verification & Official API Re-check
 *  - Razorpay Webhook Verification & Duplicate/Replay Protection
 *  - Supabase REST persistence via SUPABASE_SERVICE_ROLE_KEY (never exposed to browser)
 */

interface WorkerEnv {
  FIREBASE_PROJECT_ID?: string;
  GEMINI_API_KEY?: string;
  POLLINATIONS_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
}

type PaidPlanId = 'starter' | 'pro' | 'elite';

const PLAN_CATALOG: Record<
  PaidPlanId,
  { name: string; regularPricePaise: number; introPricePaise: number; durationDays: number }
> = {
  starter: { name: 'MINDGPT STARTER', regularPricePaise: 4900, introPricePaise: 100, durationDays: 30 },
  pro: { name: 'MINDGPT PRO', regularPricePaise: 19900, introPricePaise: 100, durationDays: 30 },
  elite: { name: 'MINDGPT ELITE', regularPricePaise: 29900, introPricePaise: 100, durationDays: 30 },
};

const TIER_RANK: Record<'free' | PaidPlanId, number> = {
  free: 0,
  starter: 1,
  pro: 2,
  elite: 3,
};

let cachedJwks: { keys: any[]; expiresAt: number } | null = null;

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Razorpay-Signature, X-Razorpay-Event-Id',
  };
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(),
    },
  });
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function fetchFirebaseJwks() {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) throw new Error('Unable to fetch Firebase verification JWKs.');
  const json: any = await resp.json();
  cachedJwks = {
    keys: Array.isArray(json.keys) ? json.keys : [],
    expiresAt: Date.now() + 3600 * 1000,
  };
  return cachedJwks.keys;
}

async function verifyFirebaseBearerToken(request: Request, projectId: string) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new Error('Authentication required. Please sign in with Google.');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid authentication token format.');

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64)));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Authentication project mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing Firebase UID.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication session expired. Please sign in again.');
  }

  const keys = await fetchFirebaseJwks();
  const jwk = keys.find((k: any) => k.kid === header.kid);
  if (!jwk) throw new Error('Firebase signing key not found.');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToBytes(sigB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  );
  if (!valid) throw new Error('Firebase token signature verification failed.');

  return {
    uid: payload.sub as string,
    email: (payload.email as string) || '',
    name: (payload.name as string) || '',
  };
}

async function supabaseRest(env: WorkerEnv, path: string, init: RequestInit = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase server credentials are not configured on Worker.');
  }
  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`;
  const resp = await fetch(url, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers || {}),
    },
  });
  const text = await resp.text();
  const json = text ? JSON.parse(text) : null;
  if (!resp.ok) {
    throw new Error(json?.message || json?.error || `Supabase error (${resp.status})`);
  }
  return json;
}

function getRazorpayAuthHeader(env: WorkerEnv): string {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new Error('Razorpay Test Mode credentials are not configured on Worker.');
  }
  if (!env.RAZORPAY_KEY_ID.startsWith('rzp_test_')) {
    throw new Error('Only Razorpay Test Mode keys (rzp_test_*) are permitted in this phase.');
  }
  return `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`;
}

async function activateSubscriptionInSupabase(
  env: WorkerEnv,
  params: { userId: string; planId: PaidPlanId; orderId: string; paymentId: string; amountPaise: number }
) {
  const existingSubRows = await supabaseRest(
    env,
    `subscriptions?user_id=eq.${encodeURIComponent(params.userId)}&limit=1`
  );
  const existingSub = Array.isArray(existingSubRows) ? existingSubRows[0] : null;
  if (existingSub && existingSub.payment_id === params.paymentId && existingSub.status === 'active') {
    return existingSub;
  }

  const nowIso = new Date().toISOString();
  const durationDays = PLAN_CATALOG[params.planId].durationDays;
  const expiryIso = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

  await supabaseRest(env, `payments?razorpay_order_id=eq.${encodeURIComponent(params.orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      razorpay_payment_id: params.paymentId,
      payment_status: 'verified',
      verified_at: nowIso,
    }),
  });

  const payload = {
    id: existingSub?.id || `sub_${params.userId.slice(0, 12)}`,
    user_id: params.userId,
    plan_id: params.planId,
    status: 'active',
    payment_id: params.paymentId,
    order_id: params.orderId,
    auto_renew: false,
    start_date: nowIso,
    expiry_date: expiryIso,
    updated_at: nowIso,
  };

  const saved = await supabaseRest(env, 'subscriptions?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(payload),
  });
  return Array.isArray(saved) ? saved[0] : payload;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;
    const projectId = env.FIREBASE_PROJECT_ID || 'mindgpt-a091c';

    try {
      // 1. Health & Active Plans
      if (pathname === '/api/health' && request.method === 'GET') {
        return jsonResponse({
          status: 'ok',
          service: 'mindgpt-cloudflare-worker',
          razorpayConfigured: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
          razorpayTestMode: Boolean(env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')),
          supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
        });
      }

      if (pathname === '/api/plans' && request.method === 'GET') {
        const rows = await supabaseRest(env, 'plans?is_active=eq.true&order=regular_price.asc');
        return jsonResponse({ plans: rows });
      }

      // 2. Authenticated User Subscription State
      if (pathname === '/api/subscriptions/me' && request.method === 'GET') {
        const user = await verifyFirebaseBearerToken(request, projectId);
        const [subRows, paymentRows] = await Promise.all([
          supabaseRest(env, `subscriptions?user_id=eq.${encodeURIComponent(user.uid)}&limit=1`),
          supabaseRest(env, `payments?user_id=eq.${encodeURIComponent(user.uid)}&order=created_at.desc&limit=25`),
        ]);
        return jsonResponse({
          subscription: Array.isArray(subRows) ? subRows[0] || null : null,
          payments: Array.isArray(paymentRows) ? paymentRows : [],
        });
      }

      // 3. Create Razorpay Test Mode One-Time Order (server calculates amount & intro offer)
      if (pathname === '/api/payments/create-order' && request.method === 'POST') {
        const user = await verifyFirebaseBearerToken(request, projectId);
        const body: any = await request.json().catch(() => ({}));
        const planId = body?.planId as PaidPlanId;
        if (!planId || !(planId in PLAN_CATALOG)) {
          return jsonResponse({ error: 'Invalid subscription plan requested.' }, 400);
        }

        const [subRows, paidRows] = await Promise.all([
          supabaseRest(env, `subscriptions?user_id=eq.${encodeURIComponent(user.uid)}&limit=1`),
          supabaseRest(
            env,
            `payments?user_id=eq.${encodeURIComponent(user.uid)}&payment_status=in.(verified,captured)&limit=1`
          ),
        ]);

        const currentSub = Array.isArray(subRows) ? subRows[0] : null;
        const isCurrentActive =
          currentSub &&
          currentSub.status === 'active' &&
          new Date(currentSub.expiry_date).getTime() > Date.now();
        const activePlan: 'free' | PaidPlanId = isCurrentActive ? currentSub.plan_id : 'free';
        if (isCurrentActive && TIER_RANK[planId] < TIER_RANK[activePlan]) {
          return jsonResponse({ error: 'Cannot downgrade while a higher tier plan is still active.' }, 400);
        }

        const hasUsedIntro = (Array.isArray(paidRows) && paidRows.length > 0) || Boolean(currentSub);
        const plan = PLAN_CATALOG[planId];
        const useIntro = activePlan === 'free' && !hasUsedIntro;
        const amountPaise = useIntro ? plan.introPricePaise : plan.regularPricePaise;
        const priceType =
          activePlan !== 'free'
            ? TIER_RANK[planId] > TIER_RANK[activePlan]
              ? 'upgrade'
              : 'renewal'
            : useIntro
              ? 'introductory'
              : 'renewal';

        const rzpAuth = getRazorpayAuthHeader(env);
        const receipt = `mgpt_${user.uid.slice(0, 8)}_${Date.now()}`.slice(0, 40);
        const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: { Authorization: rzpAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt,
            payment_capture: 1,
            notes: {
              user_id: user.uid,
              plan_id: planId,
              price_type: priceType,
              auto_renew: 'false',
            },
          }),
        });

        const orderJson: any = await rzpResp.json();
        if (!rzpResp.ok || !orderJson?.id) {
          return jsonResponse(
            { error: orderJson?.error?.description || 'Failed to create Razorpay order.' },
            502
          );
        }

        await supabaseRest(env, 'payments', {
          method: 'POST',
          body: JSON.stringify({
            id: `pay_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
            user_id: user.uid,
            plan_id: planId,
            razorpay_order_id: orderJson.id,
            amount: amountPaise,
            currency: 'INR',
            price_type: priceType,
            payment_status: 'created',
            is_test_mode: true,
          }),
        });

        return jsonResponse({
          keyId: env.RAZORPAY_KEY_ID,
          orderId: orderJson.id,
          amount: amountPaise,
          currency: 'INR',
          planId,
          planName: plan.name,
          priceType,
          isTestMode: true,
          autoRenew: false,
        });
      }

      // 4. Verify Razorpay Checkout Signature + Confirm Official Razorpay Payment Status
      if (pathname === '/api/payments/verify' && request.method === 'POST') {
        const user = await verifyFirebaseBearerToken(request, projectId);
        const body: any = await request.json().catch(() => ({}));
        const orderId = String(body?.razorpay_order_id || '').trim();
        const paymentId = String(body?.razorpay_payment_id || '').trim();
        const signature = String(body?.razorpay_signature || '').trim();

        if (!orderId || !paymentId || !signature) {
          return jsonResponse({ error: 'Incomplete payment verification payload.' }, 400);
        }

        const rzpAuth = getRazorpayAuthHeader(env);
        const expectedSig = await computeHmacSha256Hex(env.RAZORPAY_KEY_SECRET!, `${orderId}|${paymentId}`);
        if (!timingSafeEqualHex(expectedSig, signature)) {
          return jsonResponse({ error: 'Razorpay signature verification failed.' }, 400);
        }

        const orderRows = await supabaseRest(
          env,
          `payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(user.uid)}&limit=1`
        );
        const paymentRow = Array.isArray(orderRows) ? orderRows[0] : null;
        if (!paymentRow) {
          return jsonResponse({ error: 'Payment order not found for this account.' }, 404);
        }

        if (paymentRow.payment_status === 'verified' && paymentRow.razorpay_payment_id === paymentId) {
          const subRows = await supabaseRest(
            env,
            `subscriptions?user_id=eq.${encodeURIComponent(user.uid)}&limit=1`
          );
          return jsonResponse({
            verified: true,
            idempotent: true,
            subscription: Array.isArray(subRows) ? subRows[0] || null : null,
          });
        }

        // Confirm directly with Razorpay Payments API
        const rzpPayResp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
          headers: { Authorization: rzpAuth },
        });
        const rzpPay: any = await rzpPayResp.json();
        if (!rzpPayResp.ok || !rzpPay?.id) {
          return jsonResponse({ error: 'Unable to confirm payment with Razorpay API.' }, 502);
        }
        if (
          rzpPay.order_id !== orderId ||
          Number(rzpPay.amount) !== Number(paymentRow.amount) ||
          rzpPay.currency !== 'INR' ||
          !['captured', 'authorized'].includes(rzpPay.status)
        ) {
          return jsonResponse({ error: 'Payment status or amount mismatch with Razorpay.' }, 400);
        }

        const sub = await activateSubscriptionInSupabase(env, {
          userId: user.uid,
          planId: paymentRow.plan_id,
          orderId,
          paymentId,
          amountPaise: paymentRow.amount,
        });

        return jsonResponse({
          verified: true,
          subscription: sub,
        });
      }

      // 5. Verified Razorpay Webhook Reconciliation (with replay & duplicate protection)
      if (pathname === '/api/payments/webhook' && request.method === 'POST') {
        if (!env.RAZORPAY_WEBHOOK_SECRET) {
          return jsonResponse({ error: 'RAZORPAY_WEBHOOK_SECRET not configured.' }, 503);
        }
        const rawBody = await request.text();
        const sig = request.headers.get('X-Razorpay-Signature') || '';
        const expected = await computeHmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, rawBody);
        if (!sig || !timingSafeEqualHex(expected, sig)) {
          return jsonResponse({ error: 'Invalid webhook signature.' }, 401);
        }

        const payload: any = JSON.parse(rawBody);
        const eventType = String(payload?.event || '');
        const payEntity = payload?.payload?.payment?.entity;
        const orderEntity = payload?.payload?.order?.entity;
        const orderId = payEntity?.order_id || orderEntity?.id || '';
        const paymentId = payEntity?.id || '';
        const eventId =
          request.headers.get('X-Razorpay-Event-Id') ||
          `${eventType}:${paymentId || orderId}:${payload?.created_at || ''}`;

        const seenRows = await supabaseRest(
          env,
          `webhook_events?event_id=eq.${encodeURIComponent(eventId)}&limit=1`
        );
        if (Array.isArray(seenRows) && seenRows.length > 0) {
          return jsonResponse({ ok: true, duplicate: true });
        }

        await supabaseRest(env, 'webhook_events', {
          method: 'POST',
          body: JSON.stringify({
            event_id: eventId,
            event_type: eventType,
            payment_id: paymentId || null,
            order_id: orderId || null,
          }),
        });

        if ((eventType === 'payment.captured' || eventType === 'order.paid') && orderId && paymentId) {
          const rows = await supabaseRest(
            env,
            `payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}&limit=1`
          );
          const row = Array.isArray(rows) ? rows[0] : null;
          if (row && Number(payEntity?.amount ?? row.amount) === Number(row.amount)) {
            await activateSubscriptionInSupabase(env, {
              userId: row.user_id,
              planId: row.plan_id,
              orderId,
              paymentId,
              amountPaise: row.amount,
            });
          }
        } else if (eventType === 'payment.failed' && orderId) {
          await supabaseRest(env, `payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              razorpay_payment_id: paymentId || null,
              payment_status: 'failed',
              failure_reason: payEntity?.error_description || 'Payment failed',
            }),
          });
        }

        return jsonResponse({ ok: true });
      }

      // 6. Existing AI Chat & Image Proxy Routes
      if (pathname === '/api/chat' && request.method === 'POST') {
        if (!env.GEMINI_API_KEY) {
          return jsonResponse({ error: 'GEMINI_API_KEY is not configured on Worker.' }, 503);
        }
        const body: any = await request.json();
        const model = String(body?.model || '').includes('reasoning')
          ? 'gemini-4-argon'
          : 'gemini-3.1-flash-lite';
        const geminiResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: (body?.messages || []).map((m: any) => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content || '' }],
              })),
              systemInstruction: body?.systemInstruction
                ? { parts: [{ text: body.systemInstruction }] }
                : undefined,
            }),
          }
        );
        const gJson: any = await geminiResp.json();
        const text = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        return jsonResponse({ role: 'assistant', content: text, model });
      }

      if (pathname === '/api/images/generate' && request.method === 'POST') {
        const body: any = await request.json();
        const clean = encodeURIComponent(String(body?.prompt || '').slice(0, 400));
        const w = Number(body?.width) || 768;
        const h = Number(body?.height) || 768;
        const imgResp = await fetch(
          `https://image.pollinations.ai/prompt/${clean}?width=${w}&height=${h}&model=flux&nologo=true`,
          env.POLLINATIONS_API_KEY
            ? { headers: { Authorization: `Bearer ${env.POLLINATIONS_API_KEY}` } }
            : undefined
        );
        if (!imgResp.ok) {
          return jsonResponse({ error: `Image upstream error ${imgResp.status}` }, 502);
        }
        return new Response(imgResp.body, {
          status: 200,
          headers: {
            'Content-Type': imgResp.headers.get('content-type') || 'image/jpeg',
            ...corsHeaders(),
          },
        });
      }

      return jsonResponse({ error: 'Endpoint not found on MindGPT Worker.' }, 404);
    } catch (err: any) {
      return jsonResponse({ error: err?.message || 'Internal Worker error' }, 500);
    }
  },
};
