create table accounts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- Whatever belongs to an account refers to it with "on delete cascade" (ADR-1014).
create table identities (
  provider text not null,
  subject text not null,
  account_id uuid not null references accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (provider, subject),
  unique (account_id, provider)
);

create table sessions (
  token_hash bytea primary key,
  account_id uuid not null references accounts on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on sessions (account_id);
create index on sessions (expires_at);

-- One sign-in or linking attempt. key_hash is the hash of the one secret that
-- takes it to the next step, so each of them works once.
create table sign_in_flows (
  key_hash bytea primary key,
  step text not null default 'created'
    check (step in ('created', 'at_provider', 'exchanging', 'returned')),
  provider text not null,
  redirect_uri text not null,
  app_state text not null,
  app_challenge text not null,
  -- the account to link to; null when signing in
  account_id uuid references accounts on delete cascade,
  browser_hash bytea,
  nonce text,
  code_verifier text,
  subject text,
  expires_at timestamptz not null
);
create index on sign_in_flows (account_id);
create index on sign_in_flows (expires_at);
