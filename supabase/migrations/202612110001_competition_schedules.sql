begin;

alter table public.tournaments add column competition jsonb;

-- Both initial fixtures and later bracket fixtures use the clock chosen at publication.
create function public.insert_competition_fixture(p_tournament uuid, p_plan jsonb, p_fixture jsonb)
returns void language sql set search_path='' as $$
 insert into public.matches(id,tournament_id,home_team_id,away_team_id,kickoff_at,pitch,week,
  format,duration_minutes,halftime_minutes)
 values((p_fixture->>'match_id')::uuid,p_tournament,(p_fixture->>'home_team_id')::uuid,
  (p_fixture->>'away_team_id')::uuid,(p_fixture->>'kickoff_at')::timestamptz,p_plan->>'pitch',
  (p_fixture->>'round')::int,p_plan->>'clock_format',(p_plan->>'duration_minutes')::int,
  (p_plan->>'halftime_minutes')::int)
$$;
revoke all on function public.insert_competition_fixture(uuid,jsonb,jsonb) from public,anon,authenticated;

create function public.schedule_competition(p_tournament uuid,p_id uuid,p_setup jsonb,p_publish boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 t public.tournaments;
 competition_format text := p_setup->>'format';
 first_kickoff timestamp := (p_setup->>'first_kickoff')::timestamp;
 zone text := p_setup->>'timezone';
 pitch_name text := btrim(p_setup->>'pitch');
 round_days int := (p_setup->>'round_days')::int;
 turnaround int := (p_setup->>'turnaround_minutes')::int;
 legs int := (p_setup->>'legs')::int;
 shuffled boolean := (p_setup->>'shuffled')::boolean;
 team_ids uuid[];
 draw uuid[];
 seeds int[] := array[1,2];
 team_count int;
 bracket_size int := 2;
 round_count int := 1;
 round_number int;
 round_games int;
 slot_number int;
 slot_minutes int;
 fixture_minutes int;
 scheduled_slots int := 0;
 round_slots int;
 home_id uuid;
 away_id uuid;
 winner_id uuid;
 match_id uuid;
 kickoff timestamptz;
 existing public.matches;
 reused uuid[] := '{}';
 fixture jsonb;
 fixtures jsonb := '[]';
 plan jsonb;
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 select * into strict t from public.tournaments where id=p_tournament;
 if t.is_sunday_match then raise exception 'Schedules require a tournament';end if;
 if t.competition is not null then
  if t.competition->>'id'=p_id::text and t.competition->'setup'=p_setup then return t.competition;end if;
  raise exception 'A schedule is already published for this tournament';
 end if;
 if (p_id is not null and p_publish is not null and competition_format in ('league','knockout')
      and legs between 1 and 2 and round_days between 0 and 60 and turnaround between 0 and 120
      and shuffled is not null and char_length(pitch_name) between 1 and 80
      and isfinite(first_kickoff) and extract(year from first_kickoff) between 1900 and 9998) is not true
    or not exists(select 1 from pg_timezone_names where name=zone) then
  raise exception 'Check the date, pitch and schedule settings';
 end if;
 if jsonb_typeof(p_setup->'team_ids') is distinct from 'array'
    or jsonb_array_length(p_setup->'team_ids') not between 2 and 32 then
  raise exception 'Select 2 to 32 registered teams';
 end if;
 select array_agg(id order by case when shuffled then md5(id::text||p_id::text) else lower(name) end,id)
 into team_ids
 from public.teams
 where tournament_id=t.id and id in(select value::uuid from jsonb_array_elements_text(p_setup->'team_ids'));
 team_count := cardinality(team_ids);
 if team_count is distinct from jsonb_array_length(p_setup->'team_ids') then
  raise exception 'Select different teams from this tournament';
 end if;
 fixture_minutes := case when t.default_format='single' then t.default_duration_minutes
  else 2*t.default_duration_minutes+t.halftime_minutes end;
 slot_minutes := fixture_minutes+turnaround;
 if competition_format='league' then
  draw := team_ids;
  if team_count%2=1 then draw := array_append(draw,null::uuid);end if;
  round_games := cardinality(draw)/2;
  round_count := (cardinality(draw)-1)*legs;
 else
  while bracket_size<team_count loop
   bracket_size := bracket_size*2;
   round_count := round_count+1;
   select array_agg(expanded.seed order by pos,side) into seeds
   from unnest(seeds) with ordinality as current(seed,pos)
   cross join lateral (values(1,current.seed),(2,bracket_size+1-current.seed)) as expanded(side,seed);
  end loop;
  round_games := bracket_size/2;
 end if;
 if round_days>0 and round_games*slot_minutes>round_days*1440 then
  raise exception 'Increase days between rounds to fit all games on the pitch';
 end if;

 for round_number in 1..round_count loop
  round_slots := 0;
  for slot_number in 1..round_games loop
   home_id := null;
   away_id := null;
   winner_id := null;
   if competition_format='league' then
    home_id := draw[slot_number];
    away_id := draw[cardinality(draw)+1-slot_number];
    if home_id is null or away_id is null then continue;end if;
    if ((slot_number=1 and ((round_number-1)%(cardinality(draw)-1))%2=1)
        <> (round_number>cardinality(draw)-1)) then
     select away_id,home_id into home_id,away_id;
    end if;
   elsif round_number=1 then
    home_id := team_ids[seeds[2*slot_number-1]];
    away_id := team_ids[seeds[2*slot_number]];
   end if;

   match_id := null;
   kickoff := null;
   if competition_format='knockout' and round_number=1 and (home_id is null or away_id is null) then
    winner_id := coalesce(home_id,away_id);
   else
    kickoff := ((first_kickoff + make_interval(days => (round_number-1)*round_days)) at time zone zone)
      + make_interval(mins => (round_slots+case when round_days=0 then scheduled_slots else 0 end)*slot_minutes);
    round_slots := round_slots+1;
    if competition_format='league' then
     select * into existing from public.matches m
     where m.tournament_id=t.id and m.id<>all(reused)
       and ((m.home_team_id=home_id and m.away_team_id=away_id)
        or (legs=1 and m.home_team_id=away_id and m.away_team_id=home_id))
     order by m.kickoff_at,m.id limit 1;
     if found then
      match_id := existing.id;
      kickoff := existing.kickoff_at;
      home_id := existing.home_team_id;
      away_id := existing.away_team_id;
      reused := array_append(reused,match_id);
     end if;
    end if;
    if match_id is null then
     if exists(select 1 from public.matches m where m.tournament_id=t.id and m.status<>'finished'
       and lower(m.pitch)=lower(pitch_name)
       and m.kickoff_at<kickoff+make_interval(mins=>fixture_minutes)
       and m.kickoff_at+make_interval(mins=>case when m.format='single' then m.duration_minutes
             else 2*m.duration_minutes+m.halftime_minutes end)>kickoff) then
      raise exception 'A fixture already uses this pitch during the schedule. Choose a different kickoff or pitch';
     end if;
     match_id := gen_random_uuid();
    end if;
   end if;
   fixtures := fixtures || jsonb_build_object('round',round_number,'position',slot_number,
    'home_team_id',home_id,'away_team_id',away_id,'match_id',match_id,
    'kickoff_at',kickoff,'winner_team_id',winner_id);
  end loop;
  scheduled_slots := scheduled_slots+round_slots;
  if competition_format='league' then
   draw := array[draw[1],draw[cardinality(draw)]]||draw[2:cardinality(draw)-1];
  else
   round_games := round_games/2;
  end if;
 end loop;

 if competition_format='knockout' then
  -- All byes are in round one. Their winners populate the next round.
  for fixture in select value from jsonb_array_elements(fixtures) where value->>'winner_team_id' is not null loop
   select jsonb_agg(case when (entry->>'round')::int=2
                    and (entry->>'position')::int=((fixture->>'position')::int+1)/2
    then entry || jsonb_build_object(case when (fixture->>'position')::int%2=1
     then 'home_team_id' else 'away_team_id' end,fixture->'winner_team_id')
    else entry end order by ordinality) into fixtures
   from jsonb_array_elements(fixtures) with ordinality as slots(entry,ordinality);
  end loop;
 end if;

 plan := jsonb_build_object('id',p_id,'format',competition_format,'team_ids',team_ids,
  'pitch',pitch_name,'legs',legs,'clock_format',t.default_format,
  'duration_minutes',t.default_duration_minutes,'halftime_minutes',t.halftime_minutes,'fixtures',fixtures);
 if p_publish then
  -- Save the original settings for an identical retry after a dropped response.
  plan := plan || jsonb_build_object('setup',p_setup);
  for fixture in select value from jsonb_array_elements(fixtures)
   where value->>'match_id' is not null and (value->>'match_id')::uuid<>all(reused)
     and value->>'home_team_id' is not null and value->>'away_team_id' is not null
  loop
   perform public.insert_competition_fixture(t.id,plan,fixture);
  end loop;
  update public.tournaments set competition=plan where id=t.id;
 end if;
 return plan;
end $$;
revoke all on function public.schedule_competition(uuid,uuid,jsonb,boolean) from public,anon;
grant execute on function public.schedule_competition(uuid,uuid,jsonb,boolean) to authenticated;

-- Keep the existing queue, idempotency receipts and match validation.
alter function public.apply_operation(uuid,uuid,text,jsonb) rename to apply_matchday_operation;
revoke all on function public.apply_matchday_operation(uuid,uuid,text,jsonb) from public,anon,authenticated;

create function public.apply_operation(p_id uuid,p_tournament uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 receipt jsonb;
 plan jsonb;
 fixture jsonb;
 next_fixture jsonb;
 fixture_index int;
 next_index int;
 match_id uuid;
 round_number int;
 slot_number int;
 winner_id uuid;
 recorded_winner uuid;
 result public.matches_v;
begin
 receipt := public.apply_matchday_operation(p_id,p_tournament,p_kind,p_payload);
 if (receipt->>'duplicate')::boolean or p_kind not in
   ('match.finish','match.patch','event.add','event.patch','event.delete') then return receipt;end if;
 select competition into plan from public.tournaments where id=p_tournament;
 if plan->>'format' is distinct from 'knockout' then return receipt;end if;
 match_id := (p_payload->>case when p_kind in ('match.finish','match.patch') then 'id' else 'match_id' end)::uuid;
 select value,(ordinality-1)::int into fixture,fixture_index
 from jsonb_array_elements(plan->'fixtures') with ordinality where value->>'match_id'=match_id::text;
 if not found then return receipt;end if;

 select * into strict result from public.matches_v where id=match_id;
 recorded_winner := (fixture->>'winner_team_id')::uuid;
 if result.status='finished' then
  if result.home_score>result.away_score then winner_id := result.home_team_id;
  elsif result.away_score>result.home_score then winner_id := result.away_team_id;
  elsif p_kind='match.finish' then
   winner_id := (p_payload->>'shootout_winner_id')::uuid;
  elsif recorded_winner is not null and (fixture->>'decided_on_penalties')::boolean then
   winner_id := recorded_winner;
  end if;
  if p_kind='match.finish' and (winner_id in (result.home_team_id,result.away_team_id)) is not true then
   raise exception 'Choose the penalty shootout winner to confirm this knockout match';
  end if;
 end if;
 if recorded_winner is not null and recorded_winner is distinct from winner_id then
  raise exception 'This result would change a winner already confirmed in the bracket';
 end if;
 if p_kind<>'match.finish' then
  if result.status='finished' and recorded_winner is null then
   raise exception 'Confirm this knockout result from Full-time result';
  end if;
  return receipt;
 end if;

 round_number := (fixture->>'round')::int;
 slot_number := (fixture->>'position')::int;
 fixture := fixture || jsonb_build_object('winner_team_id',winner_id,
  'decided_on_penalties',result.home_score=result.away_score);
 plan := jsonb_set(plan,array['fixtures',fixture_index::text],fixture);
 select value,(ordinality-1)::int into next_fixture,next_index
 from jsonb_array_elements(plan->'fixtures') with ordinality
 where (value->>'round')::int=round_number+1 and (value->>'position')::int=(slot_number+1)/2;
 if found then
  next_fixture := next_fixture || jsonb_build_object(case when slot_number%2=1
   then 'home_team_id' else 'away_team_id' end,winner_id);
  plan := jsonb_set(plan,array['fixtures',next_index::text],next_fixture);
  if next_fixture->>'home_team_id' is not null and next_fixture->>'away_team_id' is not null then
   perform public.insert_competition_fixture(p_tournament,plan,next_fixture);
  end if;
 end if;
 update public.tournaments set competition=plan where id=p_tournament;
 return receipt;
end $$;
revoke all on function public.apply_operation(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.apply_operation(uuid,uuid,text,jsonb) to authenticated;

create or replace view public.standings_v with(security_invoker=true) as
 with eligible_matches as (
  select m.* from public.matches_v m join public.tournaments t on t.id=m.tournament_id
  where m.status='finished' and (t.competition is null or (t.competition->>'format'='league'
   and exists(select 1 from jsonb_array_elements(t.competition->'fixtures') f where f->>'match_id'=m.id::text)))
 ), results as (
  select tournament_id,home_team_id team_id,home_score gf,away_score ga from eligible_matches
  union all select tournament_id,away_team_id,away_score,home_score from eligible_matches
 ), totals as (
  select tm.tournament_id,tm.id team_id,tm.name,tm.short_code,tm.crest_color,count(r.team_id)::int played,
   count(*) filter(where r.gf>r.ga)::int won,count(*) filter(where r.gf=r.ga)::int drawn,
   count(*) filter(where r.gf<r.ga)::int lost,coalesce(sum(r.gf),0)::int goals_for,
   coalesce(sum(r.ga),0)::int goals_against,coalesce(sum(r.gf-r.ga),0)::int goal_difference,
   coalesce(sum(case when r.gf>r.ga then 3 when r.gf=r.ga then 1 else 0 end),0)::int points
  from public.teams tm join public.tournaments t on t.id=tm.tournament_id left join results r on r.team_id=tm.id
  where t.competition is null or (t.competition->>'format'='league' and (t.competition->'team_ids')?tm.id::text)
  group by tm.id
 )
 select *,row_number() over(partition by tournament_id order by points desc,goal_difference desc,goals_for desc,name,team_id)::int rank from totals;

commit;
