-- Per-user rate limit for the places-proxy `navigation-route` action.
--
-- That action requests Compute Routes with steps, which bills at a higher
-- tier than plain directions, and the rider app re-calls it on every
-- reroute. This caps how many calls one user can make per window so an app
-- bug or a rider stuck "off route" can't run up the Google bill.
--
-- Only the places-proxy edge function (service_role) touches this: RLS is
-- on with no policies, and the function is not executable by anon or
-- authenticated.
create table if not exists public.nav_route_calls (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  called_at timestamptz not null default now()
);

create index if not exists nav_route_calls_user_time_idx
  on public.nav_route_calls (user_id, called_at desc);

alter table public.nav_route_calls enable row level security;

-- Returns true and records the call if the user is under p_limit calls in
-- the last p_window; returns false (recording nothing) otherwise. Old rows
-- for the user are pruned on the way through, so there's no cron to run.
create or replace function public.consume_nav_route_quota(
  p_user_id uuid,
  p_limit int default 40,
  p_window interval default interval '1 hour'
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_calls int;
begin
  delete from public.nav_route_calls
   where user_id = p_user_id
     and called_at < now() - greatest(p_window, interval '1 day');

  select count(*) into recent_calls
    from public.nav_route_calls
   where user_id = p_user_id
     and called_at > now() - p_window;

  if recent_calls >= p_limit then
    return false;
  end if;

  insert into public.nav_route_calls (user_id) values (p_user_id);
  return true;
end;
$$;

revoke all on function public.consume_nav_route_quota(uuid, int, interval)
  from public, anon, authenticated;
grant execute on function public.consume_nav_route_quota(uuid, int, interval)
  to service_role;
