# DESIGN.md

Decisiones de diseño técnico y visual del intercambio de regalos.

## 1. Objetivos y no-objetivos

**Objetivos**
- Registro con cuenta de Google, nombre y 3 regalos de alrededor de $100.
- Sorteo al azar en **parejas mutuas** (A↔B); exige un número par de participantes.
- Cada participante ve solo su lista y, después del sorteo, la de su pareja.
- Aviso por correo con la pareja y sus regalos.
- Costo $0 y mantenimiento mínimo.

**No-objetivos**
- Varios eventos simultáneos (hay un solo evento; para otro se reinicia o se usa otro proyecto).
- Validar el precio real de los regalos (el monto es solo una guía).
- Ocultar los datos al dueño de la infraestructura (ver §4).

## 2. Arquitectura

```
Navegador ── GitHub Pages (HTML/JS estático)
   │
   │ supabase-js (HTTPS, JWT de sesión)
   ▼
Supabase
 ├─ Auth (Google OAuth, PKCE)
 ├─ PostgREST → tablas con RLS (solo lectura) + funciones RPC
 ├─ Postgres: lógica del sorteo en SQL
 ├─ Vault: API key de Brevo
 └─ pg_net ──HTTP──► Brevo API ──► correo a cada participante
```

**¿Por qué no un backend en el VPS de OCI?** Requeriría una API propia, HTTPS con dominio (Pages bloquea llamadas http), CORS, validación de tokens de Google y SMTP. Supabase ya trae Auth, RLS y ejecución en servidor sin costo.

**¿Por qué SQL + pg_net en vez de Edge Functions?** La configuración se reduce a pegar SQL en el editor de Supabase: no hay que instalar la CLI ni desplegar funciones. Además, `pg_net` manda los correos **después del commit**, así que si el sorteo falla no sale ningún correo.

## 3. Modelo de datos

| Tabla | Contenido | Acceso del cliente |
|---|---|---|
| `event` (1 fila) | nombre, presupuesto, `registration_open`, `drawn_at`, remitente del correo | Ninguno (solo vía RPC) |
| `admins` | correos con rol de admin | Ninguno |
| `participants` | `user_id`, email, nombre, `gift1..3`, `link1..3` | `SELECT` de la fila propia y la de la pareja (RLS) |
| `pairs` | `user_id → partner_id` (ambos sentidos), `email_request_id` | `SELECT` de la fila propia (RLS) |
| `removed_users` | personas que el admin quitó (no pueden re-registrarse) | Ninguno |

Restricciones: nombre ≤ 60, regalo ≤ 200, links opcionales que deben empezar con `http(s)://` (≤ 500).

### API (RPC)

| Función | Quién | Qué hace |
|---|---|---|
| `get_status()` | autenticado | estado del evento, conteo, si estoy registrado, si me quitaron o soy admin |
| `save_wishlist(name, gift1..3, link1..3)` | autenticado | alta o edición; solo con el registro abierto y si no fue quitado |
| `list_participants()` | registrado o admin | nombres de todos los registrados + `is_me` (sin email, regalos, ids ni parejas) |
| `leave_event()` | autenticado | salirse; solo con el registro abierto |
| `admin_overview()` | admin | estado, `user_id`, nombres, emails y estado de los correos (**sin regalos ni parejas**) |
| `admin_set_registration(open)` | admin | abrir o cerrar el registro (no se puede reabrir después del sorteo) |
| `admin_remove_participant(user_id)` | admin | quita a alguien (borra sus regalos) y le impide volver; solo antes del sorteo |
| `admin_draw(app_url)` | admin | sorteo y encolado de correos |
| `admin_resend_emails(app_url)` | admin | reenvía los correos |
| `admin_reset_draw()` | admin | borra las parejas (para pruebas o para repetir el sorteo) |
| `admin_verify_draw()` | admin | verifica el sorteo con **solo conteos** (participantes, asignaciones, sin pareja, repetidos, no mutuas, consigo mismo y `ok`), sin nombres ni ids |

## 4. Seguridad y privacidad

**Nivel elegido: 1 (RLS).**
- Ningún participante puede leer la lista de otro, salvo la de su pareja después del sorteo.
- La app no tiene ninguna pantalla que muestre regalos o parejas ajenos, tampoco para el admin.
- El dueño del proyecto de Supabase sí puede ver todo desde el dashboard. El organizador lo aceptó (2026-12-15).
- Se descartó el Nivel 2 (cifrado de extremo a extremo con llaves en el navegador), porque impedía mandar los regalos en el correo y obligaba a capturarlos después del sorteo.

**Controles**
- RLS habilitado en todas las tablas y `revoke all` para `anon`/`authenticated`. Solo se otorga `SELECT` en `participants` y `pairs`.
- Las escrituras pasan solo por funciones `SECURITY DEFINER` con `search_path = ''`.
- El correo del participante se toma del JWT (`auth.jwt()->>'email'`), no de lo que mande el cliente.
- Sorteo y altas se serializan con un lock sobre `event` (`FOR UPDATE` contra `FOR SHARE`).
- **Integridad del sorteo:** la tabla `pairs` la garantiza por sí misma: `user_id` es PK (una pareja por persona), `partner_id` es `UNIQUE` (a nadie le tocan dos) y `check (user_id <> partner_id)` (nadie consigo mismo). `admin_draw` revisa que el número sea par y corre en una sola transacción. Después del sorteo, el panel llama a `admin_verify_draw()` y muestra "✓ Sorteo verificado" o la lista de problemas, sin revelar parejas.
- La aleatoriedad viene de `gen_random_uuid()`, que usa el generador criptográfico de Postgres.
- **Entrada abierta:** cualquier cuenta de Google puede registrarse (decisión del organizador, 2026-12-15; se quitó el código de invitación). El control es manual: el admin revisa la lista y quita a quien no corresponda, antes de cerrar el registro. Para volver a admitir a alguien: `delete from public.removed_users where email = ...` en SQL.
- En el frontend se construye el DOM sin `innerHTML` y se filtran las URLs (`safeUrl`).
- En el correo se escapa todo el texto (`private.html_escape`) y la `app_url` solo se acepta si es `http(s)`.

## 5. Flujos

**Participante:** abre el link de la app → entra con Google → llena el formulario → ve un resumen que puede editar o del que puede salirse → después del sorteo ve a su pareja.

**Admin:** comparte el link → espera a que se registren → quita a quien no corresponda → cierra el registro → revisa que el número sea par → sortea → revisa el estado de los correos (`enviado` o `error`) → reenvía si hace falta.

**Estados de la pantalla principal** (`views/participant.ts`):

| drawn | registrado | registro abierto | Vista |
|---|---|---|---|
| sí | sí | – | Pareja + regalos |
| sí | no | – | "No te registraste" |
| – | no (quitado) | – | "No estás en este intercambio" |
| no | sí | – | Resumen (o formulario si está editando) |
| no | no | sí | Formulario de alta |
| no | no | no | "Registro cerrado" |

Si es admin, además se muestra el panel del organizador. Si no es admin pero está registrado, se muestra la tarjeta **"Quiénes participan"** (solo nombres).

## 6. Diseño visual

Estilo cálido y navideño, pero sobrio. Mobile-first, con una sola columna de máximo 640px.

| Token | Valor | Uso |
|---|---|---|
| `--c-bg` | `#fbf7f0` | fondo crema |
| `--c-primary` | `#1f4d3a` | verde pino: barra superior, números, botón secundario |
| `--c-accent` | `#b3263e` | arándano: CTA principal, eyebrow, links |
| `--c-gold` | `#d9a441` | dorado: foco, borde del panel de admin |
| `--c-ink` / `--c-muted` | `#1f2a24` / `#6a6f6b` | texto |
| `--font-display` | Iowan / Palatino / Georgia | títulos (serif, sin fuentes externas) |
| `--font-body` | system-ui | cuerpo |
| `--radius` | 16px tarjetas, 10px controles, botones en píldora | |

Componentes: `card`, `btn` (`--primary`, `--secondary`, `--ghost`, `--danger`, `--danger-ghost`, `--lg`, `--sm`), `dialog` (confirmación propia con `confirmDialog()`, tonos `primary`/`danger`; **no usar `window.confirm`/`alert`**), `toasts`/`toast` (avisos apilados con ícono y cerrar; errores 8 s, éxito 3.5 s), `chips`, `field`, `gift` (fieldset), `gift-list`, `stat`, `badge`, `toast`, `alert`.

Móvil: diseño de una columna; en pantallas de hasta 480px los botones de acción van a todo lo ancho (el principal arriba) y bajan márgenes y tamaños de título; con `pointer: coarse` todo botón mide al menos 44px. Se revisa emulando un iPhone de 390px.

Accesibilidad: foco visible en dorado, `aria-live` en el contenedor, `role=alert` en los errores, `prefers-reduced-motion` respetado y contraste AA en texto y botones.

## 7. Páginas legales

Google exige página principal, política de privacidad y condiciones del servicio para pasar la pantalla de consentimiento de *Testing* a *In production*. Por eso existen `privacidad.html` y `terminos.html` como entradas adicionales del build de Vite (`vite.config.ts`), con los estilos compartidos y enlazadas desde el pie de `index.html`. Si cambia el uso de datos (por ejemplo, otro proveedor), hay que actualizar `privacidad.html`.

## 8. Limitaciones conocidas

- Supabase rechaza `DELETE`/`UPDATE` sin `WHERE` en peticiones de la API (pg-safeupdate). Para afectar todas las filas se usa `where true`.

- Un solo evento por proyecto de Supabase.
- Brevo enviando desde un remitente `@gmail.com` puede caer en spam (por DMARC). Si pasa, usar un dominio propio. De todas formas la app siempre muestra a la pareja.
- Los proyectos gratuitos de Supabase se pausan después de 7 días sin actividad; se reactivan desde el dashboard.
- `net._http_response` guarda las respuestas unas 6 horas, así que después el estado del correo aparece como "pendiente".
