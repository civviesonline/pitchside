begin;

create table public.team_registration_links (
 id uuid primary key default gen_random_uuid(),
 tournament_id uuid not null references public.tournaments on delete cascade,
 token_hash bytea not null unique,
 status text not null default 'open' check (status in ('open','pending','approved','rejected','revoked')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now() + interval '14 days'),
 submitted_at timestamptz,
 label text,
 team_name text,
 short_code text,
 slogan text,
 players jsonb,
 crest_base64 text,
 team_id uuid references public.teams on delete set null
);
create index on public.team_registration_links(tournament_id,created_at desc);
alter table public.team_registration_links enable row level security;
revoke all on public.team_registration_links from public,anon,authenticated;

-- Only publish this compact image once the team is approved. Keep it out of match snapshots.
alter table public.teams add column registration_crest boolean not null default false;
create table public.team_registration_crests (
 team_id uuid primary key references public.teams on delete cascade,
 image_base64 text not null
);
alter table public.team_registration_crests enable row level security;
revoke all on public.team_registration_crests from public,anon,authenticated;

create function public.create_team_registration_link(p_tournament uuid)
returns text language plpgsql security definer set search_path='' as $$
declare secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 if (select count(*) from public.team_registration_links where tournament_id=p_tournament and (status='pending' or (status='open' and expires_at>now()))) >= 100 then
  raise exception 'Review a submission or close an unused link before creating another';
 end if;
 insert into public.team_registration_links(tournament_id,token_hash)
 values(p_tournament,sha256(convert_to(secret,'UTF8')));
 return secret;
end $$;

create function public.team_registration_info(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('tournament',t.name,'status',
  case when r.status='open' and r.expires_at<=now() then 'expired' else r.status end)
 from public.team_registration_links r join public.tournaments t on t.id=r.tournament_id
 where p_token ~ '^[0-9a-f]{64}$' and r.token_hash=sha256(convert_to(p_token,'UTF8'))
$$;

-- Shared validation for captain submissions and organizer corrections.
create function public.validate_registration_fields(p_name text,p_code text,p_slogan text,p_players jsonb,p_crest_base64 text)
returns jsonb language plpgsql immutable set search_path='' as $$
declare roster jsonb;
begin
 if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then raise exception 'Enter a team name up to 80 characters'; end if;
 if p_code is null or upper(btrim(p_code)) !~ '^[A-Z0-9]{1,5}$' then raise exception 'Use 1 to 5 letters or numbers for the short code'; end if;
 if char_length(btrim(p_slogan))>100 then raise exception 'Use at most 100 characters for the slogan'; end if;
 if jsonb_typeof(p_players) is distinct from 'array' then raise exception 'Enter a list of player names'; end if;
 if jsonb_array_length(p_players) not between 1 and 15 then raise exception 'Enter 1 to 15 players'; end if;
 if exists(select 1 from jsonb_array_elements(p_players) as x(item) where jsonb_typeof(item)<>'string' or char_length(btrim(item#>>'{}')) not between 1 and 80) then
  raise exception 'Enter player names up to 80 characters each';
 end if;
 select jsonb_agg(btrim(item#>>'{}') order by slot) into roster
 from jsonb_array_elements(p_players) with ordinality as x(item,slot);
 if p_crest_base64 is not null then
  if length(p_crest_base64) not between 12 and 220000 or p_crest_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Choose a smaller PNG crest'; end if;
  if substring(decode(p_crest_base64,'base64') from 1 for 8)<>decode('89504e470d0a1a0a','hex') then raise exception 'Choose a PNG crest'; end if;
 end if;
 return roster;
end $$;
revoke all on function public.validate_registration_fields(text,text,text,jsonb,text) from public,anon,authenticated;

create function public.submit_team_registration(p_token text,p_name text,p_code text,p_slogan text,p_players jsonb,p_crest_base64 text)
returns void language plpgsql security definer set search_path='' as $$
declare submission public.team_registration_links%rowtype;
 roster jsonb;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Registration link is invalid'; end if;
 select * into submission from public.team_registration_links where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
 if not found then raise exception 'Registration link is invalid'; end if;
 if submission.status='pending' then return; end if;
 if submission.status<>'open' or submission.expires_at<=now() then raise exception 'Registration link is closed or expired'; end if;
 roster := public.validate_registration_fields(p_name,p_code,p_slogan,p_players,p_crest_base64);
 update public.team_registration_links set status='pending',submitted_at=clock_timestamp(),
  team_name=btrim(p_name),short_code=upper(btrim(p_code)),slogan=nullif(btrim(p_slogan),''),players=roster,crest_base64=p_crest_base64
 where id=submission.id;
end $$;

create function public.list_team_registrations(p_tournament uuid)
returns table(id uuid,status text,created_at timestamptz,expires_at timestamptz,label text,team_name text,short_code text,slogan text,players jsonb,has_crest boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 return query select r.id,r.status,r.created_at,r.expires_at,r.label,r.team_name,r.short_code,r.slogan,r.players,r.crest_base64 is not null
 from public.team_registration_links r where r.tournament_id=p_tournament
  and (r.status='pending' or (r.status='open' and r.expires_at>now()))
 order by case when r.status='pending' then 0 else 1 end,r.created_at desc;
end $$;

create function public.review_registration_crest(p_tournament uuid,p_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 return (select crest_base64 from public.team_registration_links where id=p_id and tournament_id=p_tournament and status='pending');
end $$;

create function public.edit_registration_link(p_tournament uuid,p_id uuid,p_label text,p_days int)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 if char_length(btrim(p_label))>80 then raise exception 'Use at most 80 characters for the link label'; end if;
 if p_days is not null and p_days not between 1 and 30 then raise exception 'Use 1 to 30 days'; end if;
 update public.team_registration_links set label=nullif(btrim(p_label),''),
  expires_at=case when p_days is null then expires_at else now()+make_interval(days=>p_days) end
 where id=p_id and tournament_id=p_tournament and status='open' and expires_at>now();
 if not found then raise exception 'This link has already been used or closed'; end if;
end $$;

create function public.edit_team_registration(p_tournament uuid,p_id uuid,p_name text,p_code text,p_slogan text,p_players jsonb,p_change_crest boolean,p_crest_base64 text)
returns void language plpgsql security definer set search_path='' as $$
declare roster jsonb;
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 roster := public.validate_registration_fields(p_name,p_code,p_slogan,p_players,p_crest_base64);
 update public.team_registration_links set team_name=btrim(p_name),short_code=upper(btrim(p_code)),
  slogan=nullif(btrim(p_slogan),''),players=roster,crest_base64=case when p_change_crest then p_crest_base64 else crest_base64 end
 where id=p_id and tournament_id=p_tournament and status='pending';
 if not found then raise exception 'This submission has already been reviewed'; end if;
end $$;

create function public.review_team_registration(p_tournament uuid,p_id uuid,p_decision text)
returns uuid language plpgsql security definer set search_path='' as $$
declare submission public.team_registration_links%rowtype;
 approved_team uuid;
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 select * into submission from public.team_registration_links r where r.id=p_id and r.tournament_id=p_tournament for update;
 if not found then raise exception 'Registration not found'; end if;
 if p_decision='revoke' and submission.status in ('open','revoked') then
  update public.team_registration_links set status='revoked' where id=p_id;
  return null;
 end if;
 if p_decision='reject' and submission.status in ('pending','rejected') then
  update public.team_registration_links set status='rejected',team_name=null,short_code=null,slogan=null,players=null,crest_base64=null where id=p_id;
  return null;
 end if;
 if p_decision='approve' and submission.status='approved' then return submission.team_id; end if;
 if p_decision is distinct from 'approve' or submission.status<>'pending' then raise exception 'This registration cannot be changed'; end if;
 if exists(select 1 from public.teams t where t.tournament_id=p_tournament and
   (lower(t.name)=lower(submission.team_name) or upper(t.short_code)=submission.short_code)) then
  raise exception 'A team already uses this name or short code';
 end if;
 approved_team := gen_random_uuid();
 insert into public.teams(id,tournament_id,name,short_code,slogan,crest_color,registration_crest)
 values(approved_team,p_tournament,submission.team_name,submission.short_code,submission.slogan,'#327561',submission.crest_base64 is not null);
 insert into public.players(id,team_id,name,sort_order)
 select gen_random_uuid(),approved_team,player_name,(slot-1)::int
 from jsonb_array_elements_text(submission.players) with ordinality as x(player_name,slot);
 if submission.crest_base64 is not null then
  insert into public.team_registration_crests(team_id,image_base64) values(approved_team,submission.crest_base64);
 end if;
 update public.team_registration_links set status='approved',team_id=approved_team,team_name=null,short_code=null,slogan=null,players=null,crest_base64=null where id=p_id;
 return approved_team;
end $$;

create function public.read_registration_crest(p_team uuid)
returns text language sql stable security definer set search_path='' as $$
 select image_base64 from public.team_registration_crests where team_id=p_team
$$;

create function public.remove_registration_crest(p_tournament uuid,p_team uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_tournament_admin(p_tournament) then raise exception 'Tournament admin required' using errcode='42501'; end if;
 update public.teams set registration_crest=false,updated_at=clock_timestamp() where id=p_team and tournament_id=p_tournament;
 if not found then raise exception 'Team not found'; end if;
 delete from public.team_registration_crests where team_id=p_team;
end $$;

revoke all on function public.create_team_registration_link(uuid),public.list_team_registrations(uuid),public.review_team_registration(uuid,uuid,text),public.review_registration_crest(uuid,uuid),public.remove_registration_crest(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_team_registration_link(uuid),public.list_team_registrations(uuid),public.review_team_registration(uuid,uuid,text),public.review_registration_crest(uuid,uuid),public.remove_registration_crest(uuid,uuid) to authenticated;
revoke all on function public.edit_registration_link(uuid,uuid,text,int),public.edit_team_registration(uuid,uuid,text,text,text,jsonb,boolean,text) from public,anon,authenticated;
grant execute on function public.edit_registration_link(uuid,uuid,text,int),public.edit_team_registration(uuid,uuid,text,text,text,jsonb,boolean,text) to authenticated;
revoke all on function public.team_registration_info(text),public.submit_team_registration(text,text,text,text,jsonb,text),public.read_registration_crest(uuid) from public,anon,authenticated;
grant execute on function public.team_registration_info(text),public.submit_team_registration(text,text,text,text,jsonb,text),public.read_registration_crest(uuid) to anon,authenticated;

notify pgrst,'reload schema';
commit;
