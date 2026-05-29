-- Net Worth Tracker — Supabase schema.
-- Run this once in your Supabase project: SQL Editor → paste → Run.
--
-- Security model: every table has Row Level Security ENABLED with NO public
-- policies. That means the anon/public API key can read NOTHING. All access
-- goes through the Next.js server using the SERVICE ROLE key (which bypasses
-- RLS) and is gated by the app's own password auth. Never ship the service
-- role key to the browser, and never add permissive anon policies here.

create table if not exists accounts (
  id                text primary key,
  name              text not null,
  kind              text not null check (kind in ('asset','debt')),
  balance           double precision not null default 0,
  apr               double precision not null default 0,
  category          text,
  source            text not null default 'manual'
    check (source in ('manual','plaid','hardcoded')),
  rate_type         text check (rate_type in ('fixed','variable') or rate_type is null),
  -- Plaid linkage. These are internal Plaid identifiers, never exposed publicly.
  plaid_item_id     text,
  plaid_account_id  text,
  institution       text,
  last_synced_at    timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists accounts_plaid_item_idx on accounts (plaid_item_id)
  where plaid_item_id is not null;

create table if not exists transactions (
  id                   text primary key,
  date                 date not null,
  -- Reference the owning account. ON DELETE CASCADE means unlinking a Plaid
  -- institution (which removes its accounts) also drops its transactions,
  -- matching the old "writeVault wipes everything" semantics.
  account_id           text not null references accounts(id) on delete cascade,
  amount               double precision not null,
  description          text not null default '',
  category             text,
  source               text not null default 'manual'
    check (source in ('manual','plaid')),
  plaid_transaction_id text unique,
  pending              boolean,
  created_at           timestamptz not null default now()
);
create index if not exists transactions_date_idx on transactions (date desc);
create index if not exists transactions_account_idx on transactions (account_id);

create table if not exists snapshots (
  date     date primary key,
  balances jsonb not null default '{}'::jsonb
);

create table if not exists plaid_items (
  item_id          text primary key,
  institution_id   text,
  institution_name text not null default 'Unknown',
  account_ids      jsonb not null default '[]'::jsonb,
  linked_at        timestamptz,
  last_synced_at   timestamptz,
  sync_cursor      text,
  -- SECRET. Long-lived Plaid access token. Never selected into the Vault that
  -- the app returns to the client; read only by the server when calling Plaid.
  access_token     text
);

create table if not exists app_meta (
  id              integer primary key default 1,
  last_accrued_at timestamptz not null default now(),
  constraint app_meta_singleton check (id = 1)
);

-- Lock everything down to the service role only.
alter table accounts     enable row level security;
alter table transactions enable row level security;
alter table snapshots    enable row level security;
alter table plaid_items  enable row level security;
alter table app_meta     enable row level security;
