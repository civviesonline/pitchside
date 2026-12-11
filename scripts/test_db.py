"""Runs only against the dedicated disposable local PostgreSQL cluster."""
import json
from datetime import datetime
from pathlib import Path
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[1]
BASE = ['psql','-X','-qAt','-h','/tmp/pitchside-db-socket','-p','55435','-v','ON_ERROR_STOP=1']
def run(db,sql=None,file=None,fail=False):
    r=subprocess.run(BASE+['-d',db]+(['-f',str(file)] if file else ['-c',sql]),capture_output=True,text=True)
    if fail: assert r.returncode != 0, 'Expected database rejection'
    else: assert r.returncode == 0,r.stderr[-4000:]
    return r.stdout.strip()
assert run('postgres','show data_directory')=='/tmp/pitchside-pg','Refusing another cluster'
run('postgres',"do $$begin if not exists(select from pg_roles where rolname='anon') then create role anon;end if;if not exists(select from pg_roles where rolname='authenticated') then create role authenticated;end if;end$$")
db='pitchside_test_'+uuid.uuid4().hex[:12]
run('postgres',f"create database {db} template template0 encoding 'UTF8'")
try:
    q=lambda s,**kw:run(db,s,**kw)
    q("create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon;")
    # Minimal Storage catalogue for exercising the production RLS predicates.
    q("""
        create schema storage;
        create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        create table storage.objects(bucket_id text,name text,created_at timestamptz default now(),updated_at timestamptz default now(),primary key(bucket_id,name));
        alter table storage.objects enable row level security;
        grant usage on schema storage to authenticated,anon;
        grant select,insert,update,delete on storage.objects to authenticated,anon;
    """)
    for f in sorted((ROOT/'supabase/migrations').glob('*.sql')):run(db,file=f)
    ids=[str(uuid.uuid4()) for _ in range(14)]
    owner,other,scorer,t1,t2,a,b,c,p1,p2,p3,m,e1,e2=ids
    q(f"insert into auth.users values('{owner}','owner@example.invalid'),('{other}','viewer@example.invalid'),('{scorer}','scorer@example.invalid')")
    def auth(sql,user=owner,fail=False):return q(f"set role authenticated;set request.jwt.claim.sub='{user}';"+sql,fail=fail)
    auth(f"select public.create_tournament('{t1}','Local test','2026')")
    auth(f"select public.create_tournament('{t2}','Other tournament','2026')",other)
    sunday, sunday_match = (str(uuid.uuid4()) for _ in range(2))
    sunday_setup = dict(name="Sunday football", pitch="Pitch 2", format="single",
                        duration_minutes=40, halftime_minutes=0,
                        home_name="Team A", away_name="Team B",
                        home_players=["Alex", "Bea"], away_players=["Cam"])
    def sunday_call(setup):
        body = json.dumps(setup).replace("'", "''")
        return f"select public.create_sunday_match('{sunday}','{sunday_match}','{body}'::jsonb)"
    q("set role anon;" + sunday_call(sunday_setup), fail=True)
    auth(sunday_call(dict(sunday_setup, home_players=[" "])), fail=True)
    assert q(f"select count(*) from public.tournaments where id='{sunday}'") == "0"
    sunday_data = json.loads(auth(sunday_call(sunday_setup)))
    assert sunday_data["tournament"]["is_sunday_match"]
    assert [m["id"] for m in sunday_data["matches"]] == [sunday_match]
    assert sunday_data["matches"][0]["duration_minutes"] == 40
    assert sorted(p["name"] for p in sunday_data["players"]) == ["Alex", "Bea", "Cam"]
    assert len(json.loads(auth(sunday_call(sunday_setup)))["players"]) == 3
    auth(sunday_call(sunday_setup), user=other, fail=True)
    assert q(f"select count(*) from public.matches where tournament_id='{t1}'") == "0"
    print("PASS: standalone match creates assigned rosters atomically and retries once")
    regular_id, payment_id, duplicate_id, regular_exhibition, regular_match = (
        str(uuid.uuid4()) for _ in range(5)
    )
    whatsapp = "+12025550101"
    register_regular = (
        f"select public.save_sunday_league_player('{regular_id}',"
        f"'Sunday Regular','{whatsapp}','GK',1,true)"
    )
    q("set role anon;" + register_regular, fail=True)
    auth(register_regular)
    auth(register_regular, user=other, fail=True)
    assert auth("select count(*) from public.sunday_league_players", other) == "0"
    q("set role anon;select * from public.sunday_league_players", fail=True)

    def regular_match_call(exhibition_id, match_id, **changes):
        setup = dict(sunday_setup, side_size=6, home_players=[], away_players=[],
                     home_sunday_players=[regular_id], away_sunday_players=[])
        setup.update(changes)
        body = json.dumps(setup).replace("'", "''")
        return f"select public.create_sunday_match('{exhibition_id}','{match_id}','{body}'::jsonb)"

    call = regular_match_call(regular_exhibition, regular_match)
    auth(call, user=other, fail=True)
    auth(regular_match_call(regular_exhibition, regular_match, away_sunday_players=[regular_id]), fail=True)
    assert q(f"select count(*) from public.tournaments where id='{regular_exhibition}'") == "0"
    new_match = json.loads(auth(call))
    assert len(new_match["players"]) == 1 and new_match["players"][0]["name"] == "Sunday Regular"
    assert new_match["players"][0]["position"] == "GK" and new_match["players"][0]["shirt_number"] == 1
    public_match = q(f"set role anon;select public.read_tournament('{regular_exhibition}')")
    assert whatsapp not in public_match and "whatsapp_phone" not in public_match and regular_id not in public_match

    def payment_call(id=payment_id, amount="5000.25"):
        return (f"select to_jsonb(public.record_sunday_league_dues('{id}','{regular_id}',"
                f"'2026-12-01',{amount},'NGN','2026-12-07'))")
    q("set role anon;" + payment_call(), fail=True)
    auth(payment_call(), user=other, fail=True)
    auth(payment_call(amount="5000.251"), fail=True)
    payment = json.loads(auth(payment_call()))
    assert payment["id"] == payment_id and payment["amount"] == 5000.25
    assert json.loads(auth(payment_call())) == payment
    auth(payment_call(amount="6000"), fail=True)
    auth(payment_call(duplicate_id), fail=True)
    assert auth("select count(*) from public.sunday_league_dues", other) == "0"
    q("set role anon;select * from public.sunday_league_dues", fail=True)
    auth(f"update public.sunday_league_dues set amount=1 where id='{payment_id}'",fail=True)
    void_call = f"select public.void_sunday_league_dues('{payment_id}')"
    auth(void_call, user=other, fail=True)
    auth(void_call)
    assert json.loads(auth(payment_call()))["voided_at"]
    assert json.loads(auth(payment_call(duplicate_id)))["id"] == duplicate_id
    assert auth("select count(*) from public.sunday_league_dues") == "2"

    auth(register_regular.replace("'Sunday Regular'","'Archived Regular'").replace(",1,true",",1,false"))
    assert json.loads(auth(call))["players"][0]["name"] == "Sunday Regular"
    assert json.loads(auth(payment_call(duplicate_id)))["player_name"] == "Sunday Regular"
    auth(regular_match_call(str(uuid.uuid4()), str(uuid.uuid4())), fail=True)
    print("PASS: Sunday League roster ownership, public match fields, monthly receipt retry, duplicate and void history")
    auth(f"select public.assign_scorer('{t1}','{scorer}','scorer')")
    def op(kind,payload,t=t1,user=owner,oid=None,fail=False):
        oid=oid or str(uuid.uuid4());body=json.dumps(payload).replace("'","''")
        return auth(f"select public.apply_operation('{oid}','{t}','{kind}','{body}'::jsonb)",user,fail)
    for id,name,t,user in [(a,'Home',t1,owner),(b,'Away',t1,owner),(c,'Foreign',t2,other)]:op('team.save',dict(id=id,name=name,short_code=name[:3]),t,user)
    for id,team,position in [(p1,a,'FW'),(p2,b,'DF'),(p3,c,'GK')]:op('player.save',dict(id=id,team_id=team,name='Local player',position=position)) if team!=c else op('player.save',dict(id=id,team_id=team,name='Foreign player',position=position),t2,other)
    profile_id, exhibition_id, exhibition_match = (str(uuid.uuid4()) for _ in range(3))
    profile = dict(name="Sunday Cup", season="2026/27", organizer="League committee",
                   venue="Ground 1", start_date="2026-12-13", end_date="2027-01-24",
                   description="A six-player competition", rules="Rolling substitutions",
                   team_target=8, players_per_side=6, default_format="two_halves",
                   default_duration_minutes=20, halftime_minutes=5)
    def profile_call(value, create=True):
        body = json.dumps(value).replace("'", "''")
        return f"select public.save_tournament_profile('{profile_id}','{body}'::jsonb,{str(create).lower()})"
    q("set role anon;" + profile_call(profile), fail=True)
    auth(profile_call(dict(profile, players_per_side=1)), fail=True)
    assert q(f"select count(*) from public.tournaments where id='{profile_id}'") == "0"
    created = json.loads(auth(profile_call(profile)))["tournament"]
    assert created["details"]["players_per_side"] == 6
    assert created["details"]["rules"] == "Rolling substitutions"
    assert created["default_duration_minutes"] == 20
    assert q(f"select role from public.tournament_members where tournament_id='{profile_id}' and user_id='{owner}'") == "admin"
    assert json.loads(auth(profile_call(dict(profile, name="Retry"))))["tournament"]["name"] == "Sunday Cup"
    auth(profile_call(profile, False), user=other, fail=True)
    edited = json.loads(auth(profile_call(dict(profile, venue="Ground 2"), False)))["tournament"]
    assert edited["details"]["venue"] == "Ground 2"
    assert json.loads(q(f"set role anon;select public.read_tournament('{profile_id}')"))["tournament"]["details"]["venue"] == "Ground 2"
    print("PASS: public tournament profiles persist, with idempotent hosting and admin-only changes")

    def exhibition_call(**changes):
        setup = dict(sunday_setup, side_size=6, home_players=["Walk-in"], away_players=[],
                     home_registered=[p1, p3], away_registered=[])
        setup.update(changes)
        body = json.dumps(setup).replace("'", "''")
        return f"select public.create_sunday_match('{exhibition_id}','{exhibition_match}','{body}'::jsonb)"
    auth(exhibition_call(away_registered=[p1]), fail=True)
    auth(exhibition_call(home_registered=[str(uuid.uuid4())]), fail=True)
    assert q(f"select count(*) from public.tournaments where id='{exhibition_id}'") == "0"
    exhibition = json.loads(auth(exhibition_call()))
    match = exhibition["matches"][0]
    assert exhibition["tournament"]["details"]["players_per_side"] == 6
    assert not match["home_unnamed_goalkeeper"] and match["away_unnamed_goalkeeper"]
    assert sorted(p["name"] for p in exhibition["players"]) == ["Foreign player", "Local player", "Walk-in"]
    assert all(p["id"] not in (p1, p3) for p in exhibition["players"])
    assert all(l["role"] == "starter" and l["played"] for l in exhibition["lineups"])
    assert any(l["slot"] == "GK" for l in exhibition["lineups"])
    assert len(json.loads(auth(exhibition_call()))["players"]) == 3
    print("PASS: exhibition uses registered players, keeps a default-only side, and isolates appearances")
    op('match.save',dict(id=m,home_team_id=a,away_team_id=b,kickoff_at='2026-12-01T14:00:00Z'))
    op('team.save',dict(id=a,name='Home',short_code='HOM',slogan='  One team  '))
    op('team.save',dict(id=a,name='Home',short_code='HOM'))
    assert q(f"select slogan from public.teams where id='{a}'")=='One team'
    op('team.save',dict(id=a,name='Home',short_code='HOM',slogan='x'*101),fail=True)
    op('team.save',dict(id=a,name='Home',short_code='HOM',slogan=None))
    assert q(f"select slogan is null from public.teams where id='{a}'")=='t'
    squad=[dict(id=str(uuid.uuid4()),name=f'Player {n}') for n in range(1,16)]
    batch=dict(id=a,players=squad)
    batch_id=str(uuid.uuid4())
    op('squad.add',batch,oid=batch_id)
    assert json.loads(op('squad.add',batch,oid=batch_id))['duplicate']
    assert q(f"select count(*) from public.players where team_id='{a}'")=='16'
    op('squad.add',dict(id=c,players=squad),fail=True)
    op('squad.add',dict(id=a,players=[dict(id=str(uuid.uuid4()),name='Valid'),dict(id=str(uuid.uuid4()),name=' ')]),fail=True)
    assert q(f"select count(*) from public.players where team_id='{a}'")=='16'
    print('PASS: team slogans preserve old writes; 15-player registration is atomic and idempotent')

    def insert_image(path):
        return f"insert into storage.objects(bucket_id,name) values('pitchside-media','{path}')"
    crest=f'{t1}/crest/{a}/crest.png'
    portrait=f'{t1}/player/{p1}/photo.jpg'
    photos=[f'{t1}/match/{m}/{uuid.uuid4()}.jpg' for _ in range(7)]
    auth(insert_image(crest),user=scorer,fail=True)
    q('set role anon;'+insert_image(crest),fail=True)
    auth(insert_image(f'{t2}/crest/{c}/crest.png'),fail=True)
    auth(insert_image(f'{t1}/player/{p3}/photo.jpg'),fail=True)
    auth(insert_image(f'{t1}/crest/{a}/invalid.svg'),fail=True)
    auth(insert_image('invalid/crest/path/crest.png'),fail=True)
    for path in [crest,portrait,*photos]:
        auth(insert_image(path))
    auth(insert_image(crest)+" on conflict(bucket_id,name) do update set updated_at=clock_timestamp()")
    assert q(f"set role anon;select count(*) from public.read_pitchside_media('{t1}','match','{m}')")=='7'
    assert q(f"set role anon;select count(*) from public.read_pitchside_media('{t2}','match','{m}')")=='0'
    assert q(f"set role anon;select path from public.read_pitchside_media('{t1}','crest')")==crest
    assert q(f"set role anon;select path from public.read_pitchside_media('{t1}','player','{p1}')")==portrait
    assert q(f"set role anon;select player_id||':'||path from public.read_team_portraits('{t1}','{a}')")==f'{p1}:{portrait}'
    assert q(f"set role anon;select count(*) from public.read_team_portraits('{t1}','{b}')")=='0'
    assert q(f"set role anon;select count(*) from public.read_team_portraits('{t2}','{a}')")=='0'
    auth(f"update storage.objects set name='{t2}/crest/{c}/crest.png' where name='{crest}'",fail=True)
    auth(f"delete from storage.objects where name='{portrait}'",user=scorer)
    assert q(f"select count(*) from storage.objects where name='{portrait}'")=='1'
    auth(f"delete from storage.objects where name='{portrait}'")
    assert q(f"select count(*) from storage.objects where name='{portrait}'")=='0'
    assert q(f"set role anon;select count(*) from public.read_team_portraits('{t1}','{a}')")=='0'
    print('PASS: public gallery metadata, scoped admin uploads, crest replacement and photo removal')
    payload=dict(id=e1,match_id=m,team_id=a,type='goal',minute=10,player_id=p1)
    oid=str(uuid.uuid4());op('event.add',payload,oid=oid,user=scorer)
    assert json.loads(op('event.add',payload,oid=oid,user=scorer))['duplicate']
    assert q(f"select count(*) from public.match_events where id='{e1}'")=='1'
    op('event.add',{**payload,'minute':12},oid=oid,user=scorer,fail=True)
    op('event.add',{**payload,'id':e2,'team_id':b,'player_id':p2,'is_own_goal':True})
    op('match.patch',dict(id=m,status='live'))
    rename = f"select public.rename_tournament('{t1}', E' \t Boxing Day Cup \n ')"
    q("set role anon;" + rename, fail=True)
    auth(rename, user=scorer, fail=True)
    auth(rename, user=other, fail=True)
    auth(f"select public.rename_tournament('{t1}', '   ')", fail=True)
    auth(f"select public.rename_tournament('{t1}', repeat('a', 101))", fail=True)
    assert auth(rename) == 'Boxing Day Cup'
    renamed = json.loads(q(f"set role anon;select public.read_tournament('{t1}')"))
    assert renamed['tournament']['id'] == t1 and renamed['tournament']['name'] == 'Boxing Day Cup'
    assert [(match['id'], match['status'], match['home_score']) for match in renamed['matches']] == [(m, 'live', 2)]
    assert q(f"select name from public.tournaments where id='{t2}'") == 'Other tournament'
    print('PASS: admin renames an ongoing tournament while preserving its live match and score')
    op('match.patch',dict(id=m,status='finished',timer_state='ended',period=3))
    assert q(f"select home_score||':'||away_score from public.matches_v where id='{m}'")=='2:0'
    assert q(f"select points from public.standings_v where team_id='{a}'")=='3'
    op('event.delete',dict(id=e1,match_id=m))
    assert q(f"select home_score from public.matches_v where id='{m}'")=='1'
    assert q(f"select goals from public.player_stats_v where id='{p1}'")=='0'
    op('match.patch',dict(id=m,score_override_home=0,score_override_away=2))
    assert q(f"select points from public.standings_v where team_id='{b}'")=='3'
    assert int(q(f"select count(*) from public.match_audit_log where match_id='{m}'"))>=6
    print('PASS: derived own-goal/deletion/override scores, corrected standings, audit and idempotent retry')
    q(f"set role anon;select count(*) from public.matches_v")
    q(f"set role anon;insert into public.match_events(id,match_id,team_id,type,minute)values(gen_random_uuid(),'{m}','{a}','goal',1)",fail=True)
    auth(f"update public.matches set status='live' where id='{m}'",fail=True)
    op('match.patch',dict(id=m,report_note='unauthorized'),user=other,fail=True)
    op('team.save',dict(id=c,name='Attack',short_code='BAD'),fail=True)
    op('event.add',dict(id=str(uuid.uuid4()),match_id=m,team_id=a,player_id=p3,type='goal',minute=1),fail=True)
    auth(f"select public.assign_scorer('{t1}','{other}','scorer')",user=scorer,fail=True)
    assert auth("select count(*) from public.operation_receipts",user=other)=='2'
    q("set role anon;select * from public.operation_receipts",fail=True)
    snapshot=json.loads(q(f"set role anon;select public.read_tournament('{t1}')"))
    assert snapshot['tournament']['id']==t1 and len(snapshot['matches'])==1
    assert len(snapshot['serverStandings'])==2 and 'added_played_ms' in snapshot['matches'][0]
    # A single side may save a lineup while the other skips it.
    op('potm.save',dict(id=str(uuid.uuid4()),match_id=m,player_id=p1))
    op('tournament.defaults',dict(default_format='single',default_duration_minutes=60,halftime_minutes=0))
    assert q(f"select default_duration_minutes from public.tournaments where id='{t1}'")=='60'
    # Make a clean match and real starter/sub to exercise reversible substitutions.
    sm=str(uuid.uuid4());sp=str(uuid.uuid4())
    op('player.save',dict(id=sp,team_id=a,name='Sub player',position='MF'))
    op('match.save',dict(id=sm,home_team_id=a,away_team_id=b,kickoff_at='2026-12-02T14:00:00Z'))
    op('lineup.save',dict(match_id=sm,team_id=a,formation='4-3-3',players=[dict(player_id=p1,role='starter'),dict(player_id=sp,role='sub')]))
    keeper_slot = dict(match_id=sm, team_id=a, unnamed_goalkeeper=True,
                       players=[dict(player_id=p1, role='starter'), dict(player_id=sp, role='sub')])
    keeper_op = str(uuid.uuid4())
    op('lineup.save', keeper_slot, user=other, fail=True)
    op('lineup.save', dict(keeper_slot, unnamed_goalkeeper='yes'), fail=True)
    op('lineup.save', keeper_slot, user=scorer, oid=keeper_op)
    assert json.loads(op('lineup.save', keeper_slot, user=scorer, oid=keeper_op))['duplicate']
    op('lineup.save', dict(keeper_slot, team_id=b, players=[dict(player_id=p2, role='starter')]))
    op('lineup.save', dict(keeper_slot, team_id=b, players=[]))
    public_match = next(m for m in json.loads(q(f"set role anon;select public.read_tournament('{t1}')"))['matches'] if m['id'] == sm)
    assert public_match['home_unnamed_goalkeeper'] and not public_match['away_unnamed_goalkeeper']
    keeper_id = str(uuid.uuid4())
    op('player.save', dict(id=keeper_id, team_id=b, name='Registered keeper', position='GK'))
    op('lineup.save', dict(keeper_slot, team_id=b, formation='1-1 Compact',
                           playing_style='Compact defence',
                           players=[dict(player_id=keeper_id, role='starter', pitch_x=1, pitch_y=3)]))
    assert q(f"select away_unnamed_goalkeeper from public.matches where id='{sm}'") == 'f'
    assert q(f"select pitch_x||':'||pitch_y from public.match_lineups where match_id='{sm}' and player_id='{keeper_id}'") == '29:81'
    assert q(f"select away_playing_style from public.matches where id='{sm}'") == 'Compact defence'
    op('lineup.save', dict(keeper_slot, team_id=b, players=[]))
    op('lineup.save', dict(keeper_slot, playing_style='Wide attack',
                          players=[dict(player_id=p1, role='starter', pitch_x=92, pitch_y=8), dict(player_id=sp, role='sub')]))
    tactical_snapshot = json.loads(q(f"set role anon;select public.read_tournament('{t1}')"))
    assert next(entry for entry in tactical_snapshot['matches'] if entry['id'] == sm)['home_playing_style'] == 'Wide attack'
    assert next(entry for entry in tactical_snapshot['lineups'] if entry['match_id'] == sm and entry['player_id'] == p1)['pitch_x'] == 92
    print('PASS: unnamed goalkeeper is scoped to one lineup and omitted when a registered keeper starts')
    op('match.patch',dict(id=sm,status='live'))
    swap = dict(id=str(uuid.uuid4()),match_id=sm,team_id=a,type='sub',minute=5,player_id=p1,player_on_id=sp,lineup_swap=True)
    op('event.add',swap,user=scorer)
    assert q(f"select role||':'||slot||':'||pitch_x||':'||pitch_y from public.match_lineups where match_id='{sm}' and player_id='{sp}'")=='starter:FW:92:8'
    op('event.add',dict(swap,id=str(uuid.uuid4())),user=scorer,fail=True)
    op('event.delete',dict(id=swap['id'],match_id=sm))
    se=str(uuid.uuid4());op('event.add',dict(id=se,match_id=sm,team_id=a,type='sub',minute=5,player_id=p1,player_on_id=sp))
    assert q(f"select role||':'||played from public.match_lineups where match_id='{sm}' and player_id='{sp}'")=='starter:true'
    op('event.delete',dict(id=se,match_id=sm))
    assert q(f"select role||':'||played from public.match_lineups where match_id='{sm}' and player_id='{sp}'")=='sub:false'
    op('match.patch',dict(id=sm,status='finished',timer_state='ended',added_played_ms=120000))
    op('potm.save',dict(id=str(uuid.uuid4()),match_id=sm,player_id=p2))
    print('PASS: read snapshot, canonical views, tournament defaults, skipped-lineup POTM and substitution undo')
    final_match, logged_goal, named_goal, anonymous_goal, finish_id = (str(uuid.uuid4()) for _ in range(5))
    op('match.save',dict(id=final_match,home_team_id=a,away_team_id=b,kickoff_at='2026-12-06T14:00:00Z'))
    op('event.add',dict(id=logged_goal,match_id=final_match,team_id=a,type='goal',minute=10))
    result = dict(id=final_match,home_score=2,away_score=1,elapsed_ms=60000,added_played_ms=0,manual_only=False,
                  goals=[dict(id=named_goal,team_id=a,player_id=p1),dict(id=anonymous_goal,team_id=b,player_id=None)],
                  attributions=[dict(id=logged_goal,player_id=p1)])
    op('match.finish',dict(result,home_score=3),user=scorer,fail=True)
    assert q(f"select status from public.matches where id='{final_match}'") == 'scheduled'
    assert q(f"select player_id is null from public.match_events where id='{logged_goal}'") == 't'
    assert q(f"select count(*) from public.match_events where match_id='{final_match}'") == '1'
    op('match.finish',result,user=scorer,oid=finish_id)
    assert json.loads(op('match.finish',result,user=scorer,oid=finish_id))['duplicate']
    assert q(f"select status||':'||home_score||':'||away_score from public.matches_v where id='{final_match}'") == 'finished:2:1'
    assert q(f"select count(*) from public.match_events where match_id='{final_match}' and recorded_at_full_time") == '2'
    assert q(f"select count(*) from public.match_events where match_id='{final_match}' and player_id='{p1}'") == '2'
    assert q(f"select goals from public.player_stats_v where id='{p1}'") == '2'
    print('PASS: lineup swaps retain the pitch slot, and full time atomically saves score and named goals')
    print('PASS: public read-only viewers, tournament scoping, cross-team player rejection, scorer/admin separation and private receipts')
    def anon(sql,fail=False):return q('set role anon;'+sql,fail=fail)
    admin_create=f"select public.create_team_registration_link('{t1}')"
    auth(admin_create,user=scorer,fail=True)
    anon(admin_create,fail=True)
    token=auth(admin_create)
    assert len(token)==64 and q(f"select count(*) from public.team_registration_links where encode(token_hash,'hex')='{token}'")=='0'
    assert json.loads(anon(f"select public.team_registration_info('{token}')"))['status']=='open'
    anon('select * from public.team_registration_links',fail=True)
    anon(f"select * from public.list_team_registrations('{t1}')",fail=True)
    auth(f"select * from public.list_team_registrations('{t1}')",user=other,fail=True)
    invite_id=q(f"select id from public.team_registration_links where token_hash=sha256(convert_to('{token}','UTF8'))")
    edit_link=f"select public.edit_registration_link('{t1}','{invite_id}','Captain Athletic invite',21)"
    auth(edit_link,user=scorer,fail=True)
    auth(edit_link)
    assert auth(f"select label from public.list_team_registrations('{t1}') where id='{invite_id}'")=='Captain Athletic invite'
    crest_png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2XkAAAAASUVORK5CYII='
    submit=lambda secret,name,code,roster,crest='null': f"select public.submit_team_registration('{secret}','{name}','{code}','Test slogan','{json.dumps(roster)}'::jsonb,{crest})"
    roster=[f'Captain squad {n}' for n in range(1,16)]
    anon(submit(token,'Captain Athletic','CAP',roster+['extra']),fail=True)
    anon(submit(token,'Captain Athletic','CAP',[None]),fail=True)
    anon(submit(token,'Captain Athletic','CAP',roster,"'aW52YWxpZCBmaWxl'"),fail=True)
    anon(submit(token,'Captain Athletic','CAP',roster,f"'{crest_png}'"))
    anon(submit(token,'Changed name','NO',roster))
    assert anon("select count(*) from public.teams where name='Captain Athletic'")=='0'
    assert anon("select count(*) from public.players where name like 'Captain squad %'")=='0'
    assert json.loads(anon(f"select public.team_registration_info('{token}')"))['status']=='pending'
    assert auth(f"select team_name from public.list_team_registrations('{t1}') where id='{invite_id}'")=='Captain Athletic'
    anon(f"select public.review_registration_crest('{t1}','{invite_id}')",fail=True)
    assert auth(f"select public.review_registration_crest('{t1}','{invite_id}')")==crest_png
    auth(edit_link,fail=True)
    corrected=['Corrected captain']+roster[1:]
    edit_submission=f"select public.edit_team_registration('{t1}','{invite_id}','Captain Athletic','CAP','Corrected slogan','{json.dumps(corrected)}'::jsonb,false,null)"
    auth(edit_submission,user=scorer,fail=True)
    auth(edit_submission)
    assert auth(f"select public.review_registration_crest('{t1}','{invite_id}')")==crest_png
    approval=f"select public.review_team_registration('{t1}','{invite_id}','approve')"
    auth(approval,user=scorer,fail=True)
    auth(f"select public.review_team_registration('{t2}','{invite_id}','approve')",user=other,fail=True)
    new_team=auth(approval)
    assert auth(approval)==new_team
    assert anon(f"select name||':'||slogan from public.teams where id='{new_team}'")=='Captain Athletic:Corrected slogan'
    assert anon(f"select count(*) from public.players where team_id='{new_team}'")=='15'
    assert anon(f"select name from public.players where team_id='{new_team}' and sort_order=0")=='Corrected captain'
    assert anon(f"select public.read_registration_crest('{new_team}')")==crest_png
    auth(f"select public.remove_registration_crest('{t1}','{new_team}')",user=scorer,fail=True)
    auth(f"select public.remove_registration_crest('{t1}','{new_team}')")
    assert anon(f"select registration_crest from public.teams where id='{new_team}'")=='f'
    assert anon(f"select public.read_registration_crest('{new_team}') is null")=='t'
    assert q(f"select players is null and crest_base64 is null from public.team_registration_links where id='{invite_id}'")=='t'
    rejected=auth(admin_create)
    anon(submit(rejected,'Another team','CAP',roster))
    rejected_id=q(f"select id from public.team_registration_links where token_hash=sha256(convert_to('{rejected}','UTF8'))")
    auth(f"select public.review_team_registration('{t1}','{rejected_id}','approve')",fail=True)
    auth(f"select public.review_team_registration('{t1}','{rejected_id}','reject')")
    assert json.loads(anon(f"select public.team_registration_info('{rejected}')"))['status']=='rejected'
    revoked=auth(admin_create)
    revoked_id=q(f"select id from public.team_registration_links where token_hash=sha256(convert_to('{revoked}','UTF8'))")
    auth(f"select public.review_team_registration('{t1}','{revoked_id}','revoke')")
    anon(submit(revoked,'Closed team','CLD',roster),fail=True)
    expired=auth(admin_create)
    q(f"update public.team_registration_links set expires_at=now()-interval '1 second' where token_hash=sha256(convert_to('{expired}','UTF8'))")
    assert json.loads(anon(f"select public.team_registration_info('{expired}')"))['status']=='expired'
    anon(submit(expired,'Expired team','EXP',roster),fail=True)
    print('PASS: private captain links, one submission, 15 players and crest published on approval, permissions, expiry and revocation')
    def new_competition_tournament(size):
        tournament_id = str(uuid.uuid4())
        team_ids = [str(uuid.uuid4()) for _ in range(size)]
        auth(f"select public.create_tournament('{tournament_id}','Schedule test','2026')")
        auth(f"select public.assign_scorer('{tournament_id}','{scorer}','scorer')")
        for index, team_id in enumerate(team_ids):
            setup = json.dumps(dict(id=team_id, name=f"Team {index+1}", short_code=f"T{index+1}"))
            auth(f"select public.apply_operation(gen_random_uuid(),'{tournament_id}','team.save','{setup}')")
        return tournament_id, team_ids

    def schedule_call(tournament_id, request_id, team_ids, format, publish=True, **changes):
        setup = dict(format=format, team_ids=team_ids, pitch="Main Pitch", legs=1,
                     first_kickoff="2027-01-03T14:00:00", timezone="Africa/Lagos",
                     round_days=0, turnaround_minutes=5, shuffled=False)
        setup.update(changes)
        return (f"select public.schedule_competition('{tournament_id}','{request_id}',"
                f"'{json.dumps(setup)}',{str(publish).lower()})")

    def match_op(tournament_id, kind, payload, operation_id=None):
        return (f"select public.apply_operation('{operation_id or uuid.uuid4()}','{tournament_id}',"
                f"'{kind}','{json.dumps(payload)}')")

    def finish_match(tournament_id, fixture, home, away, **details):
        return match_op(tournament_id, "match.finish", dict(
            id=fixture["match_id"], home_score=home, away_score=away, elapsed_ms=0,
            added_played_ms=0, manual_only=True, goals=[], attributions=[], **details))

    league, league_teams = new_competition_tournament(5)
    legacy_id, request_id = str(uuid.uuid4()), str(uuid.uuid4())
    auth(match_op(league, "match.save", dict(
        id=legacy_id, home_team_id=league_teams[0], away_team_id=league_teams[-1],
        kickoff_at="2027-01-02T15:00:00Z", pitch="Other Pitch")))
    auth(finish_match(league, {"match_id": legacy_id}, 3, 1))
    auth(schedule_call(league, request_id, [*league_teams[:4], a], "league"), fail=True)
    auth(schedule_call(league, request_id, [*league_teams[:4], league_teams[0]], "league"), fail=True)
    preview_call = schedule_call(league, request_id, league_teams, "league", False)
    preview = json.loads(auth(preview_call))
    assert len(preview["fixtures"]) == 10
    assert q(f"select count(*) from public.matches where tournament_id='{league}'") == "1"
    assert q(f"select competition is null from public.tournaments where id='{league}'") == "t"
    publish = schedule_call(league, request_id, league_teams, "league")
    anon_call = "set role anon;" + publish
    q(anon_call, fail=True)
    auth(publish, user=scorer, fail=True)
    league_plan = json.loads(auth(publish))
    fixtures = league_plan["fixtures"]
    assert len(fixtures) == len({frozenset((f["home_team_id"],f["away_team_id"])) for f in fixtures}) == 10
    assert len({f["round"] for f in fixtures}) == 5
    for round_id in range(1,6):
        teams_in_round = [f[key] for f in fixtures if f["round"] == round_id for key in ("home_team_id","away_team_id")]
        assert len(teams_in_round) == len(set(teams_in_round)) == 4
    assert any(f["match_id"] == legacy_id for f in fixtures)
    assert sum(r["points"] for r in json.loads(anon(f"select public.read_tournament('{league}')"))["serverStandings"]) == 3
    assert json.loads(auth(publish)) == league_plan
    auth(schedule_call(league, request_id, league_teams, "league", legs=2), fail=True)
    auth(schedule_call(league, str(uuid.uuid4()), league_teams, "league"), fail=True)
    assert q(f"select count(*) from public.matches where tournament_id='{league}'") == "10"

    double, double_teams = new_competition_tournament(4)
    double_plan = json.loads(auth(schedule_call(
        double, str(uuid.uuid4()), double_teams, "league", legs=2, round_days=7,
        timezone="America/New_York", first_kickoff="2027-03-07T14:00:00"
    )))
    assert len({(f["home_team_id"],f["away_team_id"]) for f in double_plan["fixtures"]}) == 12
    assert datetime.fromisoformat(double_plan["fixtures"][0]["kickoff_at"]) == datetime.fromisoformat("2027-03-07T19:00:00Z")
    assert datetime.fromisoformat(double_plan["fixtures"][2]["kickoff_at"]) == datetime.fromisoformat("2027-03-14T18:00:00Z")
    print("PASS: league home and away, odd-team rest rounds, reuse, local kickoffs and idempotent admin publishing")

    cup, cup_teams = new_competition_tournament(5)
    cup_plan = json.loads(auth(schedule_call(cup, str(uuid.uuid4()), cup_teams, "knockout")))
    auth(f"select public.apply_matchday_operation(gen_random_uuid(),'{cup}','match.patch','{{}}')", fail=True)
    slots = cup_plan["fixtures"]
    assert len(slots) == 7
    assert sum(f["match_id"] is None and f["winner_team_id"] is not None for f in slots) == 3
    assert q(f"select count(*) from public.matches where tournament_id='{cup}'") == "2"
    opening = next(f for f in slots if f["round"] == 1 and f["match_id"])
    auth(finish_match(cup, opening, 1, 1), user=scorer, fail=True)
    auth(finish_match(cup, opening, 1, 1, shootout_winner_id=a), user=scorer, fail=True)
    auth(finish_match(cup, opening, 1, 1, shootout_winner_id=opening["away_team_id"]), user=other, fail=True)
    assert q(f"select status from public.matches where id='{opening['match_id']}'") == "scheduled"
    auth(finish_match(cup, opening, 1, 1, shootout_winner_id=opening["away_team_id"]), user=scorer)
    assert q(f"select home_score::text||away_score::text from public.matches_v where id='{opening['match_id']}'") == "11"
    auth(match_op(cup, "match.patch", dict(id=opening["match_id"], score_override_home=2, score_override_away=1)),
         user=scorer, fail=True)

    def cup_snapshot():
        return json.loads(anon(f"select public.read_tournament('{cup}')"))
    cup_data = cup_snapshot()
    assert cup_data["serverStandings"] == []
    assert len(cup_data["matches"]) == 3
    updated_slots = cup_data["tournament"]["competition"]["fixtures"]
    decided = next(f for f in updated_slots if f["match_id"] == opening["match_id"])
    assert decided["decided_on_penalties"] and decided["winner_team_id"] == opening["away_team_id"]
    semis = [f for f in updated_slots if f["round"] == 2]
    assert any(opening["away_team_id"] in (f["home_team_id"], f["away_team_id"]) for f in semis)
    for semi in semis:
        op = finish_match(cup, semi, 2, 0)
        auth(op, user=scorer)
        assert json.loads(auth(op, user=scorer))["duplicate"]
    final = cup_snapshot()["tournament"]["competition"]["fixtures"][-1]
    assert set((final["home_team_id"], final["away_team_id"])) == {f["home_team_id"] for f in semis}
    auth(finish_match(cup, final, 0, 1), user=scorer)
    assert cup_snapshot()["tournament"]["competition"]["fixtures"][-1]["winner_team_id"] == final["away_team_id"]
    assert len(cup_snapshot()["matches"]) == 4
    print("PASS: knockout byes, scorer authorization, penalties, immutable advancement, retries and public champion")

    direct_team_id, direct_op_id = str(uuid.uuid4()), str(uuid.uuid4())
    direct_players = [dict(id=str(uuid.uuid4()), name=f"Direct Player {number+1}") for number in range(18)]
    direct_payload = dict(id=direct_team_id, name="Direct Squad", short_code="DIR", players=direct_players)

    def direct_register(payload, operation_id=direct_op_id):
        return f"select public.register_team_squad('{operation_id}','{cup}','{json.dumps(payload)}')"

    direct_call = direct_register(direct_payload)
    q("set role anon;" + direct_call, fail=True)
    auth(direct_call, user=other, fail=True)
    auth(direct_register(dict(direct_payload, players=[*direct_players, dict(id=str(uuid.uuid4()), name=" ")])),
         user=scorer, fail=True)
    assert q(f"select count(*) from public.teams where id='{direct_team_id}'") == "0"
    assert q(f"select count(*) from public.operation_receipts where id='{direct_op_id}'") == "0"
    direct_receipt = json.loads(auth(direct_call, user=scorer))
    assert direct_receipt["id"] == direct_op_id
    assert json.loads(auth(direct_call, user=scorer))["duplicate"]
    auth(direct_register(dict(direct_payload, players=direct_players[:-1])), user=scorer, fail=True)
    auth(direct_register(direct_payload, str(uuid.uuid4())), user=scorer, fail=True)
    roster = [p for p in cup_snapshot()["players"] if p["team_id"] == direct_team_id]
    assert [p["name"] for p in sorted(roster, key=lambda p: p["sort_order"])] == [p["name"] for p in direct_players]
    assert len(cup_snapshot()["tournament"]["competition"]["team_ids"]) == len(cup_teams)
    print("PASS: direct full-squad registration, atomic rollback, private scorer writes, retry and roster visibility after bracket publication")

    reserve_assist = f"select public.reserve_pitchside_assist('{cup}')"
    q("set role anon;" + reserve_assist, fail=True)
    auth(reserve_assist, user=other, fail=True)
    assert auth(reserve_assist, user=scorer) == "t"
    auth("select * from public.pitchside_assist_usage", user=scorer, fail=True)
    q(f"update public.pitchside_assist_usage set requests=179 where user_id='{scorer}'")
    assert auth(reserve_assist, user=scorer) == "t"
    assert auth(reserve_assist, user=scorer) == "f"
    assert auth(reserve_assist) == "t"
    print("PASS: AI usage requires scorer permission and blocks excess requests atomically")

    seed_id=json.loads((ROOT/'src/data/seed.json').read_text())['tournament']['id']
    # A separate sample tournament: no existing test/real tournament is changed.
    seed=(ROOT/'supabase/seed.sql').read_text()
    q(f"set pitchside.seed_owner='{owner}';"+seed)
    assert q(f"select count(*) from public.teams where tournament_id='{seed_id}'")=='6'
    assert q(f"select count(*) from public.players p join public.teams t on t.id=p.team_id where t.tournament_id='{seed_id}'")=='48'
    assert q(f"select count(distinct format) from public.match_report_v where tournament_id='{seed_id}' and status='finished' and jsonb_array_length(lineups)>0")=='2'
    before=q(f"select sum(home_score+away_score) from public.matches_v where tournament_id='{seed_id}'")
    q(f"set pitchside.seed_owner='{owner}';"+seed)
    assert q(f"select sum(home_score+away_score) from public.matches_v where tournament_id='{seed_id}'")==before
    print('PASS: repeatable six-team/48-player seed includes both match formats, lineups and generated finished reports')
finally:run('postgres',f'drop database {db} with (force)')
