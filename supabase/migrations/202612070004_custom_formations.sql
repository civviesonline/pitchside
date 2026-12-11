begin;

alter table public.match_lineups
 add column pitch_x integer,
 add column pitch_y integer,
 add constraint match_lineups_pitch_coordinates_check check (
  (pitch_x is null and pitch_y is null) or
  (pitch_x is not null and pitch_y is not null and pitch_x between 0 and 100 and pitch_y between 0 and 100)
 );
alter table public.matches
 add column home_playing_style text check(char_length(home_playing_style)<=80),
 add column away_playing_style text check(char_length(away_playing_style)<=80);

-- Keep custom positions and the team playing style in the lineup save receipt.
create or replace function public.apply_operation(p_id uuid,p_tournament uuid,p_kind text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt public.operation_receipts;m public.matches;ev public.match_events;target uuid;team uuid;item jsonb;before_data jsonb;unnamed_goalkeeper boolean;sub_slot text;final_home int;final_away int;tracked_home int;tracked_away int;manual_result boolean;pitch_x_value int;pitch_y_value int;style_name text; begin
 if not public.can_score(p_tournament) then raise exception 'Scorer access required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 select * into receipt from public.operation_receipts where id=p_id;
 if found then
  if receipt.user_id<>auth.uid() or receipt.tournament_id<>p_tournament or receipt.kind<>p_kind or receipt.payload<>p_payload then raise exception 'Operation ID reused with different content';end if;
  return jsonb_build_object('id',receipt.id,'applied_at',receipt.applied_at,'duplicate',true);
 end if;
 if p_kind in ('tournament.defaults','team.save','player.save','squad.add','awards.save','lineup.save','match.save','match.patch','match.finish','event.add','event.patch','event.delete','potm.save') is not true then raise exception 'Unknown operation';end if;
 target=(p_payload->>'id')::uuid;
 if p_kind='tournament.defaults' then
  update public.tournaments set default_format=p_payload->>'default_format',default_duration_minutes=(p_payload->>'default_duration_minutes')::int,halftime_minutes=(p_payload->>'halftime_minutes')::int where id=p_tournament;
 elsif p_kind='team.save' then
  if exists(select 1 from public.teams where id=target and tournament_id<>p_tournament) then raise exception 'Wrong tournament';end if;
  insert into public.teams(id,tournament_id,name,short_code,crest_color,slogan)
  values(target,p_tournament,btrim(p_payload->>'name'),p_payload->>'short_code',coalesce(p_payload->>'crest_color','#327561'),nullif(btrim(p_payload->>'slogan'),''))
  on conflict(id) do update set name=excluded.name,short_code=excluded.short_code,crest_color=excluded.crest_color,
   slogan=case when p_payload?'slogan' then excluded.slogan else teams.slogan end,
   updated_at=clock_timestamp()
  where teams.tournament_id=p_tournament;
  if not found then raise exception 'Wrong tournament';end if;
 elsif p_kind='squad.add' then
  if not exists(select 1 from public.teams where id=target and tournament_id=p_tournament) then raise exception 'Wrong tournament';end if;
  if jsonb_typeof(p_payload->'players') is distinct from 'array' then raise exception 'Enter a list of player names';end if;
  if jsonb_array_length(p_payload->'players') not between 1 and 50 then raise exception 'Enter 1 to 50 players';end if;
  insert into public.players(id,team_id,name,sort_order)
  select (entry->>'id')::uuid,target,btrim(entry->>'name'),first_slot.next_slot + slot::int - 1
  from jsonb_array_elements(p_payload->'players') with ordinality as items(entry,slot)
  cross join (select coalesce(max(sort_order)+1,0) next_slot from public.players where team_id=target) first_slot;
 elsif p_kind='player.save' then
  team=(p_payload->>'team_id')::uuid;
  if not exists(select 1 from public.teams where id=team and tournament_id=p_tournament) or exists(select 1 from public.players p join public.teams t on t.id=p.team_id where p.id=target and t.tournament_id<>p_tournament) then raise exception 'Wrong tournament';end if;
  insert into public.players(id,team_id,name,shirt_number,position,is_captain,sort_order) values(target,team,btrim(p_payload->>'name'),nullif(p_payload->>'shirt_number','')::int,nullif(p_payload->>'position',''),coalesce((p_payload->>'is_captain')::boolean,false),coalesce((p_payload->>'sort_order')::int,0))
  on conflict(id) do update set name=excluded.name,shirt_number=excluded.shirt_number,position=excluded.position,is_captain=excluded.is_captain,sort_order=excluded.sort_order,updated_at=clock_timestamp();
 elsif p_kind='match.save' then
  if exists(select 1 from public.matches where id=target) then raise exception 'Match already exists';end if;
  insert into public.matches(id,tournament_id,home_team_id,away_team_id,kickoff_at,pitch,week,format,duration_minutes,halftime_minutes)
  values(target,p_tournament,(p_payload->>'home_team_id')::uuid,(p_payload->>'away_team_id')::uuid,(p_payload->>'kickoff_at')::timestamptz,coalesce(p_payload->>'pitch','Pitch 1'),coalesce((p_payload->>'week')::int,1),coalesce(p_payload->>'format','two_halves'),coalesce((p_payload->>'duration_minutes')::int,25),coalesce((p_payload->>'halftime_minutes')::int,5));
 elsif p_kind='awards.save' then
  if jsonb_array_length(p_payload->'slots')>11 then raise exception 'Too many slots';end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'slots') x where not exists(select 1 from public.players p join public.teams t on t.id=p.team_id where p.id=(x->>'player_id')::uuid and t.tournament_id=p_tournament)) then raise exception 'Wrong award player';end if;
  if (select count(*)<>count(distinct x->>'player_id') from jsonb_array_elements(p_payload->'slots') x) then raise exception 'Duplicate award player';end if;
  if exists(select 1 from public.weekly_teams where id=target and tournament_id<>p_tournament) then raise exception 'Wrong tournament';end if;
  insert into public.weekly_teams(id,tournament_id,week,formation,slots) values(target,p_tournament,(p_payload->>'week')::int,p_payload->>'formation',p_payload->'slots')
  on conflict(tournament_id,week) do update set formation=excluded.formation,slots=excluded.slots,updated_at=clock_timestamp();
 else
  select * into m from public.matches where id=case when p_kind in ('match.patch','match.finish') then target else (p_payload->>'match_id')::uuid end and tournament_id=p_tournament for update;
  if not found then raise exception 'Match not found in this tournament';end if;
  if p_kind='match.patch' then
   update public.matches set
    status=coalesce(p_payload->>'status',status),format=coalesce(p_payload->>'format',format),duration_minutes=coalesce((p_payload->>'duration_minutes')::int,duration_minutes),
    halftime_minutes=coalesce((p_payload->>'halftime_minutes')::int,halftime_minutes),period=coalesce((p_payload->>'period')::int,period),half=coalesce((p_payload->>'half')::int,half),
    timer_state=coalesce(p_payload->>'timer_state',timer_state),timer_started_at=case when p_payload?'timer_started_at' then (p_payload->>'timer_started_at')::timestamptz else timer_started_at end,
    started_at=coalesce((p_payload->>'started_at')::timestamptz,started_at),elapsed_ms=coalesce((p_payload->>'elapsed_ms')::bigint,elapsed_ms),added_time_minutes=coalesce((p_payload->>'added_time_minutes')::int,added_time_minutes),
    score_override_home=case when p_payload?'score_override_home' then (p_payload->>'score_override_home')::int else score_override_home end,
    score_override_away=case when p_payload?'score_override_away' then (p_payload->>'score_override_away')::int else score_override_away end,
    added_played_ms=coalesce((p_payload->>'added_played_ms')::bigint,added_played_ms),report_note=coalesce(p_payload->>'report_note',report_note),updated_at=clock_timestamp() where id=m.id;
  elsif p_kind='match.finish' then
   if m.status='finished' then raise exception 'This result is already final'; end if;
   final_home=(p_payload->>'home_score')::int;
   final_away=(p_payload->>'away_score')::int;
   manual_result=(p_payload->>'manual_only')::boolean;
   if (final_home between 0 and 99 and final_away between 0 and 99) is not true or manual_result is null then
    raise exception 'Enter a final score from 0 to 99 for each team';
   end if;
   if jsonb_typeof(p_payload->'goals') is distinct from 'array' or
      jsonb_typeof(p_payload->'attributions') is distinct from 'array' then
    raise exception 'Invalid full-time goal list';
   end if;
   if jsonb_array_length(p_payload->'goals')>198 or jsonb_array_length(p_payload->'attributions')>198 or
      (manual_result and (jsonb_array_length(p_payload->'goals')>0 or jsonb_array_length(p_payload->'attributions')>0)) then
    raise exception 'Invalid full-time goal list';
   end if;
   for item in select * from jsonb_array_elements(p_payload->'attributions') loop
    update public.match_events set player_id=(item->>'player_id')::uuid
    where id=(item->>'id')::uuid and match_id=m.id and type='goal' and deleted_at is null and
          not is_own_goal and player_id is null and item->>'player_id' is not null;
    if not found then raise exception 'The goal list changed. Review the match before confirming full time'; end if;
   end loop;
   for item in select * from jsonb_array_elements(p_payload->'goals') loop
    insert into public.match_events(id,match_id,team_id,player_id,type,minute,period,recorded_at_full_time)
    values((item->>'id')::uuid,m.id,(item->>'team_id')::uuid,(item->>'player_id')::uuid,'goal',300,m.half,true);
   end loop;
   if not manual_result then
    select count(*) filter(where (e.team_id=m.home_team_id)<>e.is_own_goal),
           count(*) filter(where (e.team_id=m.away_team_id)<>e.is_own_goal)
    into tracked_home,tracked_away
    from public.match_events e where e.match_id=m.id and e.type='goal' and e.deleted_at is null;
    if tracked_home<>final_home or tracked_away<>final_away then
     raise exception 'The score changed. Review the goal log before confirming full time';
    end if;
   end if;
   update public.matches set status='finished',period=3,timer_state='ended',timer_started_at=null,
    elapsed_ms=(p_payload->>'elapsed_ms')::bigint,added_played_ms=(p_payload->>'added_played_ms')::bigint,
    score_override_home=case when manual_result then final_home end,
    score_override_away=case when manual_result then final_away end,
    updated_at=clock_timestamp() where id=m.id;
  elsif p_kind='lineup.save' then
   if exists(select 1 from public.match_events where match_id=m.id and deleted_at is null) then raise exception 'Set lineups before logging events';end if;
   team=(p_payload->>'team_id')::uuid;if team is null or team not in(m.home_team_id,m.away_team_id) then raise exception 'Wrong lineup team';end if;
   if p_payload?'unnamed_goalkeeper' and jsonb_typeof(p_payload->'unnamed_goalkeeper') is distinct from 'boolean' then
    raise exception 'Choose whether to include an unnamed goalkeeper';
   end if;
   if char_length(btrim(p_payload->>'formation'))>60 or char_length(btrim(p_payload->>'playing_style'))>80 then
    raise exception 'Use up to 60 characters for the formation and 80 for the playing style';
   end if;
   delete from public.match_lineups where match_id=m.id and team_id=team;
   for item in select * from jsonb_array_elements(p_payload->'players') loop
    pitch_x_value=(item->>'pitch_x')::int;
    pitch_y_value=(item->>'pitch_y')::int;
    if (pitch_x_value is null)<>(pitch_y_value is null) then
     raise exception 'Provide both pitch coordinates';
    end if;
    if pitch_x_value is not null then
     if not (pitch_x_value between 0 and 100 and pitch_y_value between 0 and 100) then
      raise exception 'Place players within the pitch';
     end if;
     if coalesce(
       case when item->>'slot' in ('GK','DF','MF','FW') then item->>'slot' end,
       (select p.position from public.players p where p.id=(item->>'player_id')::uuid and p.team_id=team)
     )='GK' then
      pitch_x_value=greatest(29,least(71,pitch_x_value));
      pitch_y_value=greatest(81,least(96,pitch_y_value));
     end if;
    end if;
    insert into public.match_lineups(match_id,team_id,player_id,role,slot,shirt_number,formation,played,is_captain,pitch_x,pitch_y)
    values(m.id,team,(item->>'player_id')::uuid,item->>'role',item->>'slot',(item->>'shirt_number')::int,
     coalesce(nullif(btrim(p_payload->>'formation'),''),'4-3-3'),item->>'role'='starter',
     coalesce((item->>'is_captain')::boolean,false),pitch_x_value,pitch_y_value);
   end loop;
   select
    coalesce(
     (p_payload->>'unnamed_goalkeeper')::boolean,
     case when team=m.home_team_id then m.home_unnamed_goalkeeper else m.away_unnamed_goalkeeper end
    )
    and count(*)>0
    and count(*) filter(where coalesce(case when l.slot in ('GK','DF','MF','FW') then l.slot end,p.position)='GK')=0
   into unnamed_goalkeeper
   from public.match_lineups l
   join public.players p on p.id=l.player_id and p.team_id=l.team_id
   where l.match_id=m.id and l.team_id=team and l.role='starter';

   style_name=case
    when jsonb_array_length(p_payload->'players')=0 then null
    when p_payload?'playing_style' then nullif(btrim(p_payload->>'playing_style'),'')
    when team=m.home_team_id then m.home_playing_style
    else m.away_playing_style
   end;
   if team=m.home_team_id and
       (unnamed_goalkeeper is distinct from m.home_unnamed_goalkeeper or style_name is distinct from m.home_playing_style) then
    update public.matches set home_unnamed_goalkeeper=unnamed_goalkeeper,home_playing_style=style_name where id=m.id;
   elsif team=m.away_team_id and
       (unnamed_goalkeeper is distinct from m.away_unnamed_goalkeeper or style_name is distinct from m.away_playing_style) then
    update public.matches set away_unnamed_goalkeeper=unnamed_goalkeeper,away_playing_style=style_name where id=m.id;
   end if;
  elsif p_kind='potm.save' then
   if m.status<>'finished' then raise exception 'Finish match before confirming Player of the Match';end if;
   if not exists(select 1 from public.players where id=(p_payload->>'player_id')::uuid and team_id in(m.home_team_id,m.away_team_id)) then raise exception 'Wrong Player of the Match';end if;
   if exists(select 1 from public.match_lineups where match_id=m.id and team_id=(select team_id from public.players where id=(p_payload->>'player_id')::uuid)) and not exists(select 1 from public.match_lineups where match_id=m.id and player_id=(p_payload->>'player_id')::uuid) then raise exception 'Player is not in lineup';end if;
   insert into public.potm_votes(id,match_id,player_id) values(target,m.id,(p_payload->>'player_id')::uuid) on conflict(match_id) do update set player_id=excluded.player_id,updated_at=clock_timestamp();
  elsif p_kind='event.add' then
   if p_payload->>'type'='sub' and p_payload->'lineup_swap'='true'::jsonb then
    if m.status<>'live' or
       not exists (select 1 from public.match_lineups l where l.match_id=m.id and l.team_id=(p_payload->>'team_id')::uuid and l.player_id=(p_payload->>'player_id')::uuid and l.role='starter') or
       not exists (select 1 from public.match_lineups l where l.match_id=m.id and l.team_id=(p_payload->>'team_id')::uuid and l.player_id=(p_payload->>'player_on_id')::uuid and l.role='sub') then
     raise exception 'The lineup changed. Check the starters and bench before substituting';
    end if;
   end if;
   insert into public.match_events(id,match_id,team_id,player_id,assist_player_id,player_on_id,type,minute,period,is_penalty,is_own_goal,created_at)
   values(target,m.id,(p_payload->>'team_id')::uuid,(p_payload->>'player_id')::uuid,(p_payload->>'assist_player_id')::uuid,(p_payload->>'player_on_id')::uuid,p_payload->>'type',(p_payload->>'minute')::int,coalesce((p_payload->>'period')::int,1),coalesce((p_payload->>'is_penalty')::boolean,false),coalesce((p_payload->>'is_own_goal')::boolean,false),coalesce((p_payload->>'created_at')::timestamptz,clock_timestamp()));
   if p_payload->>'type'='sub' then
    update public.match_events set lineup_before=(select coalesce(jsonb_agg(to_jsonb(l)),'[]'::jsonb) from public.match_lineups l where l.match_id=m.id and l.team_id=(p_payload->>'team_id')::uuid) where id=target;
    update public.match_lineups set role='sub' where match_id=m.id and player_id=(p_payload->>'player_id')::uuid;
    select coalesce(
     case when l.slot in ('GK','DF','MF','FW') then l.slot end,
     p.position,'MF'
    ),l.pitch_x,l.pitch_y into sub_slot,pitch_x_value,pitch_y_value
    from public.match_lineups l join public.players p on p.id=l.player_id
    where l.match_id=m.id and l.player_id=(p_payload->>'player_id')::uuid;
    update public.match_lineups set role='starter',played=true,slot=coalesce(sub_slot,slot),
     pitch_x=case when sub_slot is not null then pitch_x_value else pitch_x end,
     pitch_y=case when sub_slot is not null then pitch_y_value else pitch_y end
    where match_id=m.id and player_id=(p_payload->>'player_on_id')::uuid;
   end if;
  else
   select * into ev from public.match_events where id=target and match_id=m.id for update;
   if not found then raise exception 'Event not found';end if;
   if p_kind='event.delete' then
    if ev.type='sub' and ev.deleted_at is null then
     if exists(select 1 from public.match_events where match_id=m.id and team_id=ev.team_id and type='sub' and deleted_at is null and applied_order>ev.applied_order) then raise exception 'Undo the latest substitution for this team first';end if;
     delete from public.match_lineups where match_id=m.id and team_id=ev.team_id;
     insert into public.match_lineups select * from jsonb_populate_recordset(null::public.match_lineups,coalesce(ev.lineup_before,'[]'::jsonb));
    end if;
    update public.match_events set deleted_at=clock_timestamp() where id=target;
   else
    if ev.deleted_at is not null then raise exception 'Deleted event cannot be edited';end if;
    if ev.type='sub' and (p_payload?'team_id' or p_payload?'player_id' or p_payload?'player_on_id') then raise exception 'Undo and re-log a substitution to change players';end if;
    update public.match_events set team_id=coalesce((p_payload->>'team_id')::uuid,team_id),player_id=case when p_payload?'player_id' then (p_payload->>'player_id')::uuid else player_id end,
    assist_player_id=case when p_payload?'assist_player_id' then (p_payload->>'assist_player_id')::uuid else assist_player_id end,
    recorded_at_full_time=case when p_payload?'minute' then false else recorded_at_full_time end,
    minute=coalesce((p_payload->>'minute')::int,minute),is_penalty=coalesce((p_payload->>'is_penalty')::boolean,is_penalty),is_own_goal=coalesce((p_payload->>'is_own_goal')::boolean,is_own_goal) where id=target;
   end if;
  end if;
 end if;
 insert into public.operation_receipts(id,tournament_id,user_id,kind,payload) values(p_id,p_tournament,auth.uid(),p_kind,p_payload) returning * into receipt;
 return jsonb_build_object('id',receipt.id,'applied_at',receipt.applied_at,'duplicate',false);
end $$;
revoke all on function public.apply_operation(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.apply_operation(uuid,uuid,text,jsonb) to authenticated;

create or replace function public.read_tournament(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'tournament',to_jsonb(t),'server_time',clock_timestamp(),
 'teams',coalesce((select jsonb_agg(x) from public.teams x where tournament_id=t.id),'[]'::jsonb),
 'players',coalesce((select jsonb_agg(p) from public.players p join public.teams tm on tm.id=p.team_id where tm.tournament_id=t.id),'[]'::jsonb),
 'matches',coalesce((
  select jsonb_agg(to_jsonb(x)||jsonb_build_object(
   'added_played_ms',m.added_played_ms,
   'home_unnamed_goalkeeper',m.home_unnamed_goalkeeper,
   'away_unnamed_goalkeeper',m.away_unnamed_goalkeeper,
   'home_playing_style',m.home_playing_style,
   'away_playing_style',m.away_playing_style
  ))
  from public.matches_v x join public.matches m on m.id=x.id where x.tournament_id=t.id
 ),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(e) from public.match_events e join public.matches m on m.id=e.match_id where m.tournament_id=t.id),'[]'::jsonb),
 'lineups',coalesce((select jsonb_agg(l) from public.match_lineups l join public.matches m on m.id=l.match_id where m.tournament_id=t.id),'[]'::jsonb),
 'potm',coalesce((select jsonb_agg(v) from public.potm_votes v join public.matches m on m.id=v.match_id where m.tournament_id=t.id),'[]'::jsonb),
 'weeklyTeams',coalesce((select jsonb_agg(x) from public.weekly_teams x where tournament_id=t.id),'[]'::jsonb),
 'audit',coalesce((select jsonb_agg(x) from (select id,match_id,action,"before","after",created_at from public.match_audit_log where tournament_id=t.id order by created_at desc limit 100) x),'[]'::jsonb),
 'serverStandings',coalesce((select jsonb_agg(x order by rank) from public.standings_v x where tournament_id=t.id),'[]'::jsonb),
 'serverStats',coalesce((select jsonb_agg(x) from public.player_stats_v x where tournament_id=t.id),'[]'::jsonb)
 ) from public.tournaments t where t.id=p_id
$$;
grant execute on function public.read_tournament(uuid) to anon,authenticated;

notify pgrst,'reload schema';
commit;
