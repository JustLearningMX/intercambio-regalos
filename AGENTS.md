# AGENTS.md

Guía para agentes de IA (Claude Code, Codex, etc.) que trabajen en este repo.
Las decisiones de arquitectura y diseño viven en [DESIGN.md](DESIGN.md), la puesta en marcha en [README.md](README.md) y la historia en [CHANGELOG.md](CHANGELOG.md).

## Qué es

Una app web pequeña para un **intercambio de regalos en parejas**:

1. Cualquier persona entra con Google (sin invitación), escribe su nombre y 3 regalos (alrededor de $100 cada uno). El admin puede quitar a alguien de la lista antes del sorteo.
2. El organizador (admin) cierra el registro y hace el sorteo, que solo se permite con un número par de participantes.
3. A cada quien le llega un correo con su pareja y los 3 regalos de esa persona, y también los ve en la app.
4. **Nadie ve las listas de los demás**, salvo la de su pareja. Como dueño de Supabase, el organizador podría ver los datos en el dashboard; esto es aceptado (Nivel 1, ver DESIGN.md).

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | Vite + TypeScript sin framework, servido en **GitHub Pages** |
| Auth | Supabase Auth con proveedor **Google** (flujo PKCE) |
| Datos / lógica | Supabase **Postgres + RLS + funciones SQL `SECURITY DEFINER`** |
| Correo | **Brevo** vía `pg_net` desde SQL; la API key está en **Supabase Vault** |
| CI/CD | `.github/workflows/deploy.yml`: pruebas SQL → build → Pages |

No hay backend propio ni Edge Functions; toda la lógica de servidor está en SQL.

## Estructura

```
index.html                 entrada de Vite (la app)
privacidad.html            política de privacidad (requerida por Google OAuth)
terminos.html              condiciones del servicio (requeridas por Google OAuth)
src/
  main.ts                  arranque, sesión y ruteo por estado
  supabase.ts              cliente Supabase + appUrl()
  api.ts                   llamadas a RPC/tablas (tipadas)
  ui.ts                    helper h() para el DOM (sin innerHTML), toast, withBusy
  views/participant.ts     login, formulario, resumen y vista de pareja
  views/admin.ts           panel del organizador
  styles.css               estilos (tokens en DESIGN.md)
supabase/
  migrations/0001_init.sql esquema, RLS y funciones (fuente de verdad del backend)
  migrations/0002_*.sql    lista de participantes (solo nombres)
  migrations/0003_*.sql    fix de admin_reset_draw (pg-safeupdate)
  migrations/0004_*.sql    admin_verify_draw: verificación del sorteo con solo conteos
  setup.example.sql        plantilla de configuración del evento (admin, remitente, Vault)
tests/sql.test.mjs         pruebas de seguridad y lógica SQL con PGlite
.github/workflows/deploy.yml
```

## Comandos

```bash
npm install
npm run dev        # servidor local (necesita .env.local, ver .env.example)
npm run build      # tsc --noEmit + vite build → dist/
npm run test:sql   # aplica las migraciones en PGlite y verifica RLS, sorteo y correos
```

Antes de dar por terminado un cambio, corre `npm run build` y `npm run test:sql`.

## Reglas del proyecto

- **Idioma:** la UI, los mensajes de error SQL y la documentación van en español (México). Los nombres de código van en inglés.
- **Seguridad de datos (no negociable):**
  - El cliente **nunca** escribe directo en tablas. Toda escritura pasa por una función `public.*` `SECURITY DEFINER` con `set search_path = ''`, que valida la sesión (`private.require_user`) y, si aplica, el rol (`private.require_admin`).
  - Las únicas lecturas directas permitidas son `participants` (fila propia + pareja) y `pairs` (fila propia), controladas por RLS.
  - Ninguna respuesta de admin debe incluir regalos ni parejas.
  - Las funciones internas van en el schema `private`, que no está expuesto en la API.
  - Toda función pública nueva necesita `revoke ... from public, anon` y `grant ... to authenticated`.
- **UI:** para confirmar usa `confirmDialog()` y para avisar usa `toast()` (ambos en `src/ui.ts`). Nunca `window.confirm`/`alert`/`prompt`.
- **XSS:** en el frontend no se usa `innerHTML` con datos de usuario; usa `h()` de `src/ui.ts`. Los links pasan por `safeUrl()`. En SQL, el HTML del correo usa `private.html_escape()`.
- **Migraciones:** son append-only. No edites una migración ya aplicada en producción; crea `0002_*.sql`, etc. `0001` a `0003` ya están aplicadas en producción: **no se editan**. Cada migración nueva se ejecuta a mano en el SQL Editor de Supabase **antes** de publicar el frontend que la usa.
- **Secretos:** nunca en el repo. La API key de Brevo va en Vault. `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` son públicas y van en variables del repo en GitHub.
- **Pruebas:** cualquier cambio en SQL debe venir con su caso en `tests/sql.test.mjs`.
- **pg-safeupdate:** en Supabase, todo `DELETE`/`UPDATE` necesita `WHERE`, también dentro de funciones. Para afectar todas las filas usa `where true`. La prueba SQL lo verifica.
- **Simplicidad:** es una app para un grupo pequeño. Evita frameworks y dependencias nuevas sin una razón clara.

## Mantener la documentación

Con cada cambio relevante, actualiza en el mismo commit:

- `CHANGELOG.md`: entrada en `[Unreleased]` (Added / Changed / Fixed / Security).
- `DESIGN.md`: si cambia la arquitectura, el modelo de datos, la seguridad, los flujos o el estilo visual.
- `README.md`: si cambian los pasos de instalación o configuración.
- `AGENTS.md`: si cambian la estructura, los comandos o las reglas.

## Restricciones del entorno

- No hagas push ni crees repos remotos sin que el usuario lo pida.
- **Push:** la llave SSH de esta máquina es de otra cuenta (`hiramchavezmx`). Este repo usa un remote HTTPS con `gh auth git-credential`, configurado en `.git/config` local. No lo cambies a SSH.
- No escribas en el repo/sitio personal `justlearningmx.github.io`. Este proyecto se publica en su propio repo, como sitio de proyecto.

## Pendientes / roadmap

- [x] Crear el proyecto en Supabase (`qhkdgxanrrmrtiisjzjd`) y aplicar `0001_init.sql`.
- [x] Ejecutar `setup.sql` (admin, remitente, key de Brevo) y las migraciones `0002` y `0003`.
- [x] Configurar el OAuth de Google (Google Cloud + Supabase). Para publicarla en producción se necesitan la página principal y los links de privacidad y condiciones desplegados en Pages.
- [x] Crear la cuenta de Brevo y verificar el remitente (Gmail; los correos llegan a la bandeja de entrada).
- [x] Crear el repo en GitHub (`JustLearningMX/intercambio-regalos`, público), poner las variables y activar Pages con GitHub Actions → https://justlearningmx.github.io/intercambio-regalos/
- [x] Prueba de punta a punta con 2 cuentas reales (2026-12-15): sorteo, correo y deshacer sorteo OK. Registro reabierto y link compartido con el grupo.
- [ ] Sortear con el grupo real.
- [ ] **Solo si alguien lo pide**, participantes sin Google. El organizador decidió no construirlo antes de tiempo:
  - A) Login con código por correo (Supabase email OTP). Requiere configurar Brevo como SMTP en Supabase, porque el SMTP por defecto solo envía a miembros del proyecto.
  - C) Alta manual desde el panel de admin, para alguien sin correo. Contra: el admin ve sus regalos y alguien tiene que avisarle quién le tocó.
- [ ] (Opcional) Soporte para varios eventos/grupos en el mismo proyecto.
