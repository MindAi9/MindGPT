import { createClient, SupabaseClient, User, Session } from '@supabase/supabase-js';

// Retrieve Supabase credentials from Vite environment or localStorage override
const supabaseUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  (typeof window !== 'undefined' && (window as any).__SUPABASE_URL__) ||
  '';

const supabaseAnonKey =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
  (typeof window !== 'undefined' && (window as any).__SUPABASE_ANON_KEY__) ||
  '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl !== 'https://your-project.supabase.co' &&
    !supabaseUrl.includes('placeholder')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface AuthState {
  user: User | null;
  session: Session | null;
  isConfigured: boolean;
  configError?: string;
}

export async function getInitialAuthState(): Promise<AuthState> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      user: null,
      session: null,
      isConfigured: false,
      configError:
        'Supabase project credentials not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment.',
    };
  }

  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return {
      user: data.session?.user || null,
      session: data.session,
      isConfigured: true,
    };
  } catch (err: any) {
    return {
      user: null,
      session: null,
      isConfigured: true,
      configError: err.message,
    };
  }
}

export async function signUpWithEmail(email: string, password: string) {
  if (!supabase) {
    throw new Error('Supabase project credentials not found. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signInWithEmail(email: string, password: string) {
  if (!supabase) {
    throw new Error('Supabase project credentials not found. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function resetPasswordForEmail(email: string) {
  if (!supabase) {
    throw new Error('Supabase project credentials not found. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined,
  });
  if (error) throw error;
  return data;
}

// Supabase SQL Schema and Row Level Security for MindGPT
export const SUPABASE_RLS_SCHEMA_SQL = `-- MindGPT Supabase Database Schema & Row Level Security (RLS)
-- See full migration file in supabase/migrations/001_mindgpt_subscriptions.sql
-- Run this in your Supabase SQL Editor for project "MindGPT"

-- 1. Plans Catalog Table
create table if not exists public.plans (
  id text primary key,
  name text not null,
  regular_price integer not null,
  introductory_price integer not null,
  duration_days integer not null default 30,
  daily_message_limit integer not null default 25,
  daily_image_limit integer not null default 3,
  features jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 2. Payments Ledger (Firebase UID scoped via user_id text)
create table if not exists public.payments (
  id text primary key,
  user_id text not null,
  plan_id text not null references public.plans(id),
  razorpay_order_id text unique not null,
  razorpay_payment_id text unique,
  amount integer not null,
  currency text not null default 'INR',
  price_type text not null,
  payment_status text not null,
  failure_reason text,
  is_test_mode boolean not null default true,
  verified_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

-- 3. Subscriptions (1-month manual non-renewing pass, auto_renew = false)
create table if not exists public.subscriptions (
  id text primary key,
  user_id text unique not null,
  plan_id text not null references public.plans(id),
  status text not null,
  payment_id text,
  order_id text unique,
  auto_renew boolean not null default false,
  start_date timestamptz not null,
  expiry_date timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 4. Daily Usage Counters & Webhook Replay Log
create table if not exists public.usage_counters (
  user_id text not null,
  date_key text not null,
  chat_messages_count integer not null default 0,
  images_generated_count integer not null default 0,
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, date_key)
);

create table if not exists public.webhook_events (
  event_id text primary key,
  event_type text not null,
  payment_id text,
  order_id text,
  processed_at timestamptz not null default timezone('utc', now())
);

alter table public.plans enable row level security;
alter table public.payments enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.webhook_events enable row level security;

create policy "Anyone can view active plans"
  on public.plans for select using (is_active = true);

create policy "Users can view own payments"
  on public.payments for select using ((auth.jwt() ->> 'sub') = user_id);

create policy "Users can view own subscription"
  on public.subscriptions for select using ((auth.jwt() ->> 'sub') = user_id);

create policy "Users can view own usage counters"
  on public.usage_counters for select using ((auth.jwt() ->> 'sub') = user_id);
`;
