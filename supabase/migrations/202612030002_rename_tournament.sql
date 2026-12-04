begin;

create function public.rename_tournament(p_tournament uuid, p_name text)
returns text language plpgsql security definer set search_path='' as $$
declare
 new_name text := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
 if not public.is_tournament_admin(p_tournament) then
  raise exception 'Tournament admin required' using errcode='42501';
 end if;
 if new_name is null or length(new_name) not between 1 and 100 then
  raise exception 'Enter a tournament name between 1 and 100 characters';
 end if;
 update public.tournaments set name=new_name where id=p_tournament;
 if not found then raise exception 'Tournament not found'; end if;
 return new_name;
end $$;

revoke all on function public.rename_tournament(uuid,text) from public,anon;
grant execute on function public.rename_tournament(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
