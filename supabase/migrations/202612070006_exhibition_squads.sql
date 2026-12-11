begin;

-- Create the match, both sides, and both rosters in a single transaction.
create or replace function public.create_sunday_match(p_id uuid, p_match uuid, p_setup jsonb)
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
 registered jsonb;
 all_registered jsonb;
 side_size int := (p_setup->>'side_size')::int;
 side record;
begin
 if owner_id is null then raise exception 'Sign in to create an exhibition match'; end if;
 if p_id is null or p_match is null or
    (length(match_name) between 1 and 100 and length(venue) between 1 and 80 and
     length(home_name) between 1 and 80 and length(away_name) between 1 and 80 and
     lower(home_name) <> lower(away_name) and clock_format in ('single','two_halves') and
     duration between 1 and 120 and halftime between 0 and 30) is not true then
  raise exception 'Check team names, venue and match duration';
 end if;
 if side_size is not null and side_size not between 2 and 20 then
  raise exception 'Enter 2 to 20 starters per side';
 end if;
 for side in select *
  from (values
   (home_id,p_setup->'home_players',coalesce(p_setup->'home_registered','[]'::jsonb)),
   (away_id,p_setup->'away_players',coalesce(p_setup->'away_registered','[]'::jsonb))
  ) as sides(team_id,names,registered_ids)
 loop
  roster := side.names;
  registered := side.registered_ids;
  if jsonb_typeof(roster) is distinct from 'array'
     or jsonb_typeof(registered) is distinct from 'array' then
   raise exception 'Provide a player list for each side';
  end if;
  if jsonb_array_length(roster)+jsonb_array_length(registered)>50 or
     (side_size is null and (jsonb_array_length(roster)<1 or jsonb_array_length(registered)>0)) or exists (
   select 1 from jsonb_array_elements(roster) as p(value)
   where jsonb_typeof(p.value)<>'string' or length(btrim(p.value #>> '{}')) not between 1 and 80
  ) then
   raise exception 'Enter up to 50 valid players per side';
  end if;
 end loop;
 all_registered := coalesce(p_setup->'home_registered','[]'::jsonb) ||
                   coalesce(p_setup->'away_registered','[]'::jsonb);
 if jsonb_array_length(all_registered) <> (
  select count(distinct p.id)
  from jsonb_array_elements_text(all_registered) as selected(id)
  join public.players p on p.id=selected.id::uuid
  join public.teams team on team.id=p.team_id
  join public.tournaments t on t.id=team.tournament_id and not t.is_sunday_match
 ) then
  raise exception 'Choose each registered player once from a tournament roster';
 end if;

 insert into public.tournaments(id,name,season,created_by,default_format,default_duration_minutes,halftime_minutes,is_sunday_match,details)
 values(p_id,match_name,extract(year from now())::text,owner_id,clock_format,duration,
        case when clock_format='single' then 0 else halftime end,true,
        jsonb_strip_nulls(jsonb_build_object('players_per_side',side_size)))
 on conflict(id) do nothing;
 if not found then
  if not exists (
   select 1 from public.tournaments t join public.matches m on m.tournament_id=t.id
   where t.id=p_id and t.created_by=owner_id and t.is_sunday_match and m.id=p_match
  ) then
   raise exception 'This exhibition request could not be reused';
  end if;
  return public.read_tournament(p_id);
 end if;
 insert into public.tournament_members values(p_id,owner_id,'admin');
 insert into public.teams(id,tournament_id,name,short_code,crest_color) values
  (home_id,p_id,home_name,'HOME','#327561'), (away_id,p_id,away_name,'AWAY','#355682');
 insert into public.matches(id,tournament_id,home_team_id,away_team_id,kickoff_at,pitch,format,duration_minutes,halftime_minutes,
                            home_unnamed_goalkeeper,away_unnamed_goalkeeper)
 values(p_match,p_id,home_id,away_id,now(),venue,clock_format,duration,
        case when clock_format='single' then 0 else halftime end,side_size is not null,side_size is not null);

 for side in select *
  from (values
   (home_id,p_setup->'home_players',coalesce(p_setup->'home_registered','[]'::jsonb)),
   (away_id,p_setup->'away_players',coalesce(p_setup->'away_registered','[]'::jsonb))
  ) as sides(team_id,names,registered_ids)
 loop
  insert into public.players(id,team_id,name,shirt_number,position,sort_order)
  select gen_random_uuid(),side.team_id,p.name,p.shirt_number,p.position,(selected.ordinal-1)::int
  from jsonb_array_elements_text(side.registered_ids) with ordinality as selected(id,ordinal)
  join public.players p on p.id=selected.id::uuid
  union all
  select gen_random_uuid(),side.team_id,btrim(manual.name),null,null,
         (manual.ordinal-1)::int+jsonb_array_length(side.registered_ids)
  from jsonb_array_elements_text(side.names) with ordinality as manual(name,ordinal);
  if side_size is not null then
   insert into public.match_lineups(match_id,team_id,player_id,role,slot,shirt_number,formation,played)
   select p_match,side.team_id,id,
          case when starts then 'starter' else 'sub' end,
          position,shirt_number,'Open lineup',starts
   from (
    select p.*, row_number() over (
     partition by (p.position is not distinct from 'GK') order by sort_order
    ) <= case when p.position='GK' then 1 else side_size-1 end as starts
    from public.players p where p.team_id=side.team_id
   ) ranked;
  end if;
 end loop;
 if side_size is not null then
  update public.matches m
   set home_unnamed_goalkeeper=not exists(
        select 1 from public.match_lineups l where l.match_id=p_match and l.team_id=home_id and l.slot='GK' and l.role='starter'),
       away_unnamed_goalkeeper=not exists(
        select 1 from public.match_lineups l where l.match_id=p_match and l.team_id=away_id and l.slot='GK' and l.role='starter')
   where m.id=p_match;
 end if;
 return public.read_tournament(p_id);
end $$;

revoke all on function public.create_sunday_match(uuid,uuid,jsonb) from public,anon;
grant execute on function public.create_sunday_match(uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
