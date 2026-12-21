create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
create table public.cs_users (
 id uuid primary key default gen_random_uuid(), login text unique not null, name text not null,
 admin boolean not null default false, password text, salt text not null,
 failures integer not null default 0, until_at timestamptz,
 device text unique, last_seen timestamptz, last_upload timestamptz
);
create table public.cs_sessions (digest text primary key, uid uuid not null references public.cs_users on delete cascade, expires timestamptz not null default now()+interval '12 hours');
create index on public.cs_sessions(uid);
create table public.cs_uploads (digest text primary key, uid uuid not null references public.cs_users on delete cascade, title text not null, client text, expires timestamptz not null default now()+interval '10 minutes');
create index on public.cs_uploads(uid);
create table public.cs_calls (
 id text primary key, owner uuid not null references public.cs_users, title text not null, client text,
 created timestamptz not null default now(), starred boolean not null default false, mime text not null, path text not null unique,
 status text not null default 'Queued' check(status in ('Queued','Processing','Ready','Failed')), error text, result jsonb, provider text default 'deepgram',
 ticket uuid not null default gen_random_uuid(), dispatched timestamptz, attempts integer not null default 0
);
create index on public.cs_calls(owner,created desc);
create index on public.cs_calls(status,dispatched);
do $$ declare t text; begin
foreach t in array array['cs_calls','cs_users','cs_sessions','cs_uploads'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to service_role',t);
end loop;end $$;
create table if not exists public.cs_settings(
 singleton boolean primary key default true check(singleton),
 dispatch_url text not null check(dispatch_url ~ '^https://[a-zA-Z0-9.-]+/cloud/process$'),
 dispatch_secret text not null check(length(dispatch_secret)>=32)
);
create table if not exists public.cs_limits(bucket text primary key, hits int not null, resets timestamptz not null);
alter table public.cs_settings enable row level security;
alter table public.cs_limits enable row level security;
revoke all on public.cs_settings,public.cs_limits from public,anon,authenticated;
grant select on public.cs_settings to service_role;
grant select,insert,delete,update on public.cs_limits to service_role;
create or replace function public.cs_dispatch() returns void language plpgsql security invoker set search_path='' as $$
declare job record; cfg public.cs_settings%rowtype;
begin
 delete from public.cs_limits where resets<=now();
 select * into cfg from public.cs_settings where singleton;
 if not found then return; end if;
 update public.cs_calls set status='Failed',error='Worker timed out. Retry this call.' where status in ('Queued','Processing') and dispatched < now()-interval '6 minutes' and (status='Processing' or attempts>=3);
 for job in update public.cs_calls set dispatched=now(),attempts=attempts+1,ticket=gen_random_uuid()
 where id in (select id from public.cs_calls where status='Queued' and attempts<3 and (dispatched is null or dispatched < now()-interval '2 minutes') order by created limit 5 for update skip locked)
 returning id,ticket loop
 perform net.http_post(url:=cfg.dispatch_url,headers:=jsonb_build_object('Content-Type','application/json','X-Dispatch-Secret',cfg.dispatch_secret),body:=jsonb_build_object('id',job.id,'ticket',job.ticket),timeout_milliseconds:=15000);
 end loop;
 delete from public.cs_sessions where expires<now();
 delete from public.cs_uploads where expires<now();
end $$;
revoke execute on function public.cs_dispatch() from public,anon,authenticated;
grant execute on function public.cs_dispatch() to service_role;
select cron.schedule('callscribe-dispatch','* * * * *','select public.cs_dispatch()');
