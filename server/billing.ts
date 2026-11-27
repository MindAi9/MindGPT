import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  PLANS_CATALOG,
  PAID_PLAN_IDS,
  PLAN_TIER_RANK,
  PlanId,
  PaidPlanId,
  SubscriptionRecord,
  PaymentRecord,
  DailyUsageCounter,
  ComputedEntitlement,
  computeUserEntitlement,
  resolvePlanPriceForUser,
  addSubscriptionDurationUTC,
  getUtcDateKey,
  isPaidPlanId,
} from '../src/shared/entitlements';

interface BillingDiskStore {
  subscriptions: Record<string, SubscriptionRecord>; // keyed by userId
  payments: PaymentRecord[];
  usageCounters: Record<string, DailyUsageCounter>; // keyed by `${userId}:${dateKey}`
  webhookEvents: Record<string, { eventType: string; processedAt: string }>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BILLING_FILE = path.join(DATA_DIR, 'billing.json');

function readBillingDiskStore(): BillingDiskStore {
  try {
    if (fs.existsSync(BILLING_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BILLING_FILE, 'utf8'));
      return {
        subscriptions: parsed?.subscriptions || {},
        payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
        usageCounters: parsed?.usageCounters || {},
        webhookEvents: parsed?.webhookEvents || {},
      };
    }
  } catch {}
  return {
    subscriptions: {},
    payments: [],
    usageCounters: {},
    webhookEvents: {},
  };
}

function writeBillingDiskStore(store: BillingDiskStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(BILLING_FILE, JSON.stringify(store, null, 2), 'utf8');
}

export function getSupabaseServerConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const configured = Boolean(
    url &&
      serviceKey &&
      !url.includes('your-project') &&
      !url.includes('placeholder') &&
      serviceKey.length > 20
  );
  return { url: url.replace(/\/$/, ''), serviceKey, configured };
}

export function getRazorpayConfig() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const isTestKey = keyId.startsWith('rzp_test_');
  const configured = Boolean(keyId && keySecret && isTestKey);
  return {
    keyId,
    keySecret,
    webhookSecret,
    isTestKey,
    configured,
    webhookConfigured: Boolean(webhookSecret),
    isLiveKeyBlocked: Boolean(keyId && !isTestKey),
  };
}

async function supabaseRestRequest<T = any>(
  restPath: string,
  init: RequestInit = {}
): Promise<T> {
  const { url, serviceKey, configured } = getSupabaseServerConfig();
  if (!configured) {
    throw new Error('Supabase server credentials are not configured.');
  }
  const resp = await fetch(`${url}/rest/v1/${restPath}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(10000),
  });
  const text = await resp.text();
  const parsed = text ? JSON.parse(text) : null;
  if (!resp.ok) {
    throw new Error(parsed?.message || parsed?.error || `Supabase error ${resp.status}`);
  }
  return parsed as T;
}

function mapSupabaseSubscriptionRow(row: any): SubscriptionRecord | null {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    planId: row.plan_id,
    status: row.status,
    paymentId: row.payment_id || null,
    orderId: row.order_id || null,
    autoRenew: false,
    startDate: row.start_date,
    expiryDate: row.expiry_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSupabasePaymentRow(row: any): PaymentRecord {
  return {
    id: row.id,
    userId: row.user_id,
    planId: row.plan_id,
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id || null,
    amountPaise: Number(row.amount),
    currency: 'INR',
    priceType: row.price_type,
    paymentStatus: row.payment_status,
    failureReason: row.failure_reason || null,
    isTestMode: Boolean(row.is_test_mode ?? true),
    verifiedAt: row.verified_at || null,
    createdAt: row.created_at,
  };
}

export async function getUserBillingRecords(userId: string): Promise<{
  subscription: SubscriptionRecord | null;
  payments: PaymentRecord[];
  usageToday: DailyUsageCounter | null;
  storageDriver: 'supabase' | 'local-store';
}> {
  const dateKey = getUtcDateKey();
  const sb = getSupabaseServerConfig();

  if (sb.configured) {
    const [subRows, payRows, usageRows] = await Promise.all([
      supabaseRestRequest<any[]>(`subscriptions?user_id=eq.${encodeURIComponent(userId)}&limit=1`),
      supabaseRestRequest<any[]>(
        `payments?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=50`
      ),
      supabaseRestRequest<any[]>(
        `usage_counters?user_id=eq.${encodeURIComponent(userId)}&date_key=eq.${encodeURIComponent(dateKey)}&limit=1`
      ),
    ]);
    const usageRow = Array.isArray(usageRows) ? usageRows[0] : null;
    return {
      subscription: mapSupabaseSubscriptionRow(Array.isArray(subRows) ? subRows[0] : null),
      payments: Array.isArray(payRows) ? payRows.map(mapSupabasePaymentRow) : [],
      usageToday: usageRow
        ? {
            userId,
            dateKey,
            chatMessagesCount: Number(usageRow.chat_messages_count || 0),
            imagesGeneratedCount: Number(usageRow.images_generated_count || 0),
            updatedAt: usageRow.updated_at,
          }
        : null,
      storageDriver: 'supabase',
    };
  }

  const store = readBillingDiskStore();
  const sub = store.subscriptions[userId] || null;
  const payments = store.payments
    .filter((p) => p.userId === userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const usage = store.usageCounters[`${userId}:${dateKey}`] || null;

  return {
    subscription: sub,
    payments,
    usageToday: usage,
    storageDriver: 'local-store',
  };
}

export async function getUserEntitlementBundle(userId: string): Promise<{
  entitlement: ComputedEntitlement;
  payments: PaymentRecord[];
  storageDriver: 'supabase' | 'local-store';
}> {
  const records = await getUserBillingRecords(userId);
  const entitlement = computeUserEntitlement({
    userId,
    subscription: records.subscription,
    payments: records.payments,
    usageToday: records.usageToday,
  });

  // Automatically sync expired subscription row status cleanly if needed
  if (
    records.subscription &&
    records.subscription.status === 'active' &&
    entitlement.subscriptionStatus === 'expired'
  ) {
    await markSubscriptionExpired(userId, records.subscription.id);
  }

  return {
    entitlement,
    payments: records.payments,
    storageDriver: records.storageDriver,
  };
}

async function markSubscriptionExpired(userId: string, subId: string): Promise<void> {
  const sb = getSupabaseServerConfig();
  const nowIso = new Date().toISOString();
  if (sb.configured) {
    await supabaseRestRequest(`subscriptions?id=eq.${encodeURIComponent(subId)}&user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'expired', updated_at: nowIso }),
    }).catch(() => {});
    return;
  }
  const store = readBillingDiskStore();
  if (store.subscriptions[userId] && store.subscriptions[userId].status === 'active') {
    store.subscriptions[userId] = {
      ...store.subscriptions[userId],
      status: 'expired',
      updatedAt: nowIso,
    };
    writeBillingDiskStore(store);
  }
}

export async function saveCreatedPaymentRecord(payment: PaymentRecord): Promise<void> {
  const sb = getSupabaseServerConfig();
  if (sb.configured) {
    await supabaseRestRequest('payments', {
      method: 'POST',
      body: JSON.stringify({
        id: payment.id,
        user_id: payment.userId,
        plan_id: payment.planId,
        razorpay_order_id: payment.razorpayOrderId,
        razorpay_payment_id: payment.razorpayPaymentId,
        amount: payment.amountPaise,
        currency: payment.currency,
        price_type: payment.priceType,
        payment_status: payment.paymentStatus,
        failure_reason: payment.failureReason || null,
        is_test_mode: payment.isTestMode,
        verified_at: payment.verifiedAt || null,
        created_at: payment.createdAt,
      }),
    });
    return;
  }

  const store = readBillingDiskStore();
  store.payments.unshift(payment);
  writeBillingDiskStore(store);
}

export async function getPaymentByOrderId(orderId: string): Promise<PaymentRecord | null> {
  const sb = getSupabaseServerConfig();
  if (sb.configured) {
    const rows = await supabaseRestRequest<any[]>(
      `payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}&limit=1`
    );
    return Array.isArray(rows) && rows[0] ? mapSupabasePaymentRow(rows[0]) : null;
  }

  const store = readBillingDiskStore();
  return store.payments.find((p) => p.razorpayOrderId === orderId) || null;
}

export async function markPaymentFailedOrCancelled(params: {
  userId?: string;
  orderId: string;
  paymentId?: string | null;
  status: 'failed' | 'cancelled';
  reason: string;
}): Promise<PaymentRecord | null> {
  const sb = getSupabaseServerConfig();
  if (sb.configured) {
    const filter = params.userId
      ? `razorpay_order_id=eq.${encodeURIComponent(params.orderId)}&user_id=eq.${encodeURIComponent(params.userId)}`
      : `razorpay_order_id=eq.${encodeURIComponent(params.orderId)}`;
    const rows = await supabaseRestRequest<any[]>(`payments?${filter}`, {
      method: 'PATCH',
      body: JSON.stringify({
        razorpay_payment_id: params.paymentId || null,
        payment_status: params.status,
        failure_reason: params.reason.slice(0, 300),
      }),
    });
    return Array.isArray(rows) && rows[0] ? mapSupabasePaymentRow(rows[0]) : null;
  }

  const store = readBillingDiskStore();
  const idx = store.payments.findIndex(
    (p) => p.razorpayOrderId === params.orderId && (!params.userId || p.userId === params.userId)
  );
  if (idx === -1) return null;
  // Never downgrade an already verified/captured payment on out-of-order failure notifications
  if (store.payments[idx].paymentStatus === 'verified' || store.payments[idx].paymentStatus === 'captured') {
    return store.payments[idx];
  }
  store.payments[idx] = {
    ...store.payments[idx],
    razorpayPaymentId: params.paymentId || store.payments[idx].razorpayPaymentId,
    paymentStatus: params.status,
    failureReason: params.reason.slice(0, 300),
  };
  writeBillingDiskStore(store);
  return store.payments[idx];
}

export async function activateVerifiedSubscription(params: {
  userId: string;
  planId: PaidPlanId;
  orderId: string;
  paymentId: string;
}): Promise<{ subscription: SubscriptionRecord; idempotent: boolean }> {
  const sb = getSupabaseServerConfig();
  const nowIso = new Date().toISOString();
  const plan = PLANS_CATALOG[params.planId];
  const expiryIso = addSubscriptionDurationUTC(nowIso, plan.durationDays);

  if (sb.configured) {
    const existingSubs = await supabaseRestRequest<any[]>(
      `subscriptions?user_id=eq.${encodeURIComponent(params.userId)}&limit=1`
    );
    const existingSub = Array.isArray(existingSubs) ? existingSubs[0] : null;

    if (
      existingSub &&
      existingSub.status === 'active' &&
      (existingSub.payment_id === params.paymentId || existingSub.order_id === params.orderId)
    ) {
      return {
        subscription: mapSupabaseSubscriptionRow(existingSub)!,
        idempotent: true,
      };
    }

    await supabaseRestRequest(
      `payments?razorpay_order_id=eq.${encodeURIComponent(params.orderId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          razorpay_payment_id: params.paymentId,
          payment_status: 'verified',
          failure_reason: null,
          verified_at: nowIso,
        }),
      }
    );

    const payload = {
      id: existingSub?.id || `sub_${params.userId.slice(0, 16)}`,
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

    const upserted = await supabaseRestRequest<any[]>('subscriptions?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(payload),
    });
    return {
      subscription: mapSupabaseSubscriptionRow(Array.isArray(upserted) ? upserted[0] : payload)!,
      idempotent: false,
    };
  }

  const store = readBillingDiskStore();
  const existingSub = store.subscriptions[params.userId];
  if (
    existingSub &&
    existingSub.status === 'active' &&
    (existingSub.paymentId === params.paymentId || existingSub.orderId === params.orderId)
  ) {
    return { subscription: existingSub, idempotent: true };
  }

  const payIdx = store.payments.findIndex((p) => p.razorpayOrderId === params.orderId);
  if (payIdx !== -1) {
    store.payments[payIdx] = {
      ...store.payments[payIdx],
      razorpayPaymentId: params.paymentId,
      paymentStatus: 'verified',
      failureReason: null,
      verifiedAt: nowIso,
    };
  }

  const nextSub: SubscriptionRecord = {
    id: existingSub?.id || `sub_${params.userId.slice(0, 16)}`,
    userId: params.userId,
    planId: params.planId,
    status: 'active',
    paymentId: params.paymentId,
    orderId: params.orderId,
    autoRenew: false,
    startDate: nowIso,
    expiryDate: expiryIso,
    createdAt: existingSub?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  store.subscriptions[params.userId] = nextSub;
  writeBillingDiskStore(store);

  return { subscription: nextSub, idempotent: false };
}

export async function recordWebhookEventIfNew(params: {
  eventId: string;
  eventType: string;
  paymentId?: string | null;
  orderId?: string | null;
}): Promise<boolean> {
  const sb = getSupabaseServerConfig();
  if (sb.configured) {
    const existing = await supabaseRestRequest<any[]>(
      `webhook_events?event_id=eq.${encodeURIComponent(params.eventId)}&limit=1`
    );
    if (Array.isArray(existing) && existing.length > 0) {
      return false;
    }
    await supabaseRestRequest('webhook_events', {
      method: 'POST',
      body: JSON.stringify({
        event_id: params.eventId,
        event_type: params.eventType,
        payment_id: params.paymentId || null,
        order_id: params.orderId || null,
      }),
    });
    return true;
  }

  const store = readBillingDiskStore();
  if (store.webhookEvents[params.eventId]) {
    return false;
  }
  store.webhookEvents[params.eventId] = {
    eventType: params.eventType,
    processedAt: new Date().toISOString(),
  };
  writeBillingDiskStore(store);
  return true;
}

export async function incrementDailyUsage(userId: string, kind: 'chat' | 'image'): Promise<void> {
  const dateKey = getUtcDateKey();
  const nowIso = new Date().toISOString();
  const sb = getSupabaseServerConfig();

  if (sb.configured) {
    const existing = await supabaseRestRequest<any[]>(
      `usage_counters?user_id=eq.${encodeURIComponent(userId)}&date_key=eq.${encodeURIComponent(dateKey)}&limit=1`
    );
    const cur = Array.isArray(existing) ? existing[0] : null;
    await supabaseRestRequest('usage_counters?on_conflict=user_id,date_key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: userId,
        date_key: dateKey,
        chat_messages_count: Number(cur?.chat_messages_count || 0) + (kind === 'chat' ? 1 : 0),
        images_generated_count: Number(cur?.images_generated_count || 0) + (kind === 'image' ? 1 : 0),
        updated_at: nowIso,
      }),
    });
    return;
  }

  const store = readBillingDiskStore();
  const key = `${userId}:${dateKey}`;
  const cur = store.usageCounters[key] || {
    userId,
    dateKey,
    chatMessagesCount: 0,
    imagesGeneratedCount: 0,
    updatedAt: nowIso,
  };
  store.usageCounters[key] = {
    ...cur,
    chatMessagesCount: cur.chatMessagesCount + (kind === 'chat' ? 1 : 0),
    imagesGeneratedCount: cur.imagesGeneratedCount + (kind === 'image' ? 1 : 0),
    updatedAt: nowIso,
  };
  writeBillingDiskStore(store);
}

export async function checkChatAccessForUser(params: {
  userId: string | null;
  requestedModel?: string;
}): Promise<{
  allowed: boolean;
  statusCode?: number;
  error?: string;
  upgradeRequired?: boolean;
  requiredPlan?: PaidPlanId;
  entitlement?: ComputedEntitlement;
}> {
  const normalizedModel = String(params.requestedModel || 'mind-turbo-one').toLowerCase();
  const needsReasoning = normalizedModel.includes('reasoning') || normalizedModel.includes('argon');

  if (!params.userId) {
    // Unauthenticated API callers follow free-tier capability rules (no Mind Advanced Reasoning 4.0)
    if (needsReasoning) {
      return {
        allowed: false,
        statusCode: 403,
        upgradeRequired: true,
        requiredPlan: 'pro',
        error: 'Mind Advanced Reasoning 4.0 requires a MindGPT Pro or Elite subscription.',
      };
    }
    return { allowed: true };
  }

  const { entitlement } = await getUserEntitlementBundle(params.userId);
  if (needsReasoning && !entitlement.limits.allowedModels.includes('mind-reasoning')) {
    return {
      allowed: false,
      statusCode: 403,
      upgradeRequired: true,
      requiredPlan: 'pro',
      entitlement,
      error: `Mind Advanced Reasoning 4.0 requires MindGPT Pro or Elite (your current plan: ${entitlement.planName}).`,
    };
  }

  if (entitlement.usageToday.chatMessagesCount >= entitlement.limits.dailyMessages) {
    return {
      allowed: false,
      statusCode: 429,
      upgradeRequired: true,
      requiredPlan: entitlement.effectivePlanId === 'free' ? 'starter' : 'pro',
      entitlement,
      error: `Daily AI chat limit reached (${entitlement.limits.dailyMessages}/${entitlement.limits.dailyMessages}) for ${entitlement.planName}. Upgrade to unlock higher daily limits.`,
    };
  }

  return { allowed: true, entitlement };
}

export async function checkImageAccessForUser(userId: string | null): Promise<{
  allowed: boolean;
  statusCode?: number;
  error?: string;
  upgradeRequired?: boolean;
  requiredPlan?: PaidPlanId;
  entitlement?: ComputedEntitlement;
}> {
  if (!userId) {
    return { allowed: true };
  }
  const { entitlement } = await getUserEntitlementBundle(userId);
  if (entitlement.usageToday.imagesGeneratedCount >= entitlement.limits.dailyImages) {
    return {
      allowed: false,
      statusCode: 429,
      upgradeRequired: true,
      requiredPlan: entitlement.effectivePlanId === 'free' ? 'starter' : 'pro',
      entitlement,
      error: `Daily image generation limit reached (${entitlement.limits.dailyImages}/${entitlement.limits.dailyImages}) for ${entitlement.planName}. Upgrade to unlock higher limits.`,
    };
  }
  return { allowed: true, entitlement };
}

// Cryptographic Razorpay signature verification helpers (HMAC-SHA256 timing-safe)
export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  const expected = crypto
    .createHmac('sha256', params.keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');

  const sigBuf = Buffer.from(params.signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string;
  webhookSecret: string;
}): boolean {
  const expected = crypto
    .createHmac('sha256', params.webhookSecret)
    .update(params.rawBody)
    .digest('hex');

  const sigBuf = Buffer.from(params.signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function createRazorpayOrderOnServer(params: {
  userId: string;
  planId: PaidPlanId;
}): Promise<{
  keyId: string;
  orderId: string;
  amount: number;
  currency: 'INR';
  planId: PaidPlanId;
  planName: string;
  priceType: string;
  isTestMode: boolean;
  autoRenew: false;
  paymentRecord: PaymentRecord;
}> {
  const rzp = getRazorpayConfig();
  if (rzp.isLiveKeyBlocked) {
    throw new Error('Only Razorpay Test Mode keys (rzp_test_*) are allowed in this phase.');
  }
  if (!rzp.configured) {
    throw new Error(
      'Razorpay Test Mode keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server.'
    );
  }

  const { entitlement } = await getUserEntitlementBundle(params.userId);
  if (
    entitlement.isPremium &&
    PLAN_TIER_RANK[params.planId] < PLAN_TIER_RANK[entitlement.effectivePlanId]
  ) {
    throw new Error('You are already on a higher active plan. Wait for expiry before switching to a lower tier.');
  }

  const pricing = resolvePlanPriceForUser({
    targetPlanId: params.planId,
    hasUsedIntroOffer: entitlement.hasUsedIntroOffer,
    currentActivePlanId: entitlement.effectivePlanId,
  });

  const receipt = `mgpt_${params.userId.slice(0, 8)}_${Date.now()}`.slice(0, 40);
  const basicAuth = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');

  const resp = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: pricing.amountPaise,
      currency: 'INR',
      receipt,
      payment_capture: 1,
      notes: {
        user_id: params.userId,
        plan_id: params.planId,
        price_type: pricing.priceType,
        auto_renew: 'false',
      },
    }),
    signal: AbortSignal.timeout(15000),
  });

  const orderJson: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !orderJson?.id) {
    throw new Error(
      orderJson?.error?.description || `Razorpay order creation failed with status ${resp.status}.`
    );
  }

  const paymentRecord: PaymentRecord = {
    id: `pay_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    userId: params.userId,
    planId: params.planId,
    razorpayOrderId: orderJson.id,
    razorpayPaymentId: null,
    amountPaise: pricing.amountPaise,
    currency: 'INR',
    priceType: pricing.priceType,
    paymentStatus: 'created',
    failureReason: null,
    isTestMode: true,
    verifiedAt: null,
    createdAt: new Date().toISOString(),
  };

  await saveCreatedPaymentRecord(paymentRecord);

  return {
    keyId: rzp.keyId,
    orderId: orderJson.id,
    amount: pricing.amountPaise,
    currency: 'INR',
    planId: params.planId,
    planName: PLANS_CATALOG[params.planId].name,
    priceType: pricing.priceType,
    isTestMode: true,
    autoRenew: false,
    paymentRecord,
  };
}

export async function fetchRazorpayPaymentDetails(paymentId: string): Promise<any> {
  const rzp = getRazorpayConfig();
  if (!rzp.configured) {
    throw new Error('Razorpay Test Mode credentials are not configured on the server.');
  }
  const basicAuth = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
  const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${basicAuth}` },
    signal: AbortSignal.timeout(12000),
  });
  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.id) {
    throw new Error(data?.error?.description || `Unable to confirm payment ${paymentId} with Razorpay API.`);
  }
  return data;
}

export function buildPublicPlansResponse() {
  return PAID_PLAN_IDS.map((id) => {
    const p = PLANS_CATALOG[id];
    return {
      ...p,
      planTier: id,
    };
  });
}

export { isPaidPlanId };
