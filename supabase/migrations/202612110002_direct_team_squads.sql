begin;

create function public.register_team_squad(p_id uuid, p_tournament uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 team_id uuid := (p_payload->>'id')::uuid;
 receipt jsonb;
begin
 if not public.can_score(p_tournament) then
  raise exception 'Scorer access required' using errcode='42501';
 end if;
 if p_id is null or team_id is null then
  raise exception 'A team and operation ID are required';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,28112026));
 if exists(select 1 from public.teams where id=team_id)
  and not exists(select 1 from public.operation_receipts where id=p_id) then
  raise exception 'This team is already registered';
 end if;

 -- The existing writes provide roster validation, scorer permissions and retry receipts.
 -- A rejected squad rolls the team creation back in the same transaction.
 receipt := public.apply_operation(p_id,p_tournament,'team.save',p_payload);
 perform public.apply_operation(md5('pitchside.team-squad:'||p_id::text)::uuid,p_tournament,'squad.add',
  jsonb_build_object('id',team_id,'players',p_payload->'players'));
 return receipt;
end $$;
revoke all on function public.register_team_squad(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.register_team_squad(uuid,uuid,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
