begin;

create table public.pitchside_assist_usage (
 user_id uuid references auth.users(id) on delete cascade,
 usage_day date not null,
 requests integer not null,
 primary key (user_id, usage_day)
);
alter table public.pitchside_assist_usage enable row level security;
revoke all on public.pitchside_assist_usage from public, anon, authenticated;

create function public.reserve_pitchside_assist(p_tournament uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 requester uuid := auth.uid();
 today date := (now() at time zone 'UTC')::date;
begin
 if requester is null or not public.can_score(p_tournament) then
  raise exception 'Scorer access required' using errcode='42501';
 end if;
 delete from public.pitchside_assist_usage where user_id=requester and usage_day<today-7;
 insert into public.pitchside_assist_usage(user_id,usage_day,requests)
 values(requester,today,1)
 on conflict(user_id,usage_day) do update
 set requests=pitchside_assist_usage.requests+1
 where pitchside_assist_usage.requests<180;
 return found;
end $$;
revoke all on function public.reserve_pitchside_assist(uuid) from public, anon, authenticated;
grant execute on function public.reserve_pitchside_assist(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
