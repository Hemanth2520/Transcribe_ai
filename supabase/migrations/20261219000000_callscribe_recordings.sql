create table public.callscribe_recordings (
  bucket text not null,
  filename text not null,
  size_bytes integer check (size_bytes between 1 and 24000000),
  received_at timestamptz not null default now(),
  imported_at timestamptz,
  status text generated always as (case when imported_at is null then 'pending' else 'imported' end) stored,
  primary key (bucket, filename)
);
alter table public.callscribe_recordings enable row level security;
revoke all on public.callscribe_recordings from public, anon, authenticated;
grant select, insert, update on public.callscribe_recordings to service_role;
