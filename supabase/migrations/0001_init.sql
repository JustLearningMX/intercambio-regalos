-- =====================================================================
-- Intercambio de regalos — esquema inicial
-- Ejecutar completo en Supabase > SQL Editor (una sola vez).
-- Reglas del modelo:
--   * El cliente NUNCA escribe directo en tablas: todo pasa por funciones
--     SECURITY DEFINER que validan permisos y estado del evento.
--   * Cada participante solo puede LEER su propia fila y, tras el sorteo,
--     la fila de su pareja (RLS).
-- =====================================================================

create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------

-- Evento único (una fila). Para otro intercambio: admin_reset_draw o nuevo proyecto.
create table public.event (
  id                 smallint primary key default 1 check (id = 1),
  name               text    not null default 'Intercambio de regalos',
  gift_budget        integer not null default 100 check (gift_budget > 0),
  registration_open  boolean not null default true,
  drawn_at           timestamptz,
  mail_sender_email  text,
  mail_sender_name   text    not null default 'Intercambio de regalos'
);
insert into public.event (id) values (1);

-- Correos con permisos de administrador (en minúsculas).
create table public.admins (
  email text primary key check (email = lower(email))
);

create table public.participants (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  name       text not null check (char_length(btrim(name))  between 1 and 60),
  gift1      text not null check (char_length(btrim(gift1)) between 1 and 200),
  gift2      text not null check (char_length(btrim(gift2)) between 1 and 200),
  gift3      text not null check (char_length(btrim(gift3)) between 1 and 200),
  link1      text check (link1 is null or (link1 ~* '^https?://' and char_length(link1) <= 500)),
  link2      text check (link2 is null or (link2 ~* '^https?://' and char_length(link2) <= 500)),
  link3      text check (link3 is null or (link3 ~* '^https?://' and char_length(link3) <= 500)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Una fila por participante apuntando a su pareja (se guardan ambos sentidos).
create table public.pairs (
  user_id          uuid primary key references public.participants (user_id) on delete cascade,
  partner_id       uuid not null unique references public.participants (user_id) on delete cascade,
  email_request_id bigint,
  check (user_id <> partner_id)
);

-- Personas que el admin quitó: no pueden volver a registrarse.
-- (Para permitirles volver: delete from public.removed_users where user_id = '...'.)
create table public.removed_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  removed_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- RLS y permisos
-- ---------------------------------------------------------------------
alter table public.event         enable row level security;
alter table public.admins        enable row level security;
alter table public.participants  enable row level security;
alter table public.pairs         enable row level security;
alter table public.removed_users enable row level security;

revoke all on public.event, public.admins, public.participants, public.pairs, public.removed_users
  from anon, authenticated;
grant select on public.participants, public.pairs to authenticated;

create policy participants_select_self_or_partner on public.participants
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.pairs p
      where p.user_id = (select auth.uid())
        and p.partner_id = participants.user_id
    )
  );

create policy pairs_select_own on public.pairs
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Helpers internos (schema private: no expuesto por la API)
-- ---------------------------------------------------------------------
create or replace function private.html_escape(t text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(t, ''),
    '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$$;

create or replace function private.require_user()
returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '28000';
  end if;
  return v;
end $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admins a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create or replace function private.require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_user();
  if not public.is_admin() then
    raise exception 'Solo el administrador puede hacer esto.' using errcode = '42501';
  end if;
end $$;

-- Encola un correo por participante con su pareja y sus regalos (Brevo vía pg_net).
-- Los correos salen cuando la transacción hace commit. Devuelve cuántos encoló.
create or replace function private.send_pair_emails(p_app_url text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  e       public.event;
  v_key   text;
  v_req   bigint;
  v_html  text;
  v_text  text;
  v_gifts text;
  v_url   text := case when p_app_url ~* '^https?://' then p_app_url else null end;
  n       integer := 0;
  r       record;
begin
  select * into e from public.event where id = 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'brevo_api_key' limit 1;
  if v_key is null or e.mail_sender_email is null then
    raise warning 'Correo no configurado (falta brevo_api_key en Vault o event.mail_sender_email).';
    return 0;
  end if;

  for r in
    select me.user_id, me.email, me.name as my_name,
           pa.name as partner_name,
           pa.gift1, pa.gift2, pa.gift3, pa.link1, pa.link2, pa.link3
    from public.pairs p
    join public.participants me on me.user_id = p.user_id
    join public.participants pa on pa.user_id = p.partner_id
  loop
    v_gifts := '';
    v_gifts := v_gifts || '<li>' || private.html_escape(r.gift1)
      || case when r.link1 is not null then ' — <a href="' || private.html_escape(r.link1) || '">ver referencia</a>' else '' end || '</li>';
    v_gifts := v_gifts || '<li>' || private.html_escape(r.gift2)
      || case when r.link2 is not null then ' — <a href="' || private.html_escape(r.link2) || '">ver referencia</a>' else '' end || '</li>';
    v_gifts := v_gifts || '<li>' || private.html_escape(r.gift3)
      || case when r.link3 is not null then ' — <a href="' || private.html_escape(r.link3) || '">ver referencia</a>' else '' end || '</li>';

    v_html :=
      '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;color:#1f2a24">'
      || '<h2 style="color:#1f4d3a">🎁 ' || private.html_escape(e.name) || '</h2>'
      || '<p>Hola ' || private.html_escape(r.my_name) || ',</p>'
      || '<p>Ya se hizo el sorteo. Tu pareja es <strong>' || private.html_escape(r.partner_name) || '</strong>.</p>'
      || '<p>Estos son los regalos que eligió (de hasta $' || e.gift_budget || ' cada uno). Escoge uno:</p>'
      || '<ul>' || v_gifts || '</ul>'
      || case when v_url is not null
           then '<p><a href="' || private.html_escape(v_url) || '">Ver en la app</a></p>' else '' end
      || '<p style="color:#6b6b6b;font-size:12px">Nadie más ve lo que eligió tu pareja. ¡No le digas que te tocó! 🤫</p>'
      || '</div>';

    v_text := 'Hola ' || r.my_name || '. Tu pareja es ' || r.partner_name || '. Sus regalos: 1) '
      || r.gift1 || coalesce(' (' || r.link1 || ')', '') || ' 2) '
      || r.gift2 || coalesce(' (' || r.link2 || ')', '') || ' 3) '
      || r.gift3 || coalesce(' (' || r.link3 || ')', '')
      || coalesce('. App: ' || v_url, '');

    select net.http_post(
      url     := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('api-key', v_key, 'Content-Type', 'application/json', 'Accept', 'application/json'),
      body    := jsonb_build_object(
        'sender',      jsonb_build_object('name', e.mail_sender_name, 'email', e.mail_sender_email),
        'to',          jsonb_build_array(jsonb_build_object('email', r.email, 'name', r.my_name)),
        'subject',     '🎁 Tu pareja del ' || e.name,
        'htmlContent', v_html,
        'textContent', v_text
      ),
      timeout_milliseconds := 10000
    ) into v_req;

    update public.pairs set email_request_id = v_req where user_id = r.user_id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- API para participantes
-- ---------------------------------------------------------------------

-- Estado general visible para cualquier usuario autenticado (sin datos de otros).
create or replace function public.get_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  e public.event;
begin
  select * into e from public.event where id = 1;
  return jsonb_build_object(
    'event_name',        e.name,
    'gift_budget',       e.gift_budget,
    'registration_open', e.registration_open,
    'drawn',             e.drawn_at is not null,
    'drawn_at',          e.drawn_at,
    'participant_count', (select count(*) from public.participants),
    'is_registered',     exists (select 1 from public.participants where user_id = v_uid),
    'is_removed',        exists (select 1 from public.removed_users where user_id = v_uid),
    'is_admin',          public.is_admin()
  );
end $$;

-- Alta o edición de la lista de regalos propia. Cualquier cuenta de Google puede registrarse.
create or replace function public.save_wishlist(
  p_name  text,
  p_gift1 text, p_gift2 text, p_gift3 text,
  p_link1 text default null, p_link2 text default null, p_link3 text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_user();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  e public.event;
begin
  -- FOR SHARE: bloquea contra un sorteo simultáneo (que toma FOR UPDATE).
  select * into e from public.event where id = 1 for share;

  if not e.registration_open or e.drawn_at is not null then
    raise exception 'El registro está cerrado.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.removed_users where user_id = v_uid) then
    raise exception 'El organizador te quitó de este intercambio.' using errcode = 'P0001';
  end if;

  if v_email = '' then
    raise exception 'Tu cuenta no tiene correo.' using errcode = 'P0001';
  end if;

  insert into public.participants as pt (user_id, email, name, gift1, gift2, gift3, link1, link2, link3)
  values (
    v_uid, v_email, btrim(p_name), btrim(p_gift1), btrim(p_gift2), btrim(p_gift3),
    nullif(btrim(p_link1), ''), nullif(btrim(p_link2), ''), nullif(btrim(p_link3), '')
  )
  on conflict (user_id) do update set
    name  = excluded.name,
    gift1 = excluded.gift1, gift2 = excluded.gift2, gift3 = excluded.gift3,
    link1 = excluded.link1, link2 = excluded.link2, link3 = excluded.link3,
    updated_at = now();
exception
  when check_violation then
    raise exception 'Revisa los datos: nombre (máx. 60), regalos (máx. 200) y links que empiecen con http:// o https://.'
      using errcode = 'P0001';
end $$;

-- Salirse del intercambio (solo antes del sorteo y con registro abierto).
create or replace function public.leave_event()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  e public.event;
begin
  select * into e from public.event where id = 1 for share;
  if not e.registration_open or e.drawn_at is not null then
    raise exception 'Ya no puedes salirte: el registro está cerrado.' using errcode = 'P0001';
  end if;
  delete from public.participants where user_id = v_uid;
end $$;

-- ---------------------------------------------------------------------
-- API de administración
-- ---------------------------------------------------------------------

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.event;
begin
  perform private.require_admin();
  select * into e from public.event where id = 1;
  return jsonb_build_object(
    'event_name',        e.name,
    'gift_budget',       e.gift_budget,
    'registration_open', e.registration_open,
    'drawn_at',          e.drawn_at,
    'mail_configured',   e.mail_sender_email is not null
                         and exists (select 1 from vault.decrypted_secrets where name = 'brevo_api_key'),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id',      pt.user_id,
               'name',         pt.name,
               'email',        pt.email,
               'created_at',   pt.created_at,
               'email_status', case
                                 when p.email_request_id is null then null
                                 when r.id is null then 'pendiente'
                                 when r.status_code between 200 and 299 then 'enviado'
                                 else 'error ' || coalesce(r.status_code::text, r.error_msg, '?')
                               end
             ) order by pt.created_at)
      from public.participants pt
      left join public.pairs p on p.user_id = pt.user_id
      left join net._http_response r on r.id = p.email_request_id
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.admin_set_registration(p_open boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_open and exists (select 1 from public.event where id = 1 and drawn_at is not null) then
    raise exception 'El sorteo ya se hizo; reinícialo antes de reabrir el registro.' using errcode = 'P0001';
  end if;
  update public.event set registration_open = p_open where id = 1;
end $$;

-- Quita a una persona de la lista y le impide volver a registrarse. Solo antes del sorteo.
create or replace function public.admin_remove_participant(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  perform private.require_admin();
  perform 1 from public.event where id = 1 and drawn_at is null for update;
  if not found then
    raise exception 'El sorteo ya se hizo; deshazlo antes de quitar a alguien.' using errcode = 'P0001';
  end if;

  delete from public.participants where user_id = p_user_id returning email into v_email;
  if v_email is null then
    raise exception 'Esa persona ya no está en la lista.' using errcode = 'P0001';
  end if;

  insert into public.removed_users (user_id, email) values (p_user_id, v_email)
  on conflict (user_id) do nothing;
end $$;

-- Sorteo: parejas mutuas al azar. Requiere registro cerrado y número par (>= 2).
create or replace function public.admin_draw(p_app_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.event;
  v_count integer;
  v_emails integer;
begin
  perform private.require_admin();
  select * into e from public.event where id = 1 for update;

  if e.drawn_at is not null then
    raise exception 'El sorteo ya se hizo.' using errcode = 'P0001';
  end if;
  if e.registration_open then
    raise exception 'Primero cierra el registro.' using errcode = 'P0001';
  end if;

  select count(*) into v_count from public.participants;
  if v_count < 2 or v_count % 2 <> 0 then
    raise exception 'Se necesita un número par de participantes (hay %).', v_count using errcode = 'P0001';
  end if;

  -- gen_random_uuid() usa el generador criptográfico de Postgres.
  with shuffled as (
    select user_id, row_number() over (order by gen_random_uuid()) - 1 as rn
    from public.participants
  )
  insert into public.pairs (user_id, partner_id)
  select a.user_id, b.user_id
  from shuffled a
  join shuffled b on b.rn = case when a.rn % 2 = 0 then a.rn + 1 else a.rn - 1 end;

  update public.event set drawn_at = now() where id = 1;
  v_emails := private.send_pair_emails(p_app_url);

  return jsonb_build_object('participants', v_count, 'emails_queued', v_emails);
end $$;

create or replace function public.admin_resend_emails(p_app_url text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if not exists (select 1 from public.event where id = 1 and drawn_at is not null) then
    raise exception 'Todavía no hay sorteo.' using errcode = 'P0001';
  end if;
  return private.send_pair_emails(p_app_url);
end $$;

-- Deshace el sorteo (para pruebas o para repetirlo). Deja el registro cerrado.
create or replace function public.admin_reset_draw()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  perform 1 from public.event where id = 1 for update;
  delete from public.pairs;
  update public.event set drawn_at = null where id = 1;
end $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución: solo usuarios autenticados, solo la API pública.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.is_admin(),
  public.get_status(),
  public.save_wishlist(text, text, text, text, text, text, text),
  public.leave_event(),
  public.admin_overview(),
  public.admin_set_registration(boolean),
  public.admin_remove_participant(uuid),
  public.admin_draw(text),
  public.admin_resend_emails(text),
  public.admin_reset_draw()
from public, anon;

grant execute on function
  public.is_admin(),
  public.get_status(),
  public.save_wishlist(text, text, text, text, text, text, text),
  public.leave_event(),
  public.admin_overview(),
  public.admin_set_registration(boolean),
  public.admin_remove_participant(uuid),
  public.admin_draw(text),
  public.admin_resend_emails(text),
  public.admin_reset_draw()
to authenticated;
