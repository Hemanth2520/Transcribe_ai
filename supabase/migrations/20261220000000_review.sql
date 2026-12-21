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
create or replace function public.cs_allow(bucket_id text, ceiling int) returns boolean
language plpgsql security invoker set search_path='' as $$
declare n int;
begin
 insert into public.cs_limits as l values(bucket_id,1,now()+interval '10 minutes')
 on conflict(bucket) do update set hits=case when l.resets<=now() then 1 else l.hits+1 end,
 resets=case when l.resets<=now() then now()+interval '10 minutes' else l.resets end
 returning hits into n;
 return n<=ceiling;
end $$;
revoke execute on function public.cs_allow from public,anon,authenticated;
grant execute on function public.cs_allow to service_role;

create or replace function public.cs_page(opts jsonb) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(row_to_json(p)),'[]'::jsonb) from (
 select c.id,c.created,c.title,c.client,c.provider,c.starred,c.status,u.name agent,c.result->'duration' duration
 from public.cs_calls c join public.cs_users u on u.id=c.owner
 where ((opts->>'owner') is null or c.owner=(opts->>'owner')::uuid)
 and ((opts->>'status') is null or c.status=opts->>'status')
 and (not (opts->>'star')::boolean or c.starred)
 and ((opts->>'since') is null or c.created>=to_timestamp((opts->>'since')::double precision/1000))
 and ((opts->>'before') is null or c.created<to_timestamp((opts->>'before')::double precision/1000))
 and (coalesce(opts->>'term','')='' or strpos(lower(concat_ws(' ',c.id,c.title,c.client,u.name,c.result->>'turns')),lower(opts->>'term'))>0)
 order by case when (opts->>'ascending')::boolean then c.created end asc,c.created desc,c.id desc
 limit 21 offset greatest(0,(opts->>'skip')::int)
 ) p
$$;
revoke execute on function public.cs_page from public,anon,authenticated;
grant execute on function public.cs_page to service_role;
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
