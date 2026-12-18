import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

// Prueba las migraciones contra PGlite (Postgres en WASM) simulando lo que Supabase
// provee: roles anon/authenticated, auth.uid()/auth.jwt(), Vault y pg_net.
// Uso: npm run test:sql

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite();

const stubs = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
create schema extensions;
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create schema net;
create sequence net.seq;
create table net.requests (id bigint, url text, headers jsonb, body jsonb);
create table net._http_response (id bigint, status_code int, error_msg text);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint
language plpgsql as $$ declare i bigint := nextval('net.seq'); begin
  insert into net.requests values (i, url, headers, body); return i; end $$;
`;

await db.exec(stubs);
for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) {
  const sql = readFileSync(new URL(f, migrationsDir), 'utf8').replace(/create extension if not exists pg_net[^;]*;/, '');
  await db.exec(sql);
}
console.log('✔ migración aplicada');

const U = Array.from({ length: 6 }, (_, i) => `00000000-0000-0000-0000-00000000000${i + 1}`);
const EMAIL = (i) => (i === 3 ? 'admin@x.com' : `u${i + 1}@x.com`);
for (const id of U) await db.query('insert into auth.users values ($1)', [id]);
await db.exec(`insert into public.admins values ('admin@x.com');
  update public.event set mail_sender_email = 'org@x.com';
  insert into vault.decrypted_secrets values ('brevo_api_key', 'xkeysib-test');`);

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✔' : '✖'} ${msg}`); if (!cond) failures++; };

async function as(i, fn) {
  await db.exec('reset role');
  if (i === null) {
    await db.exec(`set request.jwt.claims = ''; set role anon`);
  } else {
    const claims = JSON.stringify({ sub: U[i], email: EMAIL(i), role: 'authenticated' });
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
    await db.exec('set role authenticated');
  }
  try { return await fn(); } finally { await db.exec('reset role'); }
}
async function expectError(promise, re, msg) {
  try { await promise; ok(false, `${msg} (no lanzó error)`); }
  catch (e) { ok(re.test(e.message), `${msg} → "${e.message}"`); }
}
const save = (i, name = `Persona ${i + 1}`, link = null) =>
  as(i, () => db.query('select public.save_wishlist($1,$2,$3,$4,$5,null,null)',
    [name, `regalo A de ${i + 1}`, `regalo B de ${i + 1}`, `regalo C de ${i + 1}`, link]));

// --- anon -----------------------------------------------------------------
await expectError(as(null, () => db.query('select public.get_status()')), /permission denied/, 'anon no puede llamar get_status');

// --- registro ---------------------------------------------------------------
await save(0, '<b>Ana</b> & "co"', 'https://example.com/taza?a=1&b=2');
ok(true, 'registro sin invitación');
await expectError(save(1, 'X', 'javascript:alert(1)'), /Revisa los datos/, 'link no http rechazado');
await save(0, 'Ana editada', 'https://example.com/taza?a=1&b=2');
ok(true, 'edición de la propia lista');
for (const i of [1, 2, 3, 4]) await save(i);

const s0 = await as(0, () => db.query('select public.get_status() s'));
ok(s0.rows[0].s.participant_count === 5 && s0.rows[0].s.is_registered && !s0.rows[0].s.is_admin, 'get_status de participante');

const vis0 = await as(0, () => db.query('select user_id from public.participants'));
ok(vis0.rows.length === 1 && vis0.rows[0].user_id === U[0], 'antes del sorteo solo ve su propia fila');

await expectError(as(0, () => db.query(`insert into public.participants (user_id,email,name,gift1,gift2,gift3) values ($1,'a','a','a','a','a')`, [U[0]])),
  /permission denied/, 'insert directo bloqueado');
await expectError(as(0, () => db.query(`update public.participants set name='hack'`)), /permission denied/, 'update directo bloqueado');
await expectError(as(0, () => db.query('select * from public.event')), /permission denied/, 'tabla event no legible directamente');
await expectError(as(0, () => db.query('select private.send_pair_emails($1)', ['x'])), /permission denied/, 'funciones private no ejecutables');

// --- lista de participantes (0002) ----------------------------------------
await expectError(as(null, () => db.query('select public.list_participants()')), /permission denied/, 'anon no ve la lista');
await expectError(as(5, () => db.query('select public.list_participants()')), /Regístrate/, 'no registrado no ve la lista');
const lista = (await as(1, () => db.query('select public.list_participants() l'))).rows[0].l;
ok(lista.length === 5 && lista.filter((p) => p.is_me).length === 1 && lista.find((p) => p.is_me).name === 'Persona 2',
  'registrado ve los 5 nombres y se identifica a sí mismo');
ok(lista.every((p) => Object.keys(p).sort().join() === 'is_me,name'), 'la lista solo trae nombre e is_me (sin email, regalos ni ids)');

// --- quitar persona ------------------------------------------------------
await expectError(as(0, () => db.query('select public.admin_remove_participant($1)', [U[4]])), /Solo el administrador/, 'no-admin no puede quitar');
await as(3, () => db.query('select public.admin_remove_participant($1)', [U[4]]));
const st4 = (await as(4, () => db.query('select public.get_status() s'))).rows[0].s;
ok(!st4.is_registered && st4.is_removed && st4.participant_count === 4, 'persona quitada: ya no está y queda marcada');
await expectError(save(4), /te quitó/, 'persona quitada no puede volver a registrarse');
await expectError(as(3, () => db.query('select public.admin_remove_participant($1)', [U[4]])), /ya no está/, 'quitar dos veces da error claro');
await db.exec(`delete from public.removed_users where user_id = '${U[4]}'`);
await save(4);
ok(true, 'tras desbloquear en SQL puede volver a registrarse');

// --- admin ----------------------------------------------------------------
await expectError(as(0, () => db.query('select public.admin_overview()')), /Solo el administrador/, 'no-admin no ve el panel');
await expectError(as(0, () => db.query(`select public.admin_draw('x')`)), /Solo el administrador/, 'no-admin no sortea');
await expectError(as(3, () => db.query(`select public.admin_draw('https://app')`)), /cierra el registro/, 'no se sortea con registro abierto');
await as(3, () => db.query('select public.admin_set_registration(false)'));
await expectError(save(5), /registro está cerrado/, 'registro cerrado rechaza altas');
await expectError(as(4, () => db.query('select public.leave_event()')), /Ya no puedes salirte/, 'no se puede salir con registro cerrado');
await expectError(as(3, () => db.query(`select public.admin_draw('https://app')`)), /número par.*hay 5/, 'impar rechazado');

await as(3, () => db.query('select public.admin_set_registration(true)'));
await save(5);
await as(3, () => db.query('select public.admin_set_registration(false)'));
const draw = await as(3, () => db.query(`select public.admin_draw('https://app.example/regalos/') r`));
ok(draw.rows[0].r.participants === 6 && draw.rows[0].r.emails_queued === 6, `sorteo: ${JSON.stringify(draw.rows[0].r)}`);
await expectError(as(3, () => db.query(`select public.admin_draw('https://app')`)), /ya se hizo/, 'no se sortea dos veces');
await expectError(as(3, () => db.query('select public.admin_set_registration(true)')), /reinícialo/, 'no se reabre tras sorteo');

// --- parejas --------------------------------------------------------------
const pairs = (await db.query('select user_id, partner_id from public.pairs')).rows;
const map = Object.fromEntries(pairs.map((p) => [p.user_id, p.partner_id]));
ok(pairs.length === 6 && pairs.every((p) => map[p.partner_id] === p.user_id && p.user_id !== p.partner_id), 'parejas mutuas, sin auto-pareja, todos asignados');

for (let i = 0; i < 6; i++) {
  const rows = (await as(i, () => db.query('select user_id from public.participants'))).rows.map((r) => r.user_id).sort();
  const expected = [U[i], map[U[i]]].sort();
  const pr = (await as(i, () => db.query('select partner_id from public.pairs'))).rows;
  ok(JSON.stringify(rows) === JSON.stringify(expected) && pr.length === 1, `usuario ${i + 1} ve solo su fila y la de su pareja`);
}

// --- verificación del sorteo (0004) ------------------------------------------
const verify = async () => (await as(3, () => db.query('select public.admin_verify_draw() v'))).rows[0].v;
await expectError(as(null, () => db.query('select public.admin_verify_draw()')), /permission denied/, 'anon no verifica el sorteo');
await expectError(as(0, () => db.query('select public.admin_verify_draw()')), /Solo el administrador/, 'no-admin no verifica el sorteo');
const v1 = await verify();
ok(v1.ok && v1.participants === 6 && v1.assigned === 6 && v1.without_partner === 0 && v1.duplicated === 0 && v1.not_mutual === 0 && v1.self_paired === 0,
  `verificación OK tras el sorteo: ${JSON.stringify(v1)}`);
ok(!/0000-0000|@x\.com|Persona|Ana/.test(JSON.stringify(v1)), 'la verificación no expone ids, correos ni nombres');

// Sorteos dañados a propósito (como superusuario) para ver que los detecta.
await db.exec(`delete from public.pairs where user_id = '${U[0]}'`);
const v2 = await verify();
ok(!v2.ok && v2.without_partner === 1 && v2.not_mutual === 1 && v2.assigned === 5, 'detecta a alguien sin pareja y una pareja no mutua');
await db.exec(`delete from public.pairs where true;
  insert into public.pairs (user_id, partner_id) values
  ('${U[0]}','${U[1]}'),('${U[1]}','${U[2]}'),('${U[2]}','${U[3]}'),
  ('${U[3]}','${U[4]}'),('${U[4]}','${U[5]}'),('${U[5]}','${U[0]}')`);
const v3 = await verify();
ok(!v3.ok && v3.not_mutual === 6 && v3.duplicated === 0, 'detecta parejas no mutuas (cadena en lugar de parejas)');
await db.exec('delete from public.pairs where true');
for (const p of pairs) await db.query('insert into public.pairs (user_id, partner_id) values ($1, $2)', [p.user_id, p.partner_id]);
ok((await verify()).ok, 'parejas originales restauradas');

// --- correos --------------------------------------------------------------
const reqs = (await db.query('select * from net.requests order by id')).rows;
const anaReq = reqs.find((r) => r.body.htmlContent.includes('Ana editada') && r.body.to[0].email !== 'u1@x.com');
ok(reqs.length === 6 && reqs.every((r) => r.url === 'https://api.brevo.com/v3/smtp/email' && r.headers['api-key'] === 'xkeysib-test'), '6 correos a Brevo con api-key');
ok(anaReq && anaReq.body.htmlContent.includes('href="https://example.com/taza?a=1&amp;b=2"'), 'link escapado en correo de la pareja de Ana');
const r0 = reqs.find((r) => r.body.to[0].email === 'u1@x.com');
ok(r0 && !r0.body.htmlContent.includes('regalo A de 1') && r0.body.htmlContent.includes('Hola Ana editada'), 'Ana recibe correo con su nombre en saludo y la lista de su pareja');
console.log('— muestra de correo —\n', anaReq?.body.subject, '\n', anaReq?.body.textContent);

// XSS en nombre
await db.exec(`update public.participants set name = '<script>x</script>' where user_id = '${U[1]}'`);
await as(3, () => db.query(`select public.admin_resend_emails('javascript:alert(1)')`));
const last = (await db.query('select body from net.requests order by id desc limit 6')).rows;
ok(last.every((r) => !r.body.htmlContent.includes('<script>') && !r.body.htmlContent.includes('javascript:')), 'HTML del correo escapado y app_url no-http descartada');

await db.exec(`insert into net._http_response select id, 201, null from net.requests`);
const ov = await as(3, () => db.query('select public.admin_overview() o'));
ok(ov.rows[0].o.participants.every((p) => p.user_id) && ov.rows[0].o.participants.length === 6 && ov.rows[0].o.participants.every((p) => p.email_status === 'enviado') && ov.rows[0].o.mail_configured,
  'admin_overview: 6 participantes, correos enviados, sin regalos en la respuesta');
ok(!JSON.stringify(ov.rows[0].o).includes('regalo A'), 'admin_overview no expone regalos');

await expectError(as(3, () => db.query('select public.admin_remove_participant($1)', [U[0]])), /deshazlo/, 'no se puede quitar después del sorteo');

// --- reset ----------------------------------------------------------------
await as(3, () => db.query('select public.admin_reset_draw()'));
const afterReset = (await db.query('select count(*)::int n from public.pairs')).rows[0].n;
const vis = await as(0, () => db.query('select user_id from public.participants'));
ok(afterReset === 0 && vis.rows.length === 1, 'reset borra parejas y vuelve a ocultar a la pareja');
const v4 = await verify();
ok(!v4.ok && !v4.drawn && v4.without_partner === 6, 'sin sorteo la verificación no da OK');

// --- pg-safeupdate ---------------------------------------------------------
// Supabase rechaza DELETE/UPDATE sin WHERE en peticiones de la API (también dentro de
// funciones). PGlite no tiene esa extensión, así que se revisa el código vigente de
// cada función (ya aplicadas todas las migraciones).
const funcs = (await db.query(`
  select n.nspname || '.' || p.proname as fn, p.prosrc as src
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')`)).rows;
const unsafe = [];
for (const { fn, src } of funcs) {
  const code = src.replace(/--[^\n]*/g, '');
  for (const stmt of code.split(';')) {
    const isDml = /(^|\s)(delete\s+from|update\s+[\w.]+\s+set)\s/i.test(stmt) && !/\binsert\b/i.test(stmt);
    if (isDml && !/\bwhere\b/i.test(stmt)) unsafe.push(`${fn}: ${stmt.trim().replace(/\s+/g, ' ')}`);
  }
}
ok(unsafe.length === 0, `sin DELETE/UPDATE sin WHERE (pg-safeupdate)${unsafe.length ? ' → ' + unsafe.join(' | ') : ''}`);

console.log(failures === 0 ? '\nTODO OK' : `\n${failures} FALLAS`);
process.exit(failures ? 1 : 0);
