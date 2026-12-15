-- =====================================================================
-- 0002 — Lista de participantes visible para los registrados
-- Solo nombres (sin correos, regalos ni parejas). La ven los participantes
-- registrados y el admin; alguien que solo inició sesión, no.
-- Ejecutar en Supabase > SQL Editor.
-- =====================================================================

create or replace function public.list_participants()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  if not exists (select 1 from public.participants where user_id = v_uid) and not public.is_admin() then
    raise exception 'Regístrate para ver quién participa.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('name', p.name, 'is_me', p.user_id = v_uid) order by p.created_at)
    from public.participants p
  ), '[]'::jsonb);
end $$;

revoke execute on function public.list_participants() from public, anon;
grant execute on function public.list_participants() to authenticated;
