# Changelog

Todos los cambios relevantes de este proyecto se documentan aquí.
Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/).

## [Unreleased]

### Changed
- **Diálogos de confirmación propios** en lugar de `window.confirm` (`confirmDialog` en `src/ui.ts`, con `<dialog>` nativo): ícono, título, texto, animación y fondo desenfocado; se cierran con Esc o tocando fuera. En acciones destructivas el foco empieza en "Cancelar". "Reenviar correos" ahora también pide confirmación.
- **Avisos (toasts) rediseñados:** tarjeta translúcida con ícono ✓/!, botón para cerrar, animación y apilado. Textos de los avisos más amables.

### Fixed
- **"Deshacer sorteo" no funcionaba en Supabase.** pg-safeupdate rechaza `DELETE` sin `WHERE` en peticiones de la API, y `admin_reset_draw` hacía `delete from public.pairs;`. Lo corrige la migración `0003_fix_reset_draw.sql`.
- Los avisos de error ahora duran 8 segundos (antes 4) para que alcancen a leerse.

### Added
- **Verificación del sorteo** en el panel del admin: después de sortear aparece "✓ Sorteo verificado" (todos con exactamente una pareja, parejas mutuas, nadie repetido, fuera ni consigo mismo) o, en rojo, qué falló. Usa la migración `0004_verify_draw.sql` (`admin_verify_draw()`), que devuelve **solo conteos**: no revela parejas, nombres ni ids. Las pruebas SQL dañan el sorteo a propósito para comprobar que lo detecta.
- Prueba que revisa que ninguna función vigente tenga `DELETE`/`UPDATE` sin `WHERE`, porque PGlite no reproduce pg-safeupdate.
- Lista **"Quiénes participan"** para los participantes registrados: solo nombres, sin correos, regalos ni parejas, y marca "Tú" en el propio. Va en la migración `0002_list_participants.sql` (`list_participants()`). Si falla, la app sigue funcionando sin la lista.
- El admin puede **quitar a una persona** de la lista antes del sorteo (`admin_remove_participant`). Se borran sus regalos y queda en `removed_users`, por lo que no puede volver a registrarse.

- Páginas `privacidad.html` y `terminos.html` (build multipágina de Vite) y pie con sus links. Google las exige para publicar la app OAuth en producción.

- Aviso en el login cuando se abre desde el navegador interno de Instagram, Facebook, TikTok o similares, donde Google bloquea el inicio de sesión, con botón para copiar el link.

### Changed
- UI móvil: objetivos táctiles de 44px o más, botones a todo lo ancho y espaciados compactos en pantallas de hasta 480px. Teclados y autocorrección adecuados por campo: URL sin mayúsculas, nombre con mayúsculas por palabra.
- Se quitó la línea "Participantes registrados: N" del resumen, porque la nueva lista ya muestra el conteo.
- Panel: se oculta "Reabrir registro" después del sorteo y la fecha del sorteo se muestra en formato corto.
- Se eliminó el código de invitación: cualquier cuenta de Google puede registrarse. Se quitaron `event.invite_code`, `admin_regenerate_invite_code` y `src/invite.ts`. `save_wishlist` ya no recibe código.
- El panel muestra "Link para compartir" (la URL de la app) en lugar del link de invitación.

## [0.1.0] - 2026-12-15

### Added
- Proyecto base: Vite + TypeScript sin framework, desplegable en GitHub Pages (`.github/workflows/deploy.yml`).
- Login con Google vía Supabase Auth (PKCE).
- Registro con código de invitación (`?invitacion=CODIGO`), nombre y 3 regalos con link opcional; edición y salida mientras el registro esté abierto.
- Panel del organizador: conteo, validación de número par, link de invitación, abrir/cerrar registro, regenerar código, sorteo, reenvío de correos y deshacer sorteo.
- Sorteo en parejas mutuas al azar (`admin_draw`) con aleatoriedad criptográfica.
- Correo a cada participante con su pareja y sus regalos, vía Brevo desde SQL (`pg_net` + Vault).
- Migración `supabase/migrations/0001_init.sql` con tablas, RLS y funciones RPC; plantilla `supabase/setup.example.sql`.
- Pruebas de base de datos con PGlite (`npm run test:sql`): permisos, RLS, sorteo, escape de HTML en correos.
- Documentación: README, AGENTS, CLAUDE, DESIGN y CHANGELOG.

### Security
- Escrituras solo vía funciones `SECURITY DEFINER`; lectura limitada por RLS a la fila propia y a la de la pareja.
- El panel de admin no expone regalos ni parejas.
- Sin `innerHTML` con datos de usuario; links filtrados a `http(s)`; HTML del correo escapado.
