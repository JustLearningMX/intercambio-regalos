import {
  adminDraw,
  adminOverview,
  adminRemoveParticipant,
  adminResendEmails,
  adminResetDraw,
  adminSetRegistration,
  type AdminOverview,
  type AdminParticipant,
} from '../api';
import { appUrl } from '../supabase';
import { h, money, toast, withBusy } from '../ui';

export async function adminView(rerender: () => void): Promise<HTMLElement> {
  const o = await adminOverview();
  return renderAdmin(o, rerender);
}

function renderAdmin(o: AdminOverview, rerender: () => void): HTMLElement {
  const count = o.participants.length;
  const isEven = count >= 2 && count % 2 === 0;
  const drawn = o.drawn_at !== null;
  const link = appUrl();

  const button = (label: string, cls: string, action: () => Promise<void>, disabled = false) => {
    const b: HTMLButtonElement = h('button', { class: `btn ${cls}`, type: 'button', disabled }, label);
    b.addEventListener('click', () => void withBusy(b, action));
    return b;
  };

  const copyBtn = button('Copiar link', 'btn--ghost btn--sm', async () => {
    await navigator.clipboard.writeText(link);
    toast('Link copiado.');
  });

  const removeBtn = (p: AdminParticipant) =>
    button('Quitar', 'btn--danger-ghost btn--sm', async () => {
      if (!window.confirm(`¿Quitar a ${p.name} (${p.email}) del intercambio? Se borrarán sus regalos y no podrá volver a registrarse.`)) return;
      await adminRemoveParticipant(p.user_id);
      toast(`${p.name} fue quitado de la lista.`);
      rerender();
    }, drawn);

  const toggleBtn = button(
    o.registration_open ? 'Cerrar registro' : 'Reabrir registro',
    o.registration_open ? 'btn--secondary' : 'btn--ghost',
    async () => {
      await adminSetRegistration(!o.registration_open);
      rerender();
    },
    drawn,
  );

  const canDraw = !drawn && !o.registration_open && isEven;
  const drawBtn = button('🎲 Hacer el sorteo', 'btn--primary', async () => {
    if (!window.confirm(`Se harán ${count / 2} parejas al azar y se enviarán los correos. ¿Continuar?`)) return;
    const r = await adminDraw(appUrl());
    toast(`Sorteo listo: ${r.participants / 2} parejas, ${r.emails_queued} correos en cola.`);
    rerender();
  }, !canDraw);

  const resendBtn = button('Reenviar correos', 'btn--ghost', async () => {
    const n = await adminResendEmails(appUrl());
    toast(`${n} correos en cola.`);
    rerender();
  });

  const resetBtn = button('Deshacer sorteo', 'btn--danger-ghost', async () => {
    if (!window.confirm('Se borrarán las parejas. Si ya se enviaron correos, la gente recibirá otra pareja al volver a sortear. ¿Continuar?')) return;
    await adminResetDraw();
    rerender();
  });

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

function stat(value: string, label: string, tone?: 'ok' | 'warn'): HTMLElement {
  return h('div', { class: `stat ${tone ? `stat--${tone}` : ''}` }, h('strong', {}, value), h('span', {}, label));
}
