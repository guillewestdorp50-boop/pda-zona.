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


-- Atomic account + session creation (matches the D1 batch behavior).
create or replace function public.nexo_register_user_session(
  p_id uuid,
  p_email text,
  p_password_salt text,
  p_password_hash text,
  p_encryption_salt text,
  p_created_at bigint,
  p_token_hash text,
  p_expires_at bigint,
  p_session_created_at bigint
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.nexo_users
    (id,email,password_salt,password_hash,encryption_salt,created_at)
  values
    (p_id,lower(p_email),p_password_salt,p_password_hash,p_encryption_salt,p_created_at);

  insert into public.nexo_sessions
    (token_hash,user_id,expires_at,created_at)
  values
    (p_token_hash,p_id,p_expires_at,p_session_created_at);
end;
$$;

-- Revision-safe upsert. Equal revision with different content is a conflict;
-- older revisions never overwrite newer documents.
create or replace function public.nexo_upsert_sync_document(
  p_user_id uuid,
  p_document_key text,
  p_iv text,
  p_ciphertext text,
  p_revision bigint,
  p_updated_at bigint
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  wrote_row boolean;
  current_row public.nexo_sync_documents%rowtype;
begin
  -- Atomic upsert avoids races when two devices create the same document at once.
  with upserted as (
    insert into public.nexo_sync_documents
      (user_id,document_key,iv,ciphertext,revision,updated_at)
    values
      (p_user_id,p_document_key,p_iv,p_ciphertext,p_revision,p_updated_at)
    on conflict (user_id,document_key) do update
      set iv=excluded.iv,
          ciphertext=excluded.ciphertext,
          revision=excluded.revision,
          updated_at=excluded.updated_at
      where public.nexo_sync_documents.revision < excluded.revision
    returning 1
  )
  select exists(select 1 from upserted) into wrote_row;

  if wrote_row then
    return 'saved';
  end if;

  select * into current_row
  from public.nexo_sync_documents
  where user_id=p_user_id and document_key=p_document_key;

  if found and current_row.revision=p_revision
     and current_row.iv=p_iv and current_row.ciphertext=p_ciphertext then
    return 'saved';
  end if;

  return 'conflict';
end;
$$;

revoke all on function public.nexo_register_user_session(uuid,text,text,text,text,bigint,text,bigint,bigint) from public, anon, authenticated;
revoke all on function public.nexo_upsert_sync_document(uuid,text,text,text,bigint,bigint) from public, anon, authenticated;
grant execute on function public.nexo_register_user_session(uuid,text,text,text,text,bigint,text,bigint,bigint) to service_role;
grant execute on function public.nexo_upsert_sync_document(uuid,text,text,text,bigint,bigint) to service_role;

-- Explicit server-side privileges for the Edge Function's service-role client.
grant all on public.nexo_users to service_role;
grant all on public.nexo_sessions to service_role;
grant all on public.nexo_sync_documents to service_role;
grant all on public.nexo_simulation_devices to service_role;


-- Audio from NEXO backups is local IndexedDB data, not part of the three
-- encrypted sync documents. Store only client-encrypted audio in a private bucket.
create table if not exists public.nexo_audio_messages (
  user_id uuid not null references public.nexo_users(id) on delete cascade,
  audio_id text not null,
  storage_path text not null unique,
  iv text not null,
  mime_type text not null,
  ciphertext_size bigint not null,
  ciphertext_sha256 text not null,
  saved_at bigint not null,
  uploaded_at bigint not null,
  primary key (user_id, audio_id),
  constraint nexo_audio_id_format check (audio_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  constraint nexo_audio_iv_format check (iv ~ '^[A-Za-z0-9_-]{16,40}$'),
  constraint nexo_audio_mime_allowed check (mime_type in (
    'audio/webm','audio/mp4','audio/ogg','audio/wav','audio/mpeg',
    'audio/aac','audio/3gpp','audio/mp3','application/octet-stream'
  )),
  constraint nexo_audio_ciphertext_size check (ciphertext_size between 17 and 26214400),
  constraint nexo_audio_cipher_hash check (ciphertext_sha256 ~ '^[a-f0-9]{64});

create index if not exists nexo_audio_user_saved_idx
  on public.nexo_audio_messages(user_id, saved_at desc);

alter table public.nexo_audio_messages enable row level security;
revoke all on public.nexo_audio_messages from anon, authenticated;
grant all on public.nexo_audio_messages to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values (
  'nexo-audio',
  'nexo-audio',
  false,
  26214400,
  array['application/octet-stream']
)
on conflict (id) do update set
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;
)
);

create index if not exists nexo_audio_user_saved_idx
  on public.nexo_audio_messages(user_id, saved_at desc);

alter table public.nexo_audio_messages enable row level security;
revoke all on public.nexo_audio_messages from anon, authenticated;
grant all on public.nexo_audio_messages to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values (
  'nexo-audio',
  'nexo-audio',
  false,
  26214400,
  array['application/octet-stream']
)
on conflict (id) do update set
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;
