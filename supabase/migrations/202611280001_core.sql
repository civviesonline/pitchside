begin;
create extension if not exists pgcrypto;

create table public.tournaments (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
 season text not null default '2026/27', created_by uuid not null references auth.users(id),
 default_format text not null default 'two_halves' check(default_format in ('two_halves','single')),
 default_duration_minutes int not null default 25 check(default_duration_minutes between 1 and 120),
 halftime_minutes int not null default 5 check(halftime_minutes between 0 and 30), created_at timestamptz not null default now()
);
create table public.tournament_members (
 tournament_id uuid references public.tournaments on delete cascade, user_id uuid references auth.users on delete cascade,
 role text not null check(role in ('admin','scorer')), primary key(tournament_id,user_id)
);
create table public.teams (
 id uuid primary key, tournament_id uuid not null references public.tournaments on delete cascade,
 name text not null check(length(trim(name)) between 1 and 80), short_code text not null check(length(short_code) between 1 and 5),
 crest_color text not null default '#327561' check(crest_color ~ '^#[0-9a-fA-F]{6}$'), updated_at timestamptz not null default now(),
 unique(id,tournament_id)
);
create table public.players (
 id uuid primary key, team_id uuid not null references public.teams, name text not null check(length(trim(name)) between 1 and 80),
 shirt_number int check(shirt_number between 0 and 99), position text check(position in ('GK','DF','MF','FW')),
 is_captain boolean not null default false, sort_order int not null default 0, updated_at timestamptz not null default now(), unique(id,team_id)
);
create table public.matches (
 id uuid primary key, tournament_id uuid not null references public.tournaments,
 home_team_id uuid not null, away_team_id uuid not null, kickoff_at timestamptz not null, pitch text not null default 'Pitch 1', week int not null default 1 check(week>0),
 status text not null default 'scheduled' check(status in ('scheduled','live','finished')),
 format text not null default 'two_halves' check(format in ('two_halves','single')), duration_minutes int not null default 25 check(duration_minutes between 1 and 120),
 halftime_minutes int not null default 5 check(halftime_minutes between 0 and 30), period int not null default 1 check(period between 1 and 3),
 started_at timestamptz, half int not null default 1 check(half between 1 and 2),
 timer_state text not null default 'not_started' check(timer_state in ('not_started','running','paused','halftime','ended')),
 timer_started_at timestamptz, elapsed_ms bigint not null default 0 check(elapsed_ms>=0), added_time_minutes int not null default 0 check(added_time_minutes between 0 and 60),
 score_override_home int check(score_override_home between 0 and 99), score_override_away int check(score_override_away between 0 and 99),
 report_note text not null default '' check(length(report_note)<=280), updated_at timestamptz not null default now(),
 check(home_team_id<>away_team_id), check((score_override_home is null)=(score_override_away is null)),
 check(timer_state<>'running' or timer_started_at is not null),
 foreign key(home_team_id,tournament_id) references public.teams(id,tournament_id), foreign key(away_team_id,tournament_id) references public.teams(id,tournament_id)
);
create table public.match_events (
 id uuid primary key, match_id uuid not null references public.matches, team_id uuid not null references public.teams,
 player_id uuid, assist_player_id uuid, player_on_id uuid, type text not null check(type in ('goal','yellow','red','sub')),
 minute int not null check(minute between 0 and 300), period int not null default 1 check(period between 1 and 2),
 is_penalty boolean not null default false, is_own_goal boolean not null default false, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), deleted_at timestamptz,
 foreign key(player_id,team_id) references public.players(id,team_id), foreign key(assist_player_id,team_id) references public.players(id,team_id),
 foreign key(player_on_id,team_id) references public.players(id,team_id),
 check(player_id is null or assist_player_id is null or player_id<>assist_player_id),
 check(type='goal' or (not is_penalty and not is_own_goal and assist_player_id is null)),
 check(not is_own_goal or assist_player_id is null), check(type='sub' or player_on_id is null)
);
create table public.match_lineups (
 match_id uuid references public.matches, team_id uuid references public.teams, player_id uuid,
 role text not null check(role in ('starter','sub')), slot text, shirt_number int check(shirt_number between 0 and 99),
 formation text not null default '4-3-3', played boolean not null default false, is_captain boolean not null default false,
 primary key(match_id,team_id,player_id), foreign key(player_id,team_id) references public.players(id,team_id)
);
create table public.potm_votes (
 id uuid primary key, match_id uuid not null unique references public.matches, player_id uuid not null references public.players,
 updated_at timestamptz not null default now()
);
create table public.weekly_teams (
 id uuid primary key, tournament_id uuid not null references public.tournaments, week int not null check(week>=0),
 formation text not null default '4-3-3' check(formation in ('4-3-3','4-4-2','3-2-1')), slots jsonb not null check(jsonb_typeof(slots)='array'),
 updated_at timestamptz not null default now(), unique(tournament_id,week)
);
create table public.match_audit_log (
 id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments,
 match_id uuid references public.matches, user_id uuid references auth.users, action text not null,
 "before" jsonb, "after" jsonb, created_at timestamptz not null default clock_timestamp()
);
create table public.operation_receipts (
 id uuid primary key, tournament_id uuid not null references public.tournaments, user_id uuid not null references auth.users,
 kind text not null, payload jsonb not null, applied_at timestamptz not null default clock_timestamp()
);
create index on public.players(team_id);
create index on public.matches(tournament_id,kickoff_at);
create index on public.match_events(match_id,created_at);
create index on public.match_audit_log(match_id,created_at desc);

create function public.can_score(t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tournament_members where tournament_id=t and user_id=(select auth.uid()))
$$;
create function public.is_tournament_admin(t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tournament_members where tournament_id=t and user_id=(select auth.uid()) and role='admin')
$$;
revoke all on function public.can_score(uuid),public.is_tournament_admin(uuid) from public;
grant execute on function public.can_score(uuid),public.is_tournament_admin(uuid) to authenticated;

do $$ declare t text; begin
 foreach t in array array['tournaments','teams','players','matches','match_events','match_lineups','potm_votes','weekly_teams','match_audit_log'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy public_read on public.%I for select to anon,authenticated using(true)',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant select on public.%I to anon,authenticated',t);
 end loop;
end $$;
alter table public.tournament_members enable row level security;
alter table public.operation_receipts enable row level security;
revoke all on public.tournament_members,public.operation_receipts from anon,authenticated;
grant select on public.tournament_members,public.operation_receipts to authenticated;
create policy own_membership on public.tournament_members for select to authenticated using(user_id=(select auth.uid()));
create policy own_receipts on public.operation_receipts for select to authenticated using(user_id=(select auth.uid()));

create function public.create_tournament(p_id uuid,p_name text,p_season text) returns uuid language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in to host a tournament'; end if;
 insert into public.tournaments(id,name,season,created_by) values(p_id,btrim(p_name),p_season,auth.uid());
 insert into public.tournament_members values(p_id,auth.uid(),'admin'); return p_id;
end $$;
create function public.assign_scorer(p_tournament uuid,p_user uuid,p_role text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required'; end if;
 if p_role<>'scorer' then raise exception 'Only scorer assignment is supported'; end if;
 insert into public.tournament_members values(p_tournament,p_user,'scorer') on conflict(tournament_id,user_id) do nothing;
end $$;
create function public.server_now() returns timestamptz language sql volatile as $$ select clock_timestamp() $$;
revoke all on function public.create_tournament(uuid,text,text),public.assign_scorer(uuid,uuid,text) from public;
grant execute on function public.create_tournament(uuid,text,text),public.assign_scorer(uuid,uuid,text) to authenticated;
grant execute on function public.server_now() to anon,authenticated;

create function public.validate_event() returns trigger language plpgsql set search_path='' as $$
declare m public.matches; begin
 select * into m from public.matches where id=new.match_id;
 if new.team_id not in(m.home_team_id,m.away_team_id) then raise exception 'Team is not in this match'; end if;
 if exists(select 1 from public.match_lineups where match_id=new.match_id and team_id=new.team_id) then
  if exists(select 1 from (values(new.player_id),(new.assist_player_id),(new.player_on_id)) x(id) where id is not null and not exists(select 1 from public.match_lineups l where l.match_id=new.match_id and l.team_id=new.team_id and l.player_id=x.id)) then raise exception 'Player is not in this lineup'; end if;
 end if;
 if new.type='sub' and(new.player_id is null or new.player_on_id is null or new.player_id=new.player_on_id) then raise exception 'Choose different players off and on'; end if;
 new.updated_at=clock_timestamp();return new;
end $$;
create trigger validate_event before insert or update on public.match_events for each row execute function public.validate_event();
create function public.audit_match_change() returns trigger language plpgsql security definer set search_path='' as $$
declare t uuid;m uuid;begin
 if tg_table_name='matches' then m=new.id;else m=new.match_id;end if;
 select tournament_id into t from public.matches where id=m;
 insert into public.match_audit_log(tournament_id,match_id,user_id,action,"before","after")
 values(t,m,auth.uid(),tg_table_name||'.'||lower(tg_op),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
 return new;
end $$;
create trigger audit_match after insert or update on public.matches for each row execute function public.audit_match_change();
create trigger audit_event after insert or update on public.match_events for each row execute function public.audit_match_change();

-- All queued mutations pass this one authenticated, idempotent boundary.
create function public.apply_operation(p_id uuid,p_tournament uuid,p_kind text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt public.operation_receipts;m public.matches;ev public.match_events;target uuid;team uuid;item jsonb;before_data jsonb; begin
 if not public.can_score(p_tournament) then raise exception 'Scorer access required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 select * into receipt from public.operation_receipts where id=p_id;
 if found then
  if receipt.user_id<>auth.uid() or receipt.tournament_id<>p_tournament or receipt.kind<>p_kind or receipt.payload<>p_payload then raise exception 'Operation ID reused with different content';end if;
  return jsonb_build_object('id',receipt.id,'applied_at',receipt.applied_at,'duplicate',true);
 end if;
 if p_kind in ('team.save','player.save','awards.save','lineup.save','match.save','match.patch','event.add','event.patch','event.delete','potm.save') is not true then raise exception 'Unknown operation';end if;
 target=(p_payload->>'id')::uuid;
 if p_kind='team.save' then
  if exists(select 1 from public.teams where id=target and tournament_id<>p_tournament) then raise exception 'Wrong tournament';end if;
  insert into public.teams(id,tournament_id,name,short_code,crest_color) values(target,p_tournament,btrim(p_payload->>'name'),p_payload->>'short_code',coalesce(p_payload->>'crest_color','#327561'))
  on conflict(id) do update set name=excluded.name,short_code=excluded.short_code,crest_color=excluded.crest_color,updated_at=clock_timestamp();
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
    report_note=coalesce(p_payload->>'report_note',report_note),updated_at=clock_timestamp() where id=m.id;
  elsif p_kind='lineup.save' then
   team=(p_payload->>'team_id')::uuid;if team not in(m.home_team_id,m.away_team_id) then raise exception 'Wrong lineup team';end if;
   delete from public.match_lineups where match_id=m.id and team_id=team;
   for item in select * from jsonb_array_elements(p_payload->'players') loop
    insert into public.match_lineups(match_id,team_id,player_id,role,slot,shirt_number,formation,played,is_captain) values(m.id,team,(item->>'player_id')::uuid,item->>'role',item->>'slot',(item->>'shirt_number')::int,coalesce(p_payload->>'formation','4-3-3'),item->>'role'='starter',coalesce((item->>'is_captain')::boolean,false));
   end loop;
  elsif p_kind='potm.save' then
   if m.status<>'finished' then raise exception 'Finish match before confirming Player of the Match';end if;
   if not exists(select 1 from public.players where id=(p_payload->>'player_id')::uuid and team_id in(m.home_team_id,m.away_team_id)) then raise exception 'Wrong Player of the Match';end if;
   if exists(select 1 from public.match_lineups where match_id=m.id) and not exists(select 1 from public.match_lineups where match_id=m.id and player_id=(p_payload->>'player_id')::uuid) then raise exception 'Player is not in lineup';end if;
   insert into public.potm_votes(id,match_id,player_id) values(target,m.id,(p_payload->>'player_id')::uuid) on conflict(match_id) do update set player_id=excluded.player_id,updated_at=clock_timestamp();
  elsif p_kind='event.add' then
   insert into public.match_events(id,match_id,team_id,player_id,assist_player_id,player_on_id,type,minute,period,is_penalty,is_own_goal,created_at)
   values(target,m.id,(p_payload->>'team_id')::uuid,(p_payload->>'player_id')::uuid,(p_payload->>'assist_player_id')::uuid,(p_payload->>'player_on_id')::uuid,p_payload->>'type',(p_payload->>'minute')::int,coalesce((p_payload->>'period')::int,1),coalesce((p_payload->>'is_penalty')::boolean,false),coalesce((p_payload->>'is_own_goal')::boolean,false),coalesce((p_payload->>'created_at')::timestamptz,clock_timestamp()));
   if p_payload->>'type'='sub' then
    update public.match_lineups set role='sub' where match_id=m.id and player_id=(p_payload->>'player_id')::uuid;
    update public.match_lineups set role='starter',played=true where match_id=m.id and player_id=(p_payload->>'player_on_id')::uuid;
   end if;
  else
   select * into ev from public.match_events where id=target and match_id=m.id for update;
   if not found then raise exception 'Event not found';end if;
   if p_kind='event.delete' then update public.match_events set deleted_at=clock_timestamp() where id=target;
   else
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

create view public.matches_v with(security_invoker=true) as
 select m.*,h.name home_name,h.short_code home_code,h.crest_color home_color,a.name away_name,a.short_code away_code,a.crest_color away_color,
 coalesce(m.score_override_home,(select count(*)::int from public.match_events e where e.match_id=m.id and e.type='goal' and e.deleted_at is null and ((e.team_id=m.home_team_id and not e.is_own_goal)or(e.team_id=m.away_team_id and e.is_own_goal)))) home_score,
 coalesce(m.score_override_away,(select count(*)::int from public.match_events e where e.match_id=m.id and e.type='goal' and e.deleted_at is null and ((e.team_id=m.away_team_id and not e.is_own_goal)or(e.team_id=m.home_team_id and e.is_own_goal)))) away_score
 from public.matches m join public.teams h on h.id=m.home_team_id join public.teams a on a.id=m.away_team_id;
create view public.standings_v with(security_invoker=true) as
 with results as(
 select tournament_id,home_team_id team_id,home_score gf,away_score ga from public.matches_v where status='finished'
 union all select tournament_id,away_team_id,away_score,home_score from public.matches_v where status='finished'
 ), totals as(select t.tournament_id,t.id team_id,t.name,t.short_code,t.crest_color,count(r.team_id)::int played,
 count(*) filter(where r.gf>r.ga)::int won,count(*) filter(where r.gf=r.ga)::int drawn,count(*) filter(where r.gf<r.ga)::int lost,
 coalesce(sum(r.gf),0)::int goals_for,coalesce(sum(r.ga),0)::int goals_against,coalesce(sum(r.gf-r.ga),0)::int goal_difference,
 coalesce(sum(case when r.gf>r.ga then 3 when r.gf=r.ga then 1 else 0 end),0)::int points
 from public.teams t left join results r on r.team_id=t.id group by t.id)
 select *,row_number() over(partition by tournament_id order by points desc,goal_difference desc,goals_for desc,name,team_id)::int rank from totals;
create view public.player_match_points_v with(security_invoker=true) as
 select p.id player_id,p.team_id,p.name,p.position,p.shirt_number,t.tournament_id,m.id match_id,m.week,
 (select count(*)::int from public.match_events e where e.match_id=m.id and e.player_id=p.id and e.type='goal' and not e.is_own_goal and e.deleted_at is null and m.score_override_home is null) goals,
 (select count(*)::int from public.match_events e where e.match_id=m.id and e.assist_player_id=p.id and e.type='goal' and e.deleted_at is null and m.score_override_home is null) assists,
 exists(select 1 from public.potm_votes v where v.match_id=m.id and v.player_id=p.id)::int potm,
 (p.position in('GK','DF') and case when p.team_id=m.home_team_id then m.away_score=0 else m.home_score=0 end and
 (not exists(select 1 from public.match_lineups l where l.match_id=m.id and l.team_id=p.team_id) or exists(select 1 from public.match_lineups l where l.match_id=m.id and l.player_id=p.id and l.played)))::int clean_sheet
 from public.players p join public.teams t on t.id=p.team_id join public.matches_v m on p.team_id in(m.home_team_id,m.away_team_id) and m.status='finished';
create view public.player_stats_v with(security_invoker=true) as
 select p.*,t.tournament_id,t.name team_name,t.crest_color,coalesce(sum(s.goals),0)::int goals,coalesce(sum(s.assists),0)::int assists,
 coalesce(sum(s.potm),0)::int potm,coalesce(sum(s.clean_sheet),0)::int clean_sheets,
 coalesce(sum(s.goals*3+s.assists*2+s.potm*3+coalesce(s.clean_sheet,0)*2),0)::int points
 from public.players p join public.teams t on t.id=p.team_id left join public.player_match_points_v s on s.player_id=p.id group by p.id,t.id;
create view public.match_report_v with(security_invoker=true) as
 select m.*,
 coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('player_name',p.name,'assist_name',a.name,'player_on_name',n.name) order by e.minute,e.created_at) from public.match_events e left join public.players p on p.id=e.player_id left join public.players a on a.id=e.assist_player_id left join public.players n on n.id=e.player_on_id where e.match_id=m.id and e.deleted_at is null),'[]'::jsonb) events,
 coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object('name',p.name,'position',p.position)) from public.match_lineups l join public.players p on p.id=l.player_id where l.match_id=m.id),'[]'::jsonb) lineups,
 (select jsonb_build_object('player_id',p.id,'name',p.name,'goals',(select count(*) from public.match_events e where e.match_id=m.id and e.player_id=p.id and e.type='goal' and not e.is_own_goal and e.deleted_at is null),'assists',(select count(*) from public.match_events e where e.match_id=m.id and e.assist_player_id=p.id and e.type='goal' and e.deleted_at is null)) from public.potm_votes v join public.players p on p.id=v.player_id where v.match_id=m.id) potm,
 (select row_to_json(s) from public.standings_v s where s.team_id=m.home_team_id) home_standing,
 (select row_to_json(s) from public.standings_v s where s.team_id=m.away_team_id) away_standing
 from public.matches_v m;
grant select on public.matches_v,public.standings_v,public.player_match_points_v,public.player_stats_v,public.match_report_v to anon,authenticated;

do $$ declare t text;begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['tournaments','teams','players','matches','match_events','match_lineups','match_audit_log','potm_votes','weekly_teams'] loop
   execute format('alter publication supabase_realtime add table public.%I',t);
  end loop;
 end if;
end $$;
commit;
