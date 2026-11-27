export type PlanId = 'free' | 'starter' | 'pro' | 'elite';
export type PaidPlanId = 'starter' | 'pro' | 'elite';
export type SubscriptionStatus = 'active' | 'expired' | 'free';
export type PriceType = 'introductory' | 'standard' | 'upgrade' | 'renewal';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  badge: string;
  tagline: string;
  regularPriceInr: number;
  regularPricePaise: number;
  introductoryPriceInr: number;
  introductoryPricePaise: number;
  durationDays: number;
  dailyMessageLimit: number;
  dailyImageLimit: number;
  allowedModels: string[];
  priorityAccess: boolean;
  features: string[];
  isActive: boolean;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  planId: PaidPlanId | 'free';
  status: 'active' | 'expired' | 'cancelled';
  paymentId: string | null;
  orderId: string | null;
  autoRenew: false;
  startDate: string;
  expiryDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  planId: PaidPlanId;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amountPaise: number;
  currency: 'INR';
  priceType: PriceType;
  paymentStatus: 'created' | 'captured' | 'verified' | 'failed' | 'cancelled';
  failureReason?: string | null;
  isTestMode: boolean;
  verifiedAt?: string | null;
  createdAt: string;
}

export interface DailyUsageCounter {
  userId: string;
  dateKey: string; // YYYY-MM-DD (UTC)
  chatMessagesCount: number;
  imagesGeneratedCount: number;
  updatedAt: string;
}

export interface ComputedEntitlement {
  userId: string;
  effectivePlanId: PlanId;
  planName: string;
  subscriptionStatus: SubscriptionStatus;
  isPremium: boolean;
  autoRenew: false;
  startDate: string | null;
  expiryDate: string | null;
  remainingDays: number;
  remainingHours: number;
  introOfferEligible: boolean;
  hasUsedIntroOffer: boolean;
  expiredPreviousPlanId: PaidPlanId | null;
  limits: {
    dailyMessages: number;
    dailyImages: number;
    allowedModels: string[];
    priorityAccess: boolean;
  };
  usageToday: {
    dateKey: string;
    chatMessagesCount: number;
    imagesGeneratedCount: number;
  };
}

export const PLAN_TIER_RANK: Record<PlanId, number> = {
  free: 0,
  starter: 1,
  pro: 2,
  elite: 3,
};

export const PLANS_CATALOG: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'MindGPT Free',
    badge: 'Standard',
    tagline: 'Essential AI workspace for daily questions & experimentation',
    regularPriceInr: 0,
    regularPricePaise: 0,
    introductoryPriceInr: 0,
    introductoryPricePaise: 0,
    durationDays: 0,
    dailyMessageLimit: 25,
    dailyImageLimit: 3,
    allowedModels: ['mind-turbo-one'],
    priorityAccess: false,
    features: [
      '25 AI chat messages per day',
      '3 AI image generations per day',
      'Mind Turbo One model access',
      'Voice input & speech playback',
      'Manual upgrade anytime — Auto-Renewal OFF',
    ],
    isActive: true,
  },
  starter: {
    id: 'starter',
    name: 'MINDGPT STARTER',
    badge: 'Starter',
    tagline: 'For everyday productivity & expanded AI conversation limits',
    regularPriceInr: 49,
    regularPricePaise: 4900,
    introductoryPriceInr: 1,
    introductoryPricePaise: 100,
    durationDays: 30,
    dailyMessageLimit: 120,
    dailyImageLimit: 15,
    allowedModels: ['mind-turbo-one'],
    priorityAccess: false,
    features: [
      '120 AI chat messages per day',
      '15 AI image generations & edits per day',
      'Mind Turbo One fast streaming responses',
      'Private UID-isolated Image Library',
      '1-month manual pass · Automatic Renewal: OFF',
    ],
    isActive: true,
  },
  pro: {
    id: 'pro',
    name: 'MINDGPT PRO',
    badge: 'Most Popular',
    tagline: 'For power users needing deep reasoning & higher generation limits',
    regularPriceInr: 199,
    regularPricePaise: 19900,
    introductoryPriceInr: 1,
    introductoryPricePaise: 100,
    durationDays: 30,
    dailyMessageLimit: 400,
    dailyImageLimit: 50,
    allowedModels: ['mind-turbo-one', 'mind-reasoning'],
    priorityAccess: false,
    features: [
      '400 AI chat messages per day',
      '50 AI image generations & edits per day',
      'Unlocks Mind Advanced Reasoning 4.0',
      'Full multilingual voice & search grounding access',
      '1-month manual pass · Automatic Renewal: OFF',
    ],
    isActive: true,
  },
  elite: {
    id: 'elite',
    name: 'MINDGPT ELITE',
    badge: 'Highest Limits',
    tagline: 'For creators & heavy workflows requiring maximum MindGPT capacity',
    regularPriceInr: 299,
    regularPricePaise: 29900,
    introductoryPriceInr: 1,
    introductoryPricePaise: 100,
    durationDays: 30,
    dailyMessageLimit: 1500,
    dailyImageLimit: 200,
    allowedModels: ['mind-turbo-one', 'mind-reasoning'],
    priorityAccess: true,
    features: [
      '1,500 AI chat messages per day',
      '200 AI image generations & edits per day',
      'Priority access to Mind Advanced Reasoning 4.0 & all features',
      'Full private gallery & studio capabilities',
      '1-month manual pass · Automatic Renewal: OFF',
    ],
    isActive: true,
  },
};

export const PAID_PLAN_IDS: PaidPlanId[] = ['starter', 'pro', 'elite'];

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return value === 'starter' || value === 'pro' || value === 'elite';
}

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function addSubscriptionDurationUTC(startIso: string, durationDays = 30): string {
  const baseMs = new Date(startIso).getTime();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + durationDays * 24 * 60 * 60 * 1000).toISOString();
}

export function isSubscriptionActiveAt(
  sub: SubscriptionRecord | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!sub || sub.status !== 'active' || sub.planId === 'free') return false;
  const expiryMs = new Date(sub.expiryDate).getTime();
  return Number.isFinite(expiryMs) && expiryMs > nowMs;
}

export function resolvePlanPriceForUser(params: {
  targetPlanId: PaidPlanId;
  hasUsedIntroOffer: boolean;
  currentActivePlanId: PlanId;
}): {
  amountPaise: number;
  amountInr: number;
  priceType: PriceType;
  regularPriceInr: number;
} {
  const plan = PLANS_CATALOG[params.targetPlanId];
  const isAlreadyOnPaidPlan = params.currentActivePlanId !== 'free';

  if (isAlreadyOnPaidPlan) {
    const isUpgrade = PLAN_TIER_RANK[params.targetPlanId] > PLAN_TIER_RANK[params.currentActivePlanId];
    return {
      amountPaise: plan.regularPricePaise,
      amountInr: plan.regularPriceInr,
      priceType: isUpgrade ? 'upgrade' : 'renewal',
      regularPriceInr: plan.regularPriceInr,
    };
  }

  if (!params.hasUsedIntroOffer) {
    return {
      amountPaise: plan.introductoryPricePaise,
      amountInr: plan.introductoryPriceInr,
      priceType: 'introductory',
      regularPriceInr: plan.regularPriceInr,
    };
  }

  return {
    amountPaise: plan.regularPricePaise,
    amountInr: plan.regularPriceInr,
    priceType: 'renewal',
    regularPriceInr: plan.regularPriceInr,
  };
}

export function computeUserEntitlement(params: {
  userId: string;
  subscription: SubscriptionRecord | null;
  payments: PaymentRecord[];
  usageToday: DailyUsageCounter | null;
  nowMs?: number;
}): ComputedEntitlement {
  const nowMs = params.nowMs ?? Date.now();
  const dateKey = getUtcDateKey(new Date(nowMs));
  const sub = params.subscription;

  const hasSuccessfulPaymentBefore = params.payments.some(
    (p) => p.paymentStatus === 'verified' || p.paymentStatus === 'captured'
  );
  const hasUsedIntroOffer = hasSuccessfulPaymentBefore || Boolean(sub && sub.planId !== 'free');

  const isActive = isSubscriptionActiveAt(sub, nowMs);
  const isExpiredPaidSub = Boolean(
    sub && sub.planId !== 'free' && !isActive
  );

  const effectivePlanId: PlanId = isActive && sub ? sub.planId : 'free';
  const planDef = PLANS_CATALOG[effectivePlanId];

  let remainingDays = 0;
  let remainingHours = 0;
  if (isActive && sub) {
    const diffMs = Math.max(0, new Date(sub.expiryDate).getTime() - nowMs);
    remainingHours = Math.ceil(diffMs / (60 * 60 * 1000));
    remainingDays = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  }

  return {
    userId: params.userId,
    effectivePlanId,
    planName: planDef.name,
    subscriptionStatus: isActive ? 'active' : isExpiredPaidSub ? 'expired' : 'free',
    isPremium: effectivePlanId !== 'free',
    autoRenew: false,
    startDate: sub?.startDate || null,
    expiryDate: sub?.expiryDate || null,
    remainingDays,
    remainingHours,
    introOfferEligible: !hasUsedIntroOffer && effectivePlanId === 'free',
    hasUsedIntroOffer,
    expiredPreviousPlanId: isExpiredPaidSub && sub && isPaidPlanId(sub.planId) ? sub.planId : null,
    limits: {
      dailyMessages: planDef.dailyMessageLimit,
      dailyImages: planDef.dailyImageLimit,
      allowedModels: planDef.allowedModels,
      priorityAccess: planDef.priorityAccess,
    },
    usageToday: {
      dateKey,
      chatMessagesCount:
        params.usageToday && params.usageToday.dateKey === dateKey
          ? params.usageToday.chatMessagesCount
          : 0,
      imagesGeneratedCount:
        params.usageToday && params.usageToday.dateKey === dateKey
          ? params.usageToday.imagesGeneratedCount
          : 0,
    },
  };
}
