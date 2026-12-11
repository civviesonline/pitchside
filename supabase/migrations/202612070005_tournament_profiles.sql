begin;

alter table public.tournaments
 add column details jsonb not null default '{}'::jsonb
 check (jsonb_typeof(details)='object');

create function public.save_tournament_profile(p_id uuid,p_profile jsonb,p_create boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 owner_id uuid:=auth.uid();
 title text:=btrim(p_profile->>'name');
 season_name text:=btrim(p_profile->>'season');
 clock_format text:=p_profile->>'default_format';
 match_minutes int:=(p_profile->>'default_duration_minutes')::int;
 interval_minutes int:=(p_profile->>'halftime_minutes')::int;
 organizer text:=nullif(btrim(p_profile->>'organizer'),'');
 venue text:=nullif(btrim(p_profile->>'venue'),'');
 first_day date:=nullif(p_profile->>'start_date','')::date;
 last_day date:=nullif(p_profile->>'end_date','')::date;
 description text:=nullif(btrim(p_profile->>'description'),'');
 rules text:=nullif(btrim(p_profile->>'rules'),'');
 team_target int:=(p_profile->>'team_target')::int;
 players_per_side int:=(p_profile->>'players_per_side')::int;
 details_value jsonb;
begin
 if owner_id is null or p_id is null or p_create is null then
  raise exception 'Sign in to manage a tournament' using errcode='42501';
 end if;
 if not p_create and not public.is_tournament_admin(p_id) then
  raise exception 'Tournament admin required' using errcode='42501';
 end if;
 if (length(title) between 1 and 100 and length(season_name) between 1 and 40) is not true then
  raise exception 'Enter a tournament name and season';
 end if;
 if (clock_format in ('two_halves','single') and
     match_minutes between 1 and 120 and interval_minutes between 0 and 30) is not true then
  raise exception 'Check the match duration and half-time break';
 end if;
 if length(organizer)>80 or length(venue)>80 or length(description)>500 or length(rules)>2000 or
    team_target not between 2 and 128 or players_per_side not between 2 and 20 or
    last_day<first_day then
  raise exception 'Check the profile details, dates and team sizes';
 end if;
 details_value=jsonb_strip_nulls(jsonb_build_object(
  'organizer',organizer,'venue',venue,'start_date',first_day,'end_date',last_day,
  'description',description,'rules',rules,'team_target',team_target,'players_per_side',players_per_side
 ));
 if p_create then
  insert into public.tournaments(id,name,season,created_by,default_format,default_duration_minutes,halftime_minutes,details)
  values(p_id,title,season_name,owner_id,clock_format,match_minutes,
   case when clock_format='single' then 0 else interval_minutes end,details_value)
  on conflict(id) do nothing;
  if found then
   insert into public.tournament_members(tournament_id,user_id,role) values(p_id,owner_id,'admin');
  elsif not exists (
   select 1 from public.tournaments t where t.id=p_id and t.created_by=owner_id and not t.is_sunday_match
  ) then
   raise exception 'This tournament request could not be reused';
  end if;
 else
  update public.tournaments
   set name=title,season=season_name,default_format=clock_format,
    default_duration_minutes=match_minutes,halftime_minutes=case when clock_format='single' then 0 else interval_minutes end,
    details=details_value
   where id=p_id and not is_sunday_match;
  if not found then raise exception 'Tournament not found'; end if;
 end if;
 return public.read_tournament(p_id);
end $$;

revoke all on function public.save_tournament_profile(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_tournament_profile(uuid,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
