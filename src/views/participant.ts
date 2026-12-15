import type { User } from '@supabase/supabase-js';
import {
  getMyWishlist,
  getPartner,
  leaveEvent,
  listParticipants,
  saveWishlist,
  type Status,
  type Wishlist,
} from '../api';
import { supabase, appUrl } from '../supabase';
import { confirmDialog, h, money, safeUrl, toast, withBusy } from '../ui';

export interface ParticipantCtx {
  user: User;
  status: Status;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  rerender: () => void;
}

// ---------------------------------------------------------------------------
// Sin sesión
// ---------------------------------------------------------------------------
export function loginView(): HTMLElement {
  const button = h(
    'button',
    {
      class: 'btn btn--primary btn--lg',
      type: 'button',
      onclick: () =>
        void withBusy(button, async () => {
          const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: appUrl() },
          });
          if (error) throw error;
        }),
    },
    'Entrar con Google',
  );

  return h(
    'section',
    { class: 'card hero' },
    h('div', { class: 'hero__icon', 'aria-hidden': 'true' }, '🎁'),
    h('h1', {}, 'Intercambio de regalos'),
    h('p', { class: 'lead' }, 'Registra 3 regalos que te gustaría recibir. Cuando se haga el sorteo te diremos quién es tu pareja y qué le puedes regalar.'),
    h(
      'ol',
      { class: 'steps' },
      h('li', {}, 'Entra con tu cuenta de Google.'),
      h('li', {}, 'Escribe tu nombre y 3 opciones de regalo.'),
      h('li', {}, 'Espera el sorteo: te llegará un correo con tu pareja.'),
    ),
    isEmbeddedBrowser() ? embeddedBrowserWarning() : null,
    button,
    h('p', { class: 'fine' }, 'Nadie más ve tus regalos: solo la persona que te toque.'),
  );
}

/**
 * Navegadores internos de apps (Instagram, Facebook, TikTok, WebView de Android…).
 * Google bloquea el login OAuth en ellos (error 403 disallowed_useragent).
 */
function isEmbeddedBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|LinkedInApp|; wv\)/i.test(
    navigator.userAgent,
  );
}

function embeddedBrowserWarning(): HTMLElement {
  const copy = h('button', { class: 'btn btn--ghost btn--sm', type: 'button' }, 'Copiar link');
  copy.addEventListener('click', () =>
    void withBusy(copy, async () => {
      await navigator.clipboard.writeText(appUrl());
      toast('Link copiado. Pégalo en Chrome o Safari.');
    }),
  );
  return h(
    'div',
    { class: 'alert alert--left', role: 'alert' },
    h('strong', {}, 'Abre esta página en Chrome o Safari.'),
    h(
      'p',
      {},
      'Estás en el navegador interno de otra app y Google no permite iniciar sesión aquí. Toca el menú (⋯ o ⋮) y elige "Abrir en el navegador", o copia el link.',
    ),
    copy,
  );
}

// ---------------------------------------------------------------------------
// Con sesión
// ---------------------------------------------------------------------------
export async function participantView(ctx: ParticipantCtx): Promise<HTMLElement> {
  const { status, user } = ctx;

  if (status.drawn) {
    if (!status.is_registered) {
      return notice('🎲', 'El sorteo ya se hizo', 'No te registraste a tiempo para este intercambio.');
    }
    const partner = await getPartner(user.id);
    if (!partner) {
      return notice('🤔', 'No encontramos a tu pareja', 'Avísale al organizador.');
    }
    return partnerView(partner, status);
  }

  if (status.is_removed && !status.is_registered) {
    return notice('🚫', 'No estás en este intercambio', 'El organizador te quitó de la lista. Si crees que es un error, búscalo.');
  }

  if (status.is_registered) {
    const mine = await getMyWishlist(user.id);
    if (mine && ctx.editing && status.registration_open) return formView(ctx, mine);
    if (mine) return summaryView(ctx, mine);
  }

  if (status.registration_open) return formView(ctx, null);
  return notice('🔒', 'El registro está cerrado', 'Ya no se aceptan participantes en este intercambio.');
}

function notice(icon: string, title: string, text: string): HTMLElement {
  return h(
    'section',
    { class: 'card center' },
    h('div', { class: 'hero__icon', 'aria-hidden': 'true' }, icon),
    h('h2', {}, title),
    h('p', {}, text),
  );
}

function formView(ctx: ParticipantCtx, current: Wishlist | null): HTMLElement {
  const { status, user } = ctx;
  const isNew = current === null;
  const defaultName = current?.name ?? (user.user_metadata?.full_name as string | undefined) ?? '';

  const field = (label: string, input: HTMLElement, help?: string) =>
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), input, help ? h('small', {}, help) : null);

  const giftFieldset = (n: 1 | 2 | 3) =>
    h(
      'fieldset',
      { class: 'gift' },
      h('legend', {}, `Regalo ${n}`),
      field(
        'Descripción',
        h('input', {
          name: `gift${n}`,
          required: true,
          autocapitalize: 'sentences',
          enterkeyhint: 'next',
          maxlength: 200,
          placeholder: n === 1 ? 'Ej. Taza navideña de cerámica' : '',
          value: current?.[`gift${n}`] ?? '',
        }),
      ),
      field(
        'Link de referencia (opcional)',
        h('input', {
          name: `link${n}`,
          type: 'url',
          inputmode: 'url',
          autocapitalize: 'off',
          autocorrect: 'off',
          spellcheck: 'false',
          enterkeyhint: n === 3 ? 'done' : 'next',
          maxlength: 500,
          placeholder: 'https://…',
          value: current?.[`link${n}`] ?? '',
        }),
      ),
    );

  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, isNew ? 'Registrarme' : 'Guardar cambios');

  const form = h(
    'form',
    { class: 'card form', novalidate: false },
    h('h2', {}, isNew ? 'Regístrate al intercambio' : 'Edita tus regalos'),
    h(
      'p',
      { class: 'budget' },
      '💰 Cada regalo debe costar alrededor de ',
      h('strong', {}, money(status.gift_budget)),
      '. Pon 3 opciones; tu pareja elegirá una.',
    ),
    field('Tu nombre', h('input', { name: 'name', required: true, maxlength: 60, value: defaultName, autocomplete: 'name', autocapitalize: 'words', enterkeyhint: 'next' })),
    giftFieldset(1),
    giftFieldset(2),
    giftFieldset(3),
    h(
      'div',
      { class: 'actions' },
      !isNew
        ? h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => ctx.setEditing(false) }, 'Cancelar')
        : null,
      submit,
    ),
  );

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const text = (k: string) => String(data.get(k) ?? '').trim();
    const optional = (k: string) => text(k) || null;
    const wishlist: Wishlist = {
      name: text('name'),
      gift1: text('gift1'),
      gift2: text('gift2'),
      gift3: text('gift3'),
      link1: optional('link1'),
      link2: optional('link2'),
      link3: optional('link3'),
    };
    void withBusy(submit, async () => {
      await saveWishlist(wishlist);
      toast(isNew ? '¡Listo! Ya estás en el intercambio 🎉' : 'Tus regalos se guardaron.');
      ctx.setEditing(false);
    });
  });

  return form;
}

function giftList(w: Wishlist): HTMLElement {
  const items = ([1, 2, 3] as const).map((n) => {
    const url = safeUrl(w[`link${n}`]);
    return h(
      'li',
      { class: 'gift-item' },
      h('span', { class: 'gift-item__n', 'aria-hidden': 'true' }, String(n)),
      h(
        'div',
        {},
        h('p', { class: 'gift-item__text' }, w[`gift${n}`]),
        url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Ver referencia ↗') : null,
      ),
    );
  });
  return h('ol', { class: 'gift-list' }, ...items);
}

function summaryView(ctx: ParticipantCtx, mine: Wishlist): HTMLElement {
  const { status } = ctx;
  const leave = h(
    'button',
    {
      class: 'btn btn--danger-ghost',
      type: 'button',
      onclick: async () => {
        const sure = await confirmDialog({
          tone: 'danger',
          icon: '👋',
          title: '¿Salirte del intercambio?',
          message: 'Se borrarán tus regalos. Puedes volver a registrarte mientras el registro siga abierto.',
          confirmText: 'Sí, salirme',
        });
        if (!sure) return;
        await withBusy(leave, async () => {
          await leaveEvent();
          toast('Listo, ya no estás en el intercambio.');
          ctx.rerender();
        });
      },
    },
    'Salirme',
  );

  return h(
    'section',
    { class: 'card' },
    h('p', { class: 'eyebrow' }, status.registration_open ? 'Registro abierto' : 'Registro cerrado'),
    h('h2', {}, `¡Ya estás dentro, ${mine.name}! 🎉`),
    h(
      'p',
      {},
      status.registration_open
        ? 'Esperando a que el organizador cierre el registro y haga el sorteo. Puedes editar tus regalos mientras tanto.'
        : 'El registro ya cerró. El sorteo será pronto: te llegará un correo.',
    ),
    h('h3', {}, 'Tus regalos'),
    giftList(mine),
    status.registration_open
      ? h(
          'div',
          { class: 'actions' },
          leave,
          h('button', { class: 'btn btn--primary', type: 'button', onclick: () => ctx.setEditing(true) }, 'Editar regalos'),
        )
      : null,
  );
}

function partnerView(partner: Wishlist, status: Status): HTMLElement {
  return h(
    'section',
    { class: 'card partner' },
    h('p', { class: 'eyebrow' }, 'Tu pareja es'),
    h('h2', { class: 'partner__name' }, partner.name),
    h(
      'p',
      {},
      'Elige uno de estos regalos (de alrededor de ',
      h('strong', {}, money(status.gift_budget)),
      '):',
    ),
    giftList(partner),
    h('p', { class: 'fine' }, '🤫 Shhh… no le digas que te tocó.'),
  );
}

/** Quiénes participan: solo nombres, sin regalos ni parejas. */
export async function participantsListView(status: Status): Promise<HTMLElement> {
  const people = await listParticipants();
  return h(
    'section',
    { class: 'card' },
    h('h3', { class: 'card__title' }, `Quiénes participan (${people.length})`),
    h(
      'ul',
      { class: 'chips' },
      ...people.map((p) =>
        h('li', { class: p.is_me ? 'chip chip--me' : 'chip' }, p.name, p.is_me ? h('span', { class: 'chip__tag' }, 'Tú') : null),
      ),
    ),
    h(
      'p',
      { class: 'fine' },
      status.drawn
        ? 'Solo tú sabes quién te tocó. 🤫'
        : people.length % 2 === 0
          ? 'Número par: listo para el sorteo cuando cierre el registro.'
          : 'Por ahora son impares; se necesita un número par para el sorteo.',
    ),
  );
}
