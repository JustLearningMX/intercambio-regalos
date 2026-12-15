import './styles.css';
import type { Session } from '@supabase/supabase-js';
import { getStatus } from './api';
import { isConfigured, supabase } from './supabase';
import { errorMessage, h, toast } from './ui';
import { adminView } from './views/admin';
import { loginView, participantsListView, participantView } from './views/participant';

const root = document.getElementById('app')!;
let editing = false;
let renderSeq = 0;

function mount(...nodes: Node[]): void {
  root.replaceChildren(...nodes);
}

function header(session: Session): HTMLElement {
  const signOut = h(
    'button',
    {
      class: 'btn btn--ghost btn--sm',
      type: 'button',
      onclick: async () => {
        await supabase.auth.signOut();
      },
    },
    'Salir',
  );
  return h(
    'header',
    { class: 'topbar' },
    h('span', { class: 'topbar__brand' }, '🎁 Intercambio'),
    h('span', { class: 'topbar__user' }, session.user.email ?? ''),
    signOut,
  );
}

function loading(): HTMLElement {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Cargando…');
}

async function render(): Promise<void> {
  const seq = ++renderSeq;
  const stale = () => seq !== renderSeq;

  if (!isConfigured) {
    mount(
      h(
        'main',
        { class: 'container' },
        h('section', { class: 'card' }, h('h2', {}, 'Falta configuración'), h('p', {}, 'Define VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver README).')),
      ),
    );
    return;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (stale()) return;

  if (!session) {
    mount(h('main', { class: 'container' }, loginView()));
    return;
  }

  mount(header(session), h('main', { class: 'container' }, loading()));

  try {
    const status = await getStatus();
    const sections: HTMLElement[] = [
      await participantView({
        user: session.user,
        status,
        editing,
        setEditing: (value) => {
          editing = value;
          void render();
        },
        rerender: () => void render(),
      }),
    ];
    // El admin ya ve la lista (con correos) en su panel; a los demás registrados se les muestra solo con nombres.
    if (status.is_admin) sections.push(await adminView(() => void render()));
    else if (status.is_registered) {
      // La lista es un extra: si falla, se muestra el resto de la app igual.
      const list = await participantsListView(status).catch((e: unknown) => {
        console.warn('No se pudo cargar la lista de participantes', e);
        return null;
      });
      if (list) sections.push(list);
    }
    if (stale()) return;
    mount(header(session), h('main', { class: 'container' }, ...sections));
  } catch (e) {
    if (stale()) return;
    mount(
      header(session),
      h(
        'main',
        { class: 'container' },
        h(
          'section',
          { class: 'card' },
          h('h2', {}, 'Algo salió mal'),
          h('p', {}, errorMessage(e)),
          h('button', { class: 'btn btn--primary', type: 'button', onclick: () => void render() }, 'Reintentar'),
        ),
      ),
    );
  }
}

// Limpia ?code= del callback de Google una vez que Supabase lo canjeó por una sesión.
function cleanAuthParams(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code') && !url.searchParams.has('error')) return;
  const oauthError = url.searchParams.get('error_description');
  if (oauthError) toast(`No se pudo iniciar sesión: ${oauthError}`, 'error');
  ['code', 'error', 'error_code', 'error_description'].forEach((p) => url.searchParams.delete(p));
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

if (!isConfigured) {
  void render();
} else {
  // undefined = aún no sabemos; null = sin sesión.
  let currentUserId: string | null | undefined;
  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null;
    // SIGNED_IN se re-emite al volver a la pestaña; solo repintamos si cambió el usuario
    // (así no se pierde un formulario a medio llenar). TOKEN_REFRESHED tampoco repinta.
    if (userId === currentUserId) return;
    currentUserId = userId;
    editing = false;
    cleanAuthParams();
    // Fuera del callback: llamar a Supabase dentro de onAuthStateChange puede bloquearse.
    setTimeout(() => void render(), 0);
  });
}
