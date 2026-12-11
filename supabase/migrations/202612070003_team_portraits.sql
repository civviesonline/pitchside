begin;

-- Only list the published portraits of players registered to the requested team.
create function public.read_team_portraits(p_tournament uuid, p_team uuid)
returns table(player_id uuid, path text, updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 select p.id, o.name, o.updated_at
 from public.players p
 join public.teams t on t.id=p.team_id
 join storage.objects o on o.bucket_id='pitchside-media'
  and o.name=p_tournament::text || '/player/' || p.id::text || '/photo.jpg'
 where t.id=p_team and t.tournament_id=p_tournament
 order by p.sort_order,p.id
$$;

revoke all on function public.read_team_portraits(uuid,uuid) from public;
grant execute on function public.read_team_portraits(uuid,uuid) to anon,authenticated;
notify pgrst,'reload schema';
commit;
