import {
  adminDraw,
  adminOverview,
  adminRemoveParticipant,
  adminResendEmails,
  adminResetDraw,
  adminSetRegistration,
  adminVerifyDraw,
  type AdminOverview,
  type AdminParticipant,
  type DrawCheck,
} from '../api';
import { appUrl } from '../supabase';
import { confirmDialog, h, money, toast, withBusy, type ConfirmOptions } from '../ui';

export async function adminView(rerender: () => void): Promise<HTMLElement> {
  const o = await adminOverview();
  // La verificación es informativa: si falla (p. ej., falta la migración 0004), el panel se muestra igual.
  const check = o.drawn_at ? await adminVerifyDraw().catch(() => null) : undefined;
  return renderAdmin(o, check, rerender);
}

function renderAdmin(o: AdminOverview, check: DrawCheck | null | undefined, rerender: () => void): HTMLElement {
  const count = o.participants.length;
  const isEven = count >= 2 && count % 2 === 0;
  const drawn = o.drawn_at !== null;
  const link = appUrl();

  /** Botón que (opcionalmente) pide confirmación con el diálogo propio y luego ejecuta la acción. */
  const button = (
    label: string,
    cls: string,
    action: () => Promise<void>,
    opts: { disabled?: boolean; confirm?: () => ConfirmOptions } = {},
  ) => {
    const b: HTMLButtonElement = h('button', { class: `btn ${cls}`, type: 'button', disabled: opts.disabled }, label);
    b.addEventListener('click', async () => {
      if (opts.confirm && !(await confirmDialog(opts.confirm()))) return;
      await withBusy(b, action);
    });
    return b;
  };

  const copyBtn = button('Copiar link', 'btn--ghost btn--sm', async () => {
    await navigator.clipboard.writeText(link);
    toast('Link copiado. ¡Compártelo con el grupo!');
  });

  const removeBtn = (p: AdminParticipant) =>
    button(
      'Quitar',
      'btn--danger-ghost btn--sm',
      async () => {
        await adminRemoveParticipant(p.user_id);
        toast(`${p.name} ya no está en la lista.`);
        rerender();
      },
      {
        disabled: drawn,
        confirm: () => ({
          tone: 'danger',
          icon: '🙅',
          title: `¿Quitar a ${p.name}?`,
          message: `Se borrarán sus regalos y ${p.email} ya no podrá volver a registrarse.`,
          confirmText: 'Sí, quitar',
        }),
      },
    );

  const toggleBtn = button(
    o.registration_open ? 'Cerrar registro' : 'Reabrir registro',
    o.registration_open ? 'btn--secondary' : 'btn--ghost',
    async () => {
      await adminSetRegistration(!o.registration_open);
      toast(o.registration_open ? 'Registro cerrado.' : 'Registro abierto de nuevo.');
      rerender();
    },
    { disabled: drawn },
  );

  const canDraw = !drawn && !o.registration_open && isEven;
  const drawBtn = button(
    '🎲 Hacer el sorteo',
    'btn--primary',
    async () => {
      const r = await adminDraw(appUrl());
      toast(`¡Sorteo listo! ${r.participants / 2} parejas y ${r.emails_queued} correos en camino.`);
      rerender();
    },
    {
      disabled: !canDraw,
      confirm: () => ({
        icon: '🎲',
        title: '¿Hacemos el sorteo?',
        message: `Se formarán ${count / 2} parejas al azar y a cada participante le llegará un correo con su pareja.`,
        confirmText: 'Sortear',
      }),
    },
  );

  const resendBtn = button(
    'Reenviar correos',
    'btn--ghost',
    async () => {
      const n = await adminResendEmails(appUrl());
      toast(`${n} correos en camino.`);
      rerender();
    },
    {
      confirm: () => ({
        icon: '✉️',
        title: '¿Reenviar los correos?',
        message: 'Cada participante recibirá otra vez el correo con su pareja y sus regalos.',
        confirmText: 'Reenviar',
      }),
    },
  );

  const resetBtn = button(
    'Deshacer sorteo',
    'btn--danger-ghost',
    async () => {
      await adminResetDraw();
      toast('Sorteo deshecho. Las parejas se borraron.');
      rerender();
    },
    {
      confirm: () => ({
        tone: 'danger',
        title: '¿Deshacer el sorteo?',
        message: 'Se borrarán las parejas. Si ya se enviaron correos y vuelves a sortear, a cada quien le llegará una pareja distinta.',
        confirmText: 'Sí, deshacer',
      }),
    },
  );

  const drawHint = drawn
    ? `Sorteo realizado: ${new Date(o.drawn_at!).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}`
    : o.registration_open
      ? 'Cierra el registro para poder sortear.'
      : !isEven
        ? `Necesitas un número par de participantes (hay ${count}). Reabre el registro o quita a alguien de la lista.`
        : 'Todo listo para sortear.';

  return h(
    'section',
    { class: 'card admin' },
    h('p', { class: 'eyebrow' }, 'Panel del organizador'),
    h('h2', {}, o.event_name),
    h(
      'div',
      { class: 'stats' },
      stat(String(count), 'participantes'),
      stat(isEven ? 'Par ✔' : 'Impar ✖', 'para emparejar', isEven ? 'ok' : 'warn'),
      stat(o.registration_open ? 'Abierto' : 'Cerrado', 'registro'),
      stat(money(o.gift_budget), 'por regalo'),
    ),
    !o.mail_configured
      ? h('p', { class: 'alert' }, '⚠ El correo no está configurado: el sorteo funcionará, pero solo se verá en la app. Revisa el README (paso Brevo).')
      : null,

    h('h3', {}, 'Link para compartir'),
    h('div', { class: 'invite' }, h('code', {}, link), copyBtn),

    h('h3', {}, 'Sorteo'),
    h('p', { class: 'muted' }, drawHint),
    drawn ? drawCheckView(check) : null,
    h('div', { class: 'actions actions--start' }, drawn ? null : toggleBtn, drawn ? resendBtn : drawBtn, drawn ? resetBtn : null),

    h('h3', {}, `Registrados (${count})`),
    count === 0
      ? h('p', { class: 'muted' }, 'Aún no hay nadie. Comparte el link de la app.')
      : h(
          'ul',
          { class: 'people' },
          ...o.participants.map((p) =>
            h(
              'li',
              {},
              h('span', {}, h('strong', {}, p.name), ' ', h('span', { class: 'muted' }, p.email)),
              p.email_status
                ? h('span', { class: `badge badge--${p.email_status === 'enviado' ? 'ok' : 'warn'}` }, `✉ ${p.email_status}`)
                : removeBtn(p),
            ),
          ),
        ),
    h('p', { class: 'fine' }, 'Por diseño, aquí no se muestran los regalos ni las parejas. Solo puedes quitar personas antes del sorteo.'),
  );
}

/** Resultado de admin_verify_draw: solo conteos, nunca nombres ni parejas. */
function drawCheckView(c: DrawCheck | null | undefined): HTMLElement {
  if (!c) {
    return h('p', { class: 'verify verify--unknown' }, 'No se pudo verificar el sorteo. Recarga la página; si sigue, revisa que la migración 0004 esté aplicada.');
  }
  if (c.ok) {
    return h(
      'div',
      { class: 'verify verify--ok' },
      h('strong', {}, '✓ Sorteo verificado'),
      h(
        'ul',
        {},
        h('li', {}, `${c.participants} de ${c.participants} participantes con pareja (${c.participants / 2} parejas)`),
        h('li', {}, 'Todas las parejas son mutuas y nadie se repite'),
        h('li', {}, 'Nadie quedó fuera ni consigo mismo'),
      ),
    );
  }
  const problems = [
    c.assigned !== c.participants ? `${c.assigned} asignaciones para ${c.participants} participantes` : null,
    c.without_partner ? `Sin pareja: ${c.without_partner}` : null,
    c.duplicated ? `Repetidos: ${c.duplicated}` : null,
    c.not_mutual ? `Asignaciones no mutuas: ${c.not_mutual}` : null,
    c.self_paired ? `Consigo mismo: ${c.self_paired}` : null,
  ].filter((p): p is string => p !== null);
  return h(
    'div',
    { class: 'verify verify--bad', role: 'alert' },
    h('strong', {}, '✖ El sorteo no pasó la verificación'),
    h('ul', {}, ...problems.map((p) => h('li', {}, p))),
    h('p', {}, 'Deshaz el sorteo y vuelve a sortear antes de avisar al grupo.'),
  );
}

function stat(value: string, label: string, tone?: 'ok' | 'warn'): HTMLElement {
  return h('div', { class: `stat ${tone ? `stat--${tone}` : ''}` }, h('strong', {}, value), h('span', {}, label));
}
