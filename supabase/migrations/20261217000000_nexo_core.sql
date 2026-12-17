-- NEXO core schema for the Supabase migration.
-- Compatibility rules:
-- * Preserve the existing UUID user IDs.
-- * Preserve password PBKDF2 salts/hashes and encryption_salt byte-for-byte.
-- * Preserve session token SHA-256 hashes and millisecond epoch timestamps.
-- * Keep sync payloads opaque: clients encrypt/decrypt; server never decrypts them.

create table if not exists public.nexo_users (
  id uuid primary key,
  email text not null,
  password_salt text not null,
  password_hash text not null,
  encryption_salt text not null,
  created_at bigint not null,
  constraint nexo_users_email_format check (length(email) between 3 and 254),
  constraint nexo_users_password_salt_nonempty check (length(password_salt) > 0),
  constraint nexo_users_password_hash_nonempty check (length(password_hash) > 0),
  constraint nexo_users_encryption_salt_nonempty check (length(encryption_salt) > 0)
);

create unique index if not exists nexo_users_email_lower_uq
  on public.nexo_users (lower(email));

create table if not exists public.nexo_sessions (
  token_hash text primary key,
  user_id uuid not null references public.nexo_users(id) on delete cascade,
  expires_at bigint not null,
  created_at bigint not null,
  constraint nexo_sessions_hash_format check (token_hash ~ '^[A-Za-z0-9_-]{32,64}$')
);

create index if not exists nexo_sessions_user_idx
  on public.nexo_sessions(user_id);
create index if not exists nexo_sessions_expiry_idx
  on public.nexo_sessions(expires_at);

create table if not exists public.nexo_sync_documents (
  user_id uuid not null references public.nexo_users(id) on delete cascade,
  document_key text not null,
  iv text not null,
  ciphertext text not null,
  revision bigint not null,
  updated_at bigint not null,
  primary key (user_id, document_key),
  constraint nexo_sync_key_format check (
    document_key ~ '^(memory|encyclopedia|settings|audio:[A-Za-z0-9_-]{1,100})$'
  ),
  constraint nexo_sync_iv_format check (iv ~ '^[A-Za-z0-9_-]{16,40}$'),
  constraint nexo_sync_ciphertext_size check (length(ciphertext) between 20 and 1400000),
  constraint nexo_sync_revision_positive check (revision >= 1)
);

create index if not exists nexo_sync_documents_updated_idx
  on public.nexo_sync_documents(user_id, updated_at desc);

-- The current worker keeps the simulacro allow-list in code. Move it to a
-- server-only table so the Edge Function can preserve the exact authorization.
create table if not exists public.nexo_simulation_devices (
  install_id uuid primary key,
  created_at bigint not null default ((extract(epoch from clock_timestamp()) * 1000)::bigint)
);

insert into public.nexo_simulation_devices (install_id)
values ('90bae7b3-afe1-4787-b8ce-893754fe2f63')
on conflict (install_id) do nothing;

-- No client-side direct access. Edge Functions use the server-side service role
-- after validating the existing NEXO bearer token and ownership.
alter table public.nexo_users enable row level security;
alter table public.nexo_sessions enable row level security;
alter table public.nexo_sync_documents enable row level security;
alter table public.nexo_simulation_devices enable row level security;

revoke all on public.nexo_users from anon, authenticated;
revoke all on public.nexo_sessions from anon, authenticated;
revoke all on public.nexo_sync_documents from anon, authenticated;
revoke all on public.nexo_simulation_devices from anon, authenticated;
