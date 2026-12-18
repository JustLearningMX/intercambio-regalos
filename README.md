# 🎁 Intercambio de regalos

App sencilla para organizar un intercambio de regalos **en parejas**:

- Cada quien entra con su **cuenta de Google** y registra su nombre y **3 opciones de regalo** (alrededor de $100 cada una).
- El organizador cierra el registro y hace el **sorteo al azar**. Se necesita un número **par** de participantes.
- A cada quien le llega un **correo** con su pareja y sus 3 regalos, y también lo puede ver en la app.
- **Nadie ve lo que eligieron los demás**, solo lo de su pareja.

Stack: **Vite + TypeScript** en **GitHub Pages**, más **Supabase** (Auth con Google, Postgres con RLS y lógica en SQL) y **Brevo** para los correos. Sin backend propio y con costo $0. Los detalles están en [DESIGN.md](DESIGN.md).

---

## Puesta en marcha (una sola vez, unos 30 minutos)

> En los ejemplos, `<usuario>` es tu usuario de GitHub, `<repo>` el nombre del repositorio (ej. `intercambio-regalos`) y `<ref>` el identificador de tu proyecto de Supabase.

### 1. Supabase
1. Crea una cuenta en <https://supabase.com> y un **proyecto nuevo** (plan Free).
2. Ve a **SQL Editor** y ejecuta, **en orden**, cada archivo de [`supabase/migrations/`](supabase/migrations/) (`0001_init.sql`, `0002_list_participants.sql`, …): pega el contenido y presiona **Run**.
3. Copia `supabase/setup.example.sql` a `supabase/setup.sql` (este archivo no se sube a git). Llena tu correo de admin, el remitente y la API key de Brevo (paso 3), y ejecútalo también en el SQL Editor.
4. En **Project Settings → API**, copia la **Project URL** y la **anon / publishable key**. Las usarás en los pasos 4 y 5.

### 2. Login con Google
1. En <https://console.cloud.google.com>, crea un proyecto y entra a **Google Auth Platform**:
   - **Branding:** nombre de la app y tu correo de soporte.
   - **Branding → App domain:** página principal `https://<usuario>.github.io/<repo>/`, privacidad `…/privacidad.html`, condiciones `…/terminos.html`. En *Authorized domains* agrega `<usuario>.github.io` y `<ref>.supabase.co`. Estas páginas deben estar ya publicadas (paso 4).
   - **Audience:** tipo *External*. Presiona **Publish app** para pasarla a *In production*. Como solo usa `email` y `profile`, no requiere verificación de Google. Si la dejas en *Testing*, solo podrán entrar los correos que agregues como usuarios de prueba.
   - **Clients → Create client → Web application:**
     - *Authorized JavaScript origins:* `https://<usuario>.github.io` y `http://localhost:5173`
     - *Authorized redirect URIs:* `https://<ref>.supabase.co/auth/v1/callback`
2. Copia el **Client ID** y el **Client secret**.
3. En Supabase ve a **Authentication → Sign In / Providers → Google**, actívalo y pega los dos valores.
4. En Supabase ve a **Authentication → URL Configuration**:
   - *Site URL:* `https://<usuario>.github.io/<repo>/`
   - *Redirect URLs:* agrega `https://<usuario>.github.io/<repo>/**` y `http://localhost:5173/**`

### 3. Correos con Brevo
1. Crea una cuenta gratis en <https://www.brevo.com> (300 correos al día).
2. Ve a **Senders, domains & dedicated IPs → Senders**, agrega tu Gmail como remitente y verifícalo con el código que te llega.
3. Ve a **SMTP & API → API Keys** y crea una key (`xkeysib-…`). Ponla en `setup.sql` (paso 1.3).
4. Si al sortear el panel muestra `✉ error 401`, ve a **Security → Authorised IPs** en Brevo y desactiva el bloqueo de IPs desconocidas (Supabase no tiene una IP fija).

> Si no configuras el correo, el sorteo funciona igual: cada quien ve a su pareja en la app.

### 4. GitHub Pages
1. Crea el repositorio en GitHub y sube el código a la rama `main`.
2. En **Settings → Pages → Build and deployment**, elige *Source: GitHub Actions*.
3. En **Settings → Secrets and variables → Actions → Variables**, crea:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon / publishable key
4. Cada push a `main` corre las pruebas, compila y publica en `https://<usuario>.github.io/<repo>/`.

### 5. Desarrollo local (opcional)
```bash
cp .env.example .env.local   # pon la URL y la key de Supabase
npm install
npm run dev                  # http://localhost:5173
npm run test:sql             # pruebas de la BD con PGlite (no necesita Supabase)
```

---

## Cómo se usa

**Organizador (admin)**
1. Entra a la app con el correo que pusiste en `admins`. Verás el **Panel del organizador**.
2. Copia el **link de la app** y compártelo con el grupo. Cualquiera con cuenta de Google puede registrarse.
3. Revisa la lista de registrados. Si se coló alguien que no es del grupo, presiona **Quitar**: se borran sus regalos y ya no puede volver a registrarse.
4. Cuando ya estén todos, presiona **Cerrar registro**. El panel te avisa si el número es impar.
5. Presiona **🎲 Hacer el sorteo**. Se arman las parejas y se mandan los correos.
6. Revisa el recuadro **✓ Sorteo verificado**: confirma que todos tienen exactamente una pareja, que las parejas son mutuas y que nadie se repite ni quedó fuera, sin mostrarte quién le tocó a quién. Si sale en rojo, usa **Deshacer sorteo** y vuelve a sortear.
7. Revisa en la lista que cada correo diga `✉ enviado`. Si alguno falla, usa **Reenviar correos**.

Si tú también quieres participar, regístrate como cualquier otra persona desde la misma pantalla.

**Participantes**
1. Abren el link de la app y entran con Google.
2. Escriben su nombre y 3 regalos (con un link de referencia opcional). Pueden editarlos mientras el registro esté abierto, y ven la lista de quiénes participan (solo nombres).
3. Después del sorteo reciben el correo y ven a su pareja en la app.

**Repetir para otro año:** en el panel usa **Deshacer sorteo** y luego borra a los participantes en Supabase (`delete from participants;`). También puedes crear un proyecto nuevo.

---

## Privacidad

- Ningún participante puede ver la lista de otro, salvo la de su pareja. Esto lo garantiza la base de datos (RLS), no solo la interfaz.
- El panel de admin muestra nombres y correos de los registrados, **pero no regalos ni parejas**. Desde ahí puedes quitar a alguien antes del sorteo.
- El dueño del proyecto de Supabase técnicamente puede consultar las tablas desde el dashboard. Ver [DESIGN.md §4](DESIGN.md#4-seguridad-y-privacidad).

## Documentación

- [DESIGN.md](DESIGN.md): arquitectura, modelo de datos, seguridad y diseño visual
- [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md): guía para agentes de IA
- [CHANGELOG.md](CHANGELOG.md): historial de cambios
