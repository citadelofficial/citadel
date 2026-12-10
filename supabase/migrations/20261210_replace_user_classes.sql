create or replace function public.replace_user_classes(p_classes jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(p_classes) <> 'array' then raise exception 'p_classes must be an array'; end if;
  perform pg_advisory_xact_lock(hashtext('user_classes:' || auth.uid()::text));
  delete from public.user_classes where user_id = auth.uid();
  insert into public.user_classes (user_id, class_data)
    select auth.uid(), elem from jsonb_array_elements(p_classes) as elem;
end $$;

revoke all on function public.replace_user_classes(jsonb) from public, anon;
grant execute on function public.replace_user_classes(jsonb) to authenticated;
