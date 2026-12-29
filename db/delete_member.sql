-- Run this once in the Supabase SQL editor.
-- Used by DELETE /api/staff/members/:id (admin only) to remove a member
-- together with their payments and upload rows in a single transaction, and
-- to return the storage paths so the backend can delete the files too.

create or replace function public.delete_member(p_member_id uuid)
returns table (path text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id_upload    uuid;
  v_photo_upload uuid;
  v_shots        uuid[];
begin
  select id_upload, photo_upload
    into v_id_upload, v_photo_upload
    from public.members
    where id = p_member_id;

  if not found then
    raise exception 'Member % not found', p_member_id
      using errcode = 'no_data_found';
  end if;

  -- Keep the payment screenshots' upload ids before the payments are deleted.
  select coalesce(array_agg(shot_upload), '{}')
    into v_shots
    from public.payments
    where member_id = p_member_id and shot_upload is not null;

  delete from public.payments where member_id = p_member_id;
  delete from public.members  where id = p_member_id;

  return query
    delete from public.uploads u
    where u.id = v_id_upload
       or u.id = v_photo_upload
       or u.id = any (v_shots)
    returning u.path;
end;
$$;

grant execute on function public.delete_member(uuid) to service_role;
