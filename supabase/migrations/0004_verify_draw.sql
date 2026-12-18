-- =====================================================================
-- 0004 — Verificación del sorteo (solo conteos, sin nombres)
-- Le permite al admin comprobar que el sorteo quedó bien: todos tienen
-- exactamente una pareja, nadie se repite, las parejas son mutuas y nadie
-- quedó consigo mismo. No revela quién le tocó a quién.
-- Solo lectura. Ejecutar en Supabase > SQL Editor.
-- =====================================================================

create or replace function public.admin_verify_draw()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_drawn         boolean;
  v_participants  integer;
  v_assigned      integer;
  v_without       integer;
  v_duplicated    integer;
  v_not_mutual    integer;
  v_self          integer;
begin
  perform private.require_admin();

  select drawn_at is not null into v_drawn from public.event where id = 1;
  select count(*) into v_participants from public.participants;
  select count(*) into v_assigned from public.pairs;

  -- Participantes sin fila en pairs (quedaron fuera del sorteo).
  select count(*) into v_without
  from public.participants p
  where not exists (select 1 from public.pairs x where x.user_id = p.user_id);

  -- Personas que le tocaron a más de uno.
  select count(*) - count(distinct partner_id) into v_duplicated from public.pairs;

  -- A→B sin su B→A.
  select count(*) into v_not_mutual
  from public.pairs x
  where not exists (
    select 1 from public.pairs y where y.user_id = x.partner_id and y.partner_id = x.user_id
  );

  select count(*) into v_self from public.pairs where user_id = partner_id;

  return jsonb_build_object(
    'drawn',           v_drawn,
    'participants',    v_participants,
    'assigned',        v_assigned,
    'without_partner', v_without,
    'duplicated',      v_duplicated,
    'not_mutual',      v_not_mutual,
    'self_paired',     v_self,
    'ok', v_drawn
          and v_participants >= 2
          and v_assigned = v_participants
          and v_without = 0
          and v_duplicated = 0
          and v_not_mutual = 0
          and v_self = 0
  );
end $$;

revoke execute on function public.admin_verify_draw() from public, anon;
grant execute on function public.admin_verify_draw() to authenticated;
