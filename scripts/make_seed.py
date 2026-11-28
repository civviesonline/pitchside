"""One deterministic seed source for SQL and the explicitly labelled local demo."""
import json
from pathlib import Path
import uuid

ROOT=Path(__file__).resolve().parents[1]
def uid(name):return str(uuid.uuid5(uuid.NAMESPACE_URL,'https://pitchside.local/seed/'+name))
names=['Northside FC','Lagos Lions','Mainland Stars','Eagles United','Ikoyi Youth','Island Rovers']
colors=['#327561','#B94732','#315E9F','#8C691D','#70419C','#58636D']
codes=['NS','LL','MS','EU','IY','IR']
first=['Tunde','Musa','Emeka','Ade','Segun','Femi','Bayo','Dayo']
t=uid('tournament')
teams=[dict(id=uid('team'+str(i)),tournament_id=t,name=n,short_code=codes[i],crest_color=colors[i]) for i,n in enumerate(names)]
players=[dict(id=uid(f'player{i}-{j}'),team_id=team['id'],name=f'{first[j]} {chr(65+i)}.',shirt_number=[9,10,7,1,5,8,3,11][j],position=['FW','MF','FW','GK','DF','MF','DF','DF'][j],is_captain=j==0,sort_order=j) for i,team in enumerate(teams) for j in range(8)]
matches=[];events=[];lineups=[];potm=[]
for i,(h,a,status,fmt,hs,aws) in enumerate([(0,1,'finished','two_halves',3,1),(2,3,'finished','single',1,1),(4,5,'finished','two_halves',0,2),(0,3,'live','two_halves',2,1),(1,4,'scheduled','single',0,0),(2,5,'scheduled','two_halves',0,0)]):
 m=dict(id=uid('match'+str(i)),tournament_id=t,home_team_id=teams[h]['id'],away_team_id=teams[a]['id'],kickoff_at=f'2026-11-{22 if status=="finished" else 29}T{14+i%3:02}:00:00Z',pitch=f'Pitch {i%2+1}',week=6,format=fmt,duration_minutes=25 if fmt=='two_halves' else 60,halftime_minutes=5,status=status,period=3 if status=='finished' else 1,half=2 if status=='finished' and fmt=='two_halves' else 1,timer_state='ended' if status=='finished' else 'running' if status=='live' else 'not_started',timer_started_at=None,started_at=None,elapsed_ms=0,added_time_minutes=0,score_override_home=None,score_override_away=None,report_note='')
 matches.append(m)
 for side,count in [(h,hs),(a,aws)]:
  for j in range(count):events.append(dict(id=uid(f'event{i}-{side}-{j}'),match_id=m['id'],team_id=teams[side]['id'],player_id=uid(f'player{side}-{j%3}'),assist_player_id=uid(f'player{side}-5'),player_on_id=None,type='goal',minute=8+j*12,period=1 if j<2 else 2,is_penalty=False,is_own_goal=False,created_at=m['kickoff_at'],deleted_at=None))
 if i<2:
  for side in [h,a]:
   for j in range(8):lineups.append(dict(match_id=m['id'],team_id=teams[side]['id'],player_id=uid(f'player{side}-{j}'),role='starter' if j<6 else 'sub',slot=str(j) if j<6 else None,shirt_number=[9,10,7,1,5,8,3,11][j],formation='2-2-1',played=j<6,is_captain=j==0))
 if status=='finished':potm.append(dict(id=uid('potm'+str(i)),match_id=m['id'],player_id=uid(f'player{h if hs>=aws else a}-0')))
data=dict(tournament=dict(id=t,name='Sunday League',season='Demo season 2026',default_format='two_halves',default_duration_minutes=25,halftime_minutes=5),teams=teams,players=players,matches=matches,events=events,lineups=lineups,potm=potm,weeklyTeams=[])
(ROOT/'src/data/seed.json').write_text(json.dumps(data,indent=2)+'\n')
def literal(v):
 if v is None:return 'null'
 if isinstance(v,bool):return 'true' if v else 'false'
 if isinstance(v,int):return str(v)
 return "'"+v.replace("'","''")+"'"
sql=["-- Sample tournament only. Set pitchside.seed_owner to your Auth user UUID first.","begin;","do $$declare owner_id uuid:=nullif(current_setting('pitchside.seed_owner',true),'')::uuid;begin if owner_id is null or not exists(select 1 from auth.users where id=owner_id) then raise exception 'Set pitchside.seed_owner to an existing Auth user UUID before seeding';end if;",f"insert into public.tournaments(id,name,season,created_by) values('{t}','Sunday League','Demo season 2026',owner_id) on conflict do nothing;",f"insert into public.tournament_members values('{t}',owner_id,'admin') on conflict do nothing;end$$;"]
for table,rows in [('teams',teams),('players',players),('matches',matches),('match_lineups',lineups),('match_events',events),('potm_votes',potm)]:
 for row in rows:
  vals=[('clock_timestamp()-interval \'13 minutes\'' if table=='matches' and row['status']=='live' and k in ['timer_started_at','started_at'] else literal(v)) for k,v in row.items()]
  sql.append(f"insert into public.{table}({','.join(row.keys())}) values({','.join(vals)}) on conflict do nothing;")
sql+=['commit;']
(ROOT/'supabase/seed.sql').write_text('\n'.join(sql)+'\n')
print('Generated 6 teams, 48 players, 6 matches, 32 lineup rows and finished reports.')
