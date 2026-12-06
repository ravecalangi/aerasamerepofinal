-- AERA Reseller Tier System
-- Phase 1: Add tier, reseller code, and monthly quota tracking
-- Run once in Supabase SQL Editor. Safe to re-run (all additive).

-- ─────────────────────────────────────────────
-- 1. Add tier + reseller_code to profiles
-- ─────────────────────────────────────────────

alter table public.profiles
  add column if not exists tier text
    check (tier in ('tier1', 'tier2', 'tier3'))
    default null;

alter table public.profiles
  add column if not exists reseller_code text
    unique
    default null;

-- ─────────────────────────────────────────────
-- 2. Add monthly tracking to reseller_balances
-- ─────────────────────────────────────────────

alter table public.reseller_balances
  add column if not exists monthly_spent numeric(12,2) not null default 0
    check (monthly_spent >= 0);

alter table public.reseller_balances
  add column if not exists monthly_reset_date date not null
    default date_trunc('month', now())::date;

-- ─────────────────────────────────────────────
-- 3. Allow 'reseller' as a source in discount_codes
-- ─────────────────────────────────────────────

-- Drop the existing source check constraint (if any) and re-add with 'reseller'
alter table public.discount_codes
  drop constraint if exists discount_codes_source_check;

alter table public.discount_codes
  add constraint discount_codes_source_check
    check (source in ('newsletter', 'affiliate', 'manual', 'reseller'));

-- Add reseller_id FK to discount_codes so we can link a code to a reseller
alter table public.discount_codes
  add column if not exists reseller_id uuid
    references public.profiles(id)
    on delete set null
    default null;

-- Index for fast lookup by reseller
create index if not exists discount_codes_reseller_id_idx
  on public.discount_codes(reseller_id);

-- ─────────────────────────────────────────────
-- 4. Helper function: get monthly quota from tier
-- ─────────────────────────────────────────────

create or replace function public.tier_monthly_quota(p_tier text)
returns numeric language sql immutable as $$
  select case p_tier
    when 'tier1' then 6000.00
    when 'tier2' then 20000.00
    when 'tier3' then 30000.00
    else 0.00
  end;
$$;

-- ─────────────────────────────────────────────
-- 5. Helper function: get tier discount % 
-- ─────────────────────────────────────────────

create or replace function public.tier_discount_pct(p_tier text)
returns numeric language sql immutable as $$
  select case p_tier
    when 'tier1' then 15.0
    when 'tier2' then 20.0
    when 'tier3' then 30.0
    else 0.0
  end;
$$;

-- ─────────────────────────────────────────────
-- 6. Reset monthly_spent every 1st of the month
--    (Supabase cron via pg_cron if available,
--     otherwise admin can call admin-reset-monthly-spent)
-- ─────────────────────────────────────────────

-- Only runs if pg_cron extension is enabled in your Supabase project
-- (available on Pro plan). Safe to skip if not available.
do $$
begin
  if exists (
    select 1 from pg_extension where extname = 'pg_cron'
  ) then
    perform cron.schedule(
      'reset-reseller-monthly-spent',
      '0 0 1 * *',
      $cron$
        update public.reseller_balances
        set
          monthly_spent = 0,
          monthly_reset_date = date_trunc('month', now())::date,
          updated_at = now()
        where monthly_reset_date < date_trunc('month', now())::date;
      $cron$
    );
  end if;
end;
$$;

-- ─────────────────────────────────────────────
-- 7. RLS: resellers can read their own code
-- ─────────────────────────────────────────────

-- profiles RLS already allows reseller to read own row (from phase2 migration)
-- No new policies needed — reseller_code is part of profiles row.
