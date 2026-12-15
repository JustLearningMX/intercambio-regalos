-- =====================================================================
-- Configuración del evento (correr DESPUÉS de migrations/0001_init.sql)
-- Copia este archivo a supabase/setup.sql (ignorado por git), cambia los
-- valores marcados con <...> y ejecútalo en Supabase > SQL Editor.
-- =====================================================================

-- 1) Administrador(es): correo de Google en minúsculas.
insert into public.admins (email) values ('<tu-correo@gmail.com>')
on conflict do nothing;

-- 2) Datos del evento.
update public.event set
  name              = 'Intercambio de regalos',     -- aparece en la app y en el asunto del correo
  gift_budget       = 100,                          -- monto sugerido por regalo
  mail_sender_email = '<tu-correo@gmail.com>',      -- remitente VERIFICADO en Brevo
  mail_sender_name  = 'Intercambio de regalos'
where id = 1;

-- 3) API key de Brevo guardada cifrada en Vault (nunca en el repo).
select vault.create_secret('<xkeysib-...>', 'brevo_api_key', 'API key de Brevo para correos del sorteo');
-- Para cambiarla después:
-- select vault.update_secret((select id from vault.secrets where name = 'brevo_api_key'), '<nueva-key>');
