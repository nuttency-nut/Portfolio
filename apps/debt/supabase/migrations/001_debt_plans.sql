begin;

create table if not exists public.debt_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint debt_plan_shape check (data is null or coalesce(jsonb_typeof(data) = 'object' and data->>'version' = '1', false))
);

alter table public.debt_plans enable row level security;
grant usage on schema public to authenticated;
revoke all on public.debt_plans from anon;
revoke all on public.debt_plans from authenticated;
grant select, insert, update on public.debt_plans to authenticated;

drop policy if exists debt_select_own on public.debt_plans;
create policy debt_select_own on public.debt_plans for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists debt_insert_own on public.debt_plans;
create policy debt_insert_own on public.debt_plans for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists debt_update_own on public.debt_plans;
create policy debt_update_own on public.debt_plans for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create or replace function public.debt_plan_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then new.revision := 1;
  else new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.debt_plan_revision() from public, anon, authenticated;
drop trigger if exists debt_plan_revision on public.debt_plans;
create trigger debt_plan_revision before insert or update on public.debt_plans
  for each row execute function public.debt_plan_revision();

commit;
