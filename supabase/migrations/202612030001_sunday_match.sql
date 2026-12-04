begin;

alter table public.tournaments
 add column is_sunday_match boolean not null default false;

-- Create the match, both sides, and both rosters in a single transaction.
create function public.create_sunday_match(p_id uuid, p_match uuid, p_setup jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 owner_id uuid := auth.uid();
 home_id uuid := gen_random_uuid();
 away_id uuid := gen_random_uuid();
 home_name text := btrim(p_setup->>'home_name');
 away_name text := btrim(p_setup->>'away_name');
 match_name text := btrim(p_setup->>'name');
 venue text := btrim(p_setup->>'pitch');
 clock_format text := p_setup->>'format';
 duration int := (p_setup->>'duration_minutes')::int;
 halftime int := (p_setup->>'halftime_minutes')::int;
 roster jsonb;
begin
 if owner_id is null then raise exception 'Sign in to create a Sunday match'; end if;
 if p_id is null or p_match is null or
    (length(match_name) between 1 and 100 and length(venue) between 1 and 80 and
     length(home_name) between 1 and 80 and length(away_name) between 1 and 80 and
     lower(home_name) <> lower(away_name) and clock_format in ('single','two_halves') and
     duration between 1 and 120 and halftime between 0 and 30) is not true then
  raise exception 'Check team names, venue and match duration';
 end if;
 foreach roster in array array[p_setup->'home_players', p_setup->'away_players'] loop
  if jsonb_typeof(roster) is distinct from 'array' then
   raise exception 'Provide a player list for each side';
  end if;
  if jsonb_array_length(roster) not between 1 and 50 or exists (
   select 1 from jsonb_array_elements(roster) as p(value)
   where jsonb_typeof(p.value) <> 'string' or length(btrim(p.value #>> '{}')) not between 1 and 80
  ) then
   raise exception 'Enter between 1 and 50 valid names per side';
  end if;
 end loop;

 insert into public.tournaments(id,name,season,created_by,default_format,default_duration_minutes,halftime_minutes,is_sunday_match)
 values(p_id,match_name,extract(year from now())::text,owner_id,clock_format,duration,
        case when clock_format='single' then 0 else halftime end,true)
 on conflict(id) do nothing;
 if not found then
  if not exists (
   select 1 from public.tournaments t join public.matches m on m.tournament_id=t.id
   where t.id=p_id and t.created_by=owner_id and t.is_sunday_match and m.id=p_match
  ) then
   raise exception 'This Sunday match request could not be reused';
  end if;
  return public.read_tournament(p_id);
 end if;
 insert into public.tournament_members values(p_id,owner_id,'admin');
 insert into public.teams(id,tournament_id,name,short_code,crest_color) values
  (home_id,p_id,home_name,'HOME','#327561'), (away_id,p_id,away_name,'AWAY','#355682');
 insert into public.players(id,team_id,name,sort_order)
 select gen_random_uuid(), home_id, btrim(player), (position-1)::int
 from jsonb_array_elements_text(p_setup->'home_players') with ordinality as p(player,position)
 union all
 select gen_random_uuid(), away_id, btrim(player), (position-1)::int
 from jsonb_array_elements_text(p_setup->'away_players') with ordinality as p(player,position);
 insert into public.matches(id,tournament_id,home_team_id,away_team_id,kickoff_at,pitch,format,duration_minutes,halftime_minutes)
 values(p_match,p_id,home_id,away_id,now(),venue,clock_format,duration,
        case when clock_format='single' then 0 else halftime end);
 return public.read_tournament(p_id);
end $$;

revoke all on function public.create_sunday_match(uuid,uuid,jsonb) from public,anon;
grant execute on function public.create_sunday_match(uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
