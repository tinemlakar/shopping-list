-- Supershop / ultimate shopping list v1
-- Run in Supabase SQL editor or with the Supabase CLI.
-- Auth: enable Email provider and magic links in Supabase Auth settings.

create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Europe/Ljubljana',
  locale text not null default 'sl',
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.household_invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  email text not null,
  token_hash text not null unique,
  invited_by uuid references public.profiles(id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  display_name text not null,
  normalized_name text not null,
  aliases text[] not null default '{}',
  created_by uuid references public.profiles(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (household_id, normalized_name)
);

create table if not exists public.canonical_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  display_name text not null,
  normalized_name text not null,
  aliases text[] not null default '{}',
  category text not null default 'Ostalo',
  default_quantity numeric not null default 1 check (default_quantity >= 0),
  default_unit text not null default 'kos',
  preferred_store_id uuid references public.stores(id) on delete set null,
  is_recurring boolean not null default false,
  running_low_state text not null default 'none' check (running_low_state in ('none', 'running_low', 'out_now')),
  running_low_since timestamptz,
  created_by uuid references public.profiles(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (household_id, normalized_name)
);

create table if not exists public.item_fallback_stores (
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid not null references public.canonical_items(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  primary key (item_id, store_id)
);

create table if not exists public.list_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid references public.canonical_items(id) on delete set null,
  original_text text not null,
  display_name text not null,
  quantity numeric not null default 1 check (quantity >= 0),
  unit text not null default 'kos',
  preferred_store_id uuid references public.stores(id) on delete set null,
  note text not null default '',
  urgent boolean not null default false,
  status text not null default 'active' check (status in ('active', 'bought', 'removed')),
  last_outcome text check (last_outcome in ('bought', 'unavailable', 'skipped')),
  last_outcome_at timestamptz,
  added_by uuid references public.profiles(id),
  added_via text not null default 'app' check (added_via in ('app', 'mcp_agent', 'suggestion', 'repeat_day', 'seed')),
  agent_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.list_entry_fallback_stores (
  household_id uuid not null references public.households(id) on delete cascade,
  entry_id uuid not null references public.list_entries(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  primary key (entry_id, store_id)
);

create table if not exists public.purchase_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid references public.canonical_items(id) on delete set null,
  list_entry_id uuid references public.list_entries(id) on delete set null,
  display_name text not null,
  store_id uuid references public.stores(id) on delete set null,
  store_name text not null default 'Brez trgovine',
  quantity numeric not null default 1 check (quantity >= 0),
  unit text not null default 'kos',
  buyer_user_id uuid references public.profiles(id),
  buyer_name text not null,
  purchased_at timestamptz not null default now(),
  calendar_day date not null,
  source text not null default 'app' check (source in ('app', 'mcp_agent', 'receipt', 'seed')),
  unit_price numeric,
  total_price numeric,
  discount numeric,
  currency text,
  receipt_id text,
  match_confidence numeric check (match_confidence is null or (match_confidence >= 0 and match_confidence <= 1)),
  created_at timestamptz not null default now()
);

create table if not exists public.agent_connections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  client_description text,
  token_hash text not null unique,
  permission text not null default 'manage_except_delete' check (permission = 'manage_except_delete'),
  created_by uuid references public.profiles(id),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid references public.canonical_items(id) on delete set null,
  display_name text not null,
  quantity numeric not null default 1 check (quantity >= 0),
  unit text not null default 'kos',
  store_id uuid references public.stores(id) on delete set null,
  reason text not null,
  confidence numeric not null default 0.5 check (confidence >= 0 and confidence <= 1),
  source_agent text not null,
  source_agent_id uuid references public.agent_connections(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'edited_accepted', 'snoozed', 'rejected', 'expired')),
  snoozed_until timestamptz,
  decision_by uuid references public.profiles(id),
  decision_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.cleanup_proposals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  kind text not null check (kind in ('item', 'store')),
  source_id uuid not null,
  target_id uuid not null,
  source_name text not null,
  target_name text not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'merged', 'kept_separate', 'dismissed')),
  proposed_by_agent text,
  decision_by uuid references public.profiles(id),
  decision_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  actor_type text not null check (actor_type in ('user', 'agent')),
  actor_user_id uuid references public.profiles(id),
  actor_agent_id uuid references public.agent_connections(id) on delete set null,
  actor_name text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  undo_of uuid references public.audit_events(id),
  created_at timestamptz not null default now()
);

create index if not exists stores_household_idx on public.stores (household_id, normalized_name);
create index if not exists items_household_idx on public.canonical_items (household_id, normalized_name);
create index if not exists items_running_low_idx on public.canonical_items (household_id, running_low_state) where running_low_state <> 'none';
create index if not exists entries_household_status_idx on public.list_entries (household_id, status, urgent desc, created_at);
create index if not exists entries_store_idx on public.list_entries (household_id, preferred_store_id, status);
create index if not exists purchases_household_day_idx on public.purchase_events (household_id, calendar_day desc, purchased_at desc);
create index if not exists purchases_item_idx on public.purchase_events (household_id, item_id, purchased_at desc);
create index if not exists suggestions_household_status_idx on public.suggestions (household_id, status, created_at desc);
create index if not exists cleanup_household_status_idx on public.cleanup_proposals (household_id, status, created_at desc);
create index if not exists audit_household_created_idx on public.audit_events (household_id, created_at desc);

create or replace function public.is_household_member(target_household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where household_id = target_household and user_id = auth.uid()
  );
$$;

create or replace function public.is_household_owner(target_household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where household_id = target_household and user_id = auth.uid() and role = 'owner'
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.households enable row level security;
alter table public.profiles enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invitations enable row level security;
alter table public.stores enable row level security;
alter table public.canonical_items enable row level security;
alter table public.item_fallback_stores enable row level security;
alter table public.list_entries enable row level security;
alter table public.list_entry_fallback_stores enable row level security;
alter table public.purchase_events enable row level security;
alter table public.agent_connections enable row level security;
alter table public.suggestions enable row level security;
alter table public.cleanup_proposals enable row level security;
alter table public.audit_events enable row level security;

-- Profiles: users manage their own profile; household members can read names in shared households.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or exists (
    select 1 from public.household_members mine
    join public.household_members theirs on theirs.household_id = mine.household_id
    where mine.user_id = auth.uid() and theirs.user_id = profiles.id
  )
);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert with check (id = auth.uid());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Households: members read; authenticated user can create; owners update.
drop policy if exists households_select_member on public.households;
create policy households_select_member on public.households for select using (public.is_household_member(id));
drop policy if exists households_insert_authenticated on public.households;
create policy households_insert_authenticated on public.households for insert with check (auth.uid() is not null);
drop policy if exists households_update_owner on public.households;
create policy households_update_owner on public.households for update using (public.is_household_owner(id)) with check (public.is_household_owner(id));

drop policy if exists members_select_member on public.household_members;
create policy members_select_member on public.household_members for select using (public.is_household_member(household_id));
drop policy if exists members_insert_owner_or_self on public.household_members;
create policy members_insert_owner_or_self on public.household_members for insert with check (
  public.is_household_owner(household_id) or (user_id = auth.uid() and role = 'owner')
);
drop policy if exists members_update_owner on public.household_members;
create policy members_update_owner on public.household_members for update using (public.is_household_owner(household_id)) with check (public.is_household_owner(household_id));
drop policy if exists members_delete_owner on public.household_members;
create policy members_delete_owner on public.household_members for delete using (public.is_household_owner(household_id));

drop policy if exists invitations_owner_all on public.household_invitations;
create policy invitations_owner_all on public.household_invitations for all
  using (public.is_household_owner(household_id))
  with check (public.is_household_owner(household_id));

-- Normal household data: equal members can select/insert/update.
-- No general delete policy: removal is status/archive based, matching manage-except-delete.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'stores', 'canonical_items', 'item_fallback_stores', 'list_entries',
    'list_entry_fallback_stores', 'purchase_events', 'suggestions', 'cleanup_proposals', 'audit_events'
  ] loop
    execute format('drop policy if exists %I_select_member on public.%I', table_name, table_name);
    execute format('create policy %I_select_member on public.%I for select using (public.is_household_member(household_id))', table_name, table_name);
    execute format('drop policy if exists %I_insert_member on public.%I', table_name, table_name);
    execute format('create policy %I_insert_member on public.%I for insert with check (public.is_household_member(household_id))', table_name, table_name);
    execute format('drop policy if exists %I_update_member on public.%I', table_name, table_name);
    execute format('create policy %I_update_member on public.%I for update using (public.is_household_member(household_id)) with check (public.is_household_member(household_id))', table_name, table_name);
  end loop;
end $$;

-- Fallback link replacement needs delete for the join rows only; canonical data remains undeletable by members.
drop policy if exists item_fallback_stores_delete_member on public.item_fallback_stores;
create policy item_fallback_stores_delete_member on public.item_fallback_stores for delete using (public.is_household_member(household_id));
drop policy if exists list_entry_fallback_stores_delete_member on public.list_entry_fallback_stores;
create policy list_entry_fallback_stores_delete_member on public.list_entry_fallback_stores for delete using (public.is_household_member(household_id));

-- Agent credentials are owner-administered. The MCP server uses service role and scopes every query by household.
drop policy if exists agent_connections_owner_all on public.agent_connections;
create policy agent_connections_owner_all on public.agent_connections for all
  using (public.is_household_owner(household_id))
  with check (public.is_household_owner(household_id));
