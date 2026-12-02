begin;

alter table public.teams add column slogan text check(char_length(slogan) <= 100);

-- Keep queued team writes from older app versions compatible.
create or replace function public.apply_operation(p_id uuid,p_tournament uuid,p_kind text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt public.operation_receipts;m public.matches;ev public.match_events;target uuid;team uuid;item jsonb;before_data jsonb; begin
 if not public.can_score(p_tournament) then raise exception 'Scorer access required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 select * into receipt from public.operation_receipts where id=p_id;
 if found then
  if receipt.user_id<>auth.uid() or receipt.tournament_id<>p_tournament or receipt.kind<>p_kind or receipt.payload<>p_payload then raise exception 'Operation ID reused with different content';end if;
  return jsonb_build_object('id',receipt.id,'applied_at',receipt.applied_at,'duplicate',true);
 end if;
 if p_kind in ('tournament.defaults','team.save','player.save','squad.add','awards.save','lineup.save','match.save','match.patch','event.add','event.patch','event.delete','potm.save') is not true then raise exception 'Unknown operation';end if;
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
  select * into m from public.matches where id=case when p_kind='match.patch' then target else (p_payload->>'match_id')::uuid end and tournament_id=p_tournament for update;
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
  elsif p_kind='lineup.save' then
   if exists(select 1 from public.match_events where match_id=m.id and deleted_at is null) then raise exception 'Set lineups before logging events';end if;
   team=(p_payload->>'team_id')::uuid;if team not in(m.home_team_id,m.away_team_id) then raise exception 'Wrong lineup team';end if;
   delete from public.match_lineups where match_id=m.id and team_id=team;
   for item in select * from jsonb_array_elements(p_payload->'players') loop
    insert into public.match_lineups(match_id,team_id,player_id,role,slot,shirt_number,formation,played,is_captain) values(m.id,team,(item->>'player_id')::uuid,item->>'role',item->>'slot',(item->>'shirt_number')::int,coalesce(p_payload->>'formation','4-3-3'),item->>'role'='starter',coalesce((item->>'is_captain')::boolean,false));
   end loop;
  elsif p_kind='potm.save' then
   if m.status<>'finished' then raise exception 'Finish match before confirming Player of the Match';end if;
   if not exists(select 1 from public.players where id=(p_payload->>'player_id')::uuid and team_id in(m.home_team_id,m.away_team_id)) then raise exception 'Wrong Player of the Match';end if;
   if exists(select 1 from public.match_lineups where match_id=m.id and team_id=(select team_id from public.players where id=(p_payload->>'player_id')::uuid)) and not exists(select 1 from public.match_lineups where match_id=m.id and player_id=(p_payload->>'player_id')::uuid) then raise exception 'Player is not in lineup';end if;
   insert into public.potm_votes(id,match_id,player_id) values(target,m.id,(p_payload->>'player_id')::uuid) on conflict(match_id) do update set player_id=excluded.player_id,updated_at=clock_timestamp();
  elsif p_kind='event.add' then
   insert into public.match_events(id,match_id,team_id,player_id,assist_player_id,player_on_id,type,minute,period,is_penalty,is_own_goal,created_at)
   values(target,m.id,(p_payload->>'team_id')::uuid,(p_payload->>'player_id')::uuid,(p_payload->>'assist_player_id')::uuid,(p_payload->>'player_on_id')::uuid,p_payload->>'type',(p_payload->>'minute')::int,coalesce((p_payload->>'period')::int,1),coalesce((p_payload->>'is_penalty')::boolean,false),coalesce((p_payload->>'is_own_goal')::boolean,false),coalesce((p_payload->>'created_at')::timestamptz,clock_timestamp()));
   if p_payload->>'type'='sub' then
    update public.match_events set lineup_before=(select coalesce(jsonb_agg(to_jsonb(l)),'[]'::jsonb) from public.match_lineups l where l.match_id=m.id and l.team_id=(p_payload->>'team_id')::uuid) where id=target;
    update public.match_lineups set role='sub' where match_id=m.id and player_id=(p_payload->>'player_id')::uuid;
    update public.match_lineups set role='starter',played=true where match_id=m.id and player_id=(p_payload->>'player_on_id')::uuid;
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
    minute=coalesce((p_payload->>'minute')::int,minute),is_penalty=coalesce((p_payload->>'is_penalty')::boolean,is_penalty),is_own_goal=coalesce((p_payload->>'is_own_goal')::boolean,is_own_goal) where id=target;
   end if;
  end if;
 end if;
 insert into public.operation_receipts(id,tournament_id,user_id,kind,payload) values(p_id,p_tournament,auth.uid(),p_kind,p_payload) returning * into receipt;
 return jsonb_build_object('id',receipt.id,'applied_at',receipt.applied_at,'duplicate',false);
end $$;
revoke all on function public.apply_operation(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.apply_operation(uuid,uuid,text,jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('pitchside-media','pitchside-media',true,4194304,array['image/jpeg','image/png']);

-- The path includes the tournament and the target. Verify both against the
-- account and the actual team, player or match before permitting a write.
create function public.can_manage_pitchside_media(p_name text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare path text[] := string_to_array(p_name,'/');
 uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
 tournament uuid;
 entity uuid;
begin
 if array_length(path,1) is distinct from 4 or path[1] !~ uuid_pattern or path[3] !~ uuid_pattern then
  return false;
 end if;
 tournament := path[1]::uuid;
 entity := path[3]::uuid;
 if not public.is_tournament_admin(tournament) then return false; end if;
 case path[2]
  when 'crest' then
   return path[4]='crest.png' and exists(select 1 from public.teams where id=entity and tournament_id=tournament);
  when 'player' then
   return path[4]='photo.jpg' and exists(select 1 from public.players p join public.teams t on p.team_id=t.id where p.id=entity and t.tournament_id=tournament);
  when 'match' then
   return right(path[4],4)='.jpg' and left(path[4],-4) ~ uuid_pattern and exists(select 1 from public.matches where id=entity and tournament_id=tournament);
  else return false;
 end case;
end $$;
revoke all on function public.can_manage_pitchside_media(text) from public,anon;
grant execute on function public.can_manage_pitchside_media(text) to authenticated;

create policy pitchside_media_admin_select on storage.objects for select to authenticated
 using (bucket_id='pitchside-media' and public.can_manage_pitchside_media(name));
create policy pitchside_media_admin_insert on storage.objects for insert to authenticated
 with check (bucket_id='pitchside-media' and public.can_manage_pitchside_media(name));
create policy pitchside_media_admin_update on storage.objects for update to authenticated
 using (bucket_id='pitchside-media' and public.can_manage_pitchside_media(name))
 with check (bucket_id='pitchside-media' and public.can_manage_pitchside_media(name));
create policy pitchside_media_admin_delete on storage.objects for delete to authenticated
 using (bucket_id='pitchside-media' and public.can_manage_pitchside_media(name));

-- Viewer reads return only display metadata for this public bucket.
create function public.read_pitchside_media(p_tournament uuid,p_kind text,p_entity uuid default null)
returns table(path text, updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 select o.name,o.updated_at from storage.objects o
 where o.bucket_id='pitchside-media' and (
  (p_kind='crest' and split_part(o.name,'/',4)='crest.png') or
  (p_kind='player' and p_entity is not null and split_part(o.name,'/',4)='photo.jpg') or
  (p_kind='match' and p_entity is not null)
 ) and o.name like p_tournament::text || '/' || p_kind || '/' || coalesce(p_entity::text || '/','') || '%'
 order by o.created_at,o.name
$$;
revoke all on function public.read_pitchside_media(uuid,text,uuid) from public;
grant execute on function public.read_pitchside_media(uuid,text,uuid) to anon,authenticated;

notify pgrst,'reload schema';
commit;
