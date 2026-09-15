-- node_has_riders(node_id) — boolean only, per supabase/README.md ("returns
-- boolean / count only"). Used internally by create_order() and available
-- for the client to re-check before showing "Confirm pickup" if it wants to.
create or replace function public.node_has_riders(p_node_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.node_riders
    where node_id = p_node_id
      and clocked_out_at is null
  )
$$;

revoke all on function public.node_has_riders(uuid) from public;
grant execute on function public.node_has_riders(uuid) to authenticated;
