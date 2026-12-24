-- Uploaded recordings (ADR-1043).

-- Raised under the lock on the account's row with every change that other
-- devices have to hear of, so that these numbers are committed in their order.
alter table accounts add column last_change bigint not null default 0;

create table recordings (
  key bigint generated always as identity primary key,
  account_id uuid not null references accounts on delete cascade,
  -- made by the app; unique only within the account, so that nobody learns of another's
  id uuid not null,
  created_at timestamptz not null default now(),
  -- Unix milliseconds and segments as the app sent them; null once deleted
  started_at bigint,
  ended_at bigint,
  segments jsonb,
  fixes integer not null,
  -- fixes and segments, which count towards the limit of the account
  size integer not null,
  -- null while pieces are missing
  change bigint,
  deleted boolean not null default false,
  unique (account_id, id),
  unique (account_id, change),
  check (num_nulls(started_at, ended_at, segments) = case when deleted then 3 else 0 end),
  check (not deleted or (change is not null and size = 0))
);
create index on recordings (created_at) where change is null;

-- Piece N has the fixes from N * 1000 on, one array per field.
create table recording_pieces (
  recording_key bigint not null references recordings on delete cascade,
  position integer not null,
  time bigint[] not null,
  lat float8[] not null,
  lon float8[] not null,
  accuracy float8[] not null,
  altitude float8[] not null,
  altitude_accuracy float8[] not null,
  speed float8[] not null,
  speed_accuracy float8[] not null,
  primary key (recording_key, position)
);
