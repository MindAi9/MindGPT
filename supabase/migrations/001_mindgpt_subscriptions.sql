-- MindGPT Razorpay Test Mode & Premium Subscription Schema
-- Compatible with Firebase Authentication UIDs (text user_id) & Supabase Row Level Security

-- 1. Plans Catalog Table
create table if not exists public.plans (
  id text primary key,
  name text not null,
  regular_price integer not null check (regular_price >= 0),
  introductory_price integer not null check (introductory_price >= 0),
  duration_days integer not null default 30 check (duration_days > 0),
  daily_message_limit integer not null default 25,
  daily_image_limit integer not null default 3,
  features jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Seed MindGPT Starter, Pro, and Elite Plans (prices stored in paise)
insert into public.plans (
  id, name, regular_price, introductory_price, duration_days, daily_message_limit, daily_image_limit, features, is_active
)
values
  (
    'starter',
    'MINDGPT STARTER',
    4900,
    100,
    30,
    120,
    15,
    '["120 AI chat messages per day", "15 AI image generations & edits per day", "Mind Turbo One fast streaming responses", "Private UID-isolated Image Library", "1-month manual pass · Automatic Renewal: OFF"]'::jsonb,
    true
  ),
  (
    'pro',
    'MINDGPT PRO',
    19900,
    100,
    30,
    400,
    50,
    '["400 AI chat messages per day", "50 AI image generations & edits per day", "Unlocks Mind Advanced Reasoning 4.0", "Full multilingual voice & search grounding access", "1-month manual pass · Automatic Renewal: OFF"]'::jsonb,
    true
  ),
  (
    'elite',
    'MINDGPT ELITE',
    29900,
    100,
    30,
    1500,
    200,
    '["1,500 AI chat messages per day", "200 AI image generations & edits per day", "Priority access to Mind Advanced Reasoning 4.0 & all features", "Full private gallery & studio capabilities", "1-month manual pass · Automatic Renewal: OFF"]'::jsonb,
    true
  )
on conflict (id) do update set
  name = excluded.name,
  regular_price = excluded.regular_price,
  introductory_price = excluded.introductory_price,
  duration_days = excluded.duration_days,
  daily_message_limit = excluded.daily_message_limit,
  daily_image_limit = excluded.daily_image_limit,
  features = excluded.features,
  is_active = excluded.is_active,
  updated_at = timezone('utc', now());

-- 2. Payments Ledger Table (Strictly UID-scoped & idempotent on order/payment IDs)
create table if not exists public.payments (
  id text primary key,
  user_id text not null,
  plan_id text not null references public.plans(id),
  razorpay_order_id text unique not null,
  razorpay_payment_id text unique,
  amount integer not null check (amount > 0),
  currency text not null default 'INR',
  price_type text not null check (price_type in ('introductory', 'standard', 'upgrade', 'renewal')),
  payment_status text not null check (payment_status in ('created', 'captured', 'verified', 'failed', 'cancelled')),
  failure_reason text,
  is_test_mode boolean not null default true,
  verified_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_payments_user_id on public.payments (user_id, created_at desc);
create index if not exists idx_payments_order_id on public.payments (razorpay_order_id);
create index if not exists idx_payments_payment_id on public.payments (razorpay_payment_id);

-- 3. Subscriptions Table (One active/latest subscription row per Firebase UID, manual non-renewing 1-month cycles)
create table if not exists public.subscriptions (
  id text primary key,
  user_id text unique not null,
  plan_id text not null references public.plans(id),
  status text not null check (status in ('active', 'expired', 'cancelled')),
  payment_id text,
  order_id text unique,
  auto_renew boolean not null default false,
  start_date timestamptz not null,
  expiry_date timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_subscriptions_user_status on public.subscriptions (user_id, status);
create index if not exists idx_subscriptions_expiry on public.subscriptions (expiry_date);

-- 4. Daily Usage Counters Table (Enforces tier chat & image limits server-side)
create table if not exists public.usage_counters (
  user_id text not null,
  date_key text not null,
  chat_messages_count integer not null default 0 check (chat_messages_count >= 0),
  images_generated_count integer not null default 0 check (images_generated_count >= 0),
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, date_key)
);

-- 5. Verified Razorpay Webhook Events (Replay & duplicate-event idempotency log)
create table if not exists public.webhook_events (
  event_id text primary key,
  event_type text not null,
  payment_id text,
  order_id text,
  processed_at timestamptz not null default timezone('utc', now())
);

-- Enable Row Level Security across all billing tables
alter table public.plans enable row level security;
alter table public.payments enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.webhook_events enable row level security;

-- Public read-only access to active plans; NO client writes allowed anywhere
drop policy if exists "Anyone can view active plans" on public.plans;
create policy "Anyone can view active plans"
  on public.plans for select
  using (is_active = true);

-- Owner-only read policies (writes happen exclusively via trusted backend service_role)
drop policy if exists "Users can view own payments" on public.payments;
create policy "Users can view own payments"
  on public.payments for select
  using ((auth.jwt() ->> 'sub') = user_id);

drop policy if exists "Users can view own subscription" on public.subscriptions;
create policy "Users can view own subscription"
  on public.subscriptions for select
  using ((auth.jwt() ->> 'sub') = user_id);

drop policy if exists "Users can view own usage counters" on public.usage_counters;
create policy "Users can view own usage counters"
  on public.usage_counters for select
  using ((auth.jwt() ->> 'sub') = user_id);
