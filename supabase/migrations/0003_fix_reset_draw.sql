-- =====================================================================
-- 0003 — Arregla admin_reset_draw en Supabase
-- Supabase activa pg-safeupdate para las peticiones de la API: rechaza
-- DELETE/UPDATE sin WHERE ("DELETE requires a WHERE clause"), incluso dentro
-- de funciones. admin_reset_draw hacía "delete from public.pairs;" y fallaba.
-- CREATE OR REPLACE conserva los permisos (grant/revoke) de 0001.
-- Ejecutar en Supabase > SQL Editor.
-- =====================================================================

create or replace function public.admin_reset_draw()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  perform 1 from public.event where id = 1 for update;
  delete from public.pairs where true;
  update public.event set drawn_at = null where id = 1;
end $$;
