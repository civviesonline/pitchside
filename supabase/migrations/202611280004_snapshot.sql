begin;
-- One read snapshot and one clock sample, avoiding many sequential mobile requests.
create function public.read_tournament(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'tournament',to_jsonb(t),'server_time',clock_timestamp(),
 'teams',coalesce((select jsonb_agg(x) from public.teams x where tournament_id=t.id),'[]'::jsonb),
 'players',coalesce((select jsonb_agg(p) from public.players p join public.teams tm on tm.id=p.team_id where tm.tournament_id=t.id),'[]'::jsonb),
 'matches',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('added_played_ms',(select added_played_ms from public.matches where id=x.id))) from public.matches_v x where tournament_id=t.id),'[]'::jsonb),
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
commit;
