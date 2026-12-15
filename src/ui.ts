// Mini helper para construir DOM sin innerHTML: todo texto del usuario entra como nodo de texto (sin XSS).

type AttrValue = string | number | boolean | null | undefined | EventListener;
type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class') {
      el.className = String(value);
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

/** Devuelve la URL solo si es http(s); evita javascript: y similares. */
export function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function money(amount: number): string {
  return `$${amount.toLocaleString('es-MX')}`;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function toastHost(): HTMLElement {
  let host = document.querySelector<HTMLElement>('.toasts');
  if (!host) {
    host = h('div', { class: 'toasts' });
    document.body.append(host);
  }
  return host;
}

/** Aviso flotante (se apilan abajo; se pueden cerrar). */
export function toast(message: string, kind: 'ok' | 'error' = 'ok'): void {
  const close = h('button', { class: 'toast__close', type: 'button', 'aria-label': 'Cerrar aviso' }, '×');
  const el = h(
    'div',
    { class: `toast toast--${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    h('span', { class: 'toast__icon', 'aria-hidden': 'true' }, kind === 'error' ? '!' : '✓'),
    h('p', { class: 'toast__msg' }, message),
    close,
  );
  const dismiss = () => {
    if (el.classList.contains('toast--out')) return;
    el.classList.add('toast--out');
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 400); // por si no hay animación
  };
  close.addEventListener('click', dismiss);
  toastHost().append(el);
  // Los errores se quedan más tiempo para que alcancen a leerse.
  setTimeout(dismiss, kind === 'error' ? 8000 : 3500);
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** danger: acción destructiva (botón rojo oscuro; el foco inicial queda en Cancelar). */
  tone?: 'primary' | 'danger';
  icon?: string;
}

/** Diálogo de confirmación propio (reemplaza window.confirm). Resuelve true si se confirma. */
export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  const tone = o.tone ?? 'primary';
  return new Promise((resolve) => {
    const cancel = h('button', { class: 'btn btn--ghost', type: 'button', autofocus: tone === 'danger' }, o.cancelText ?? 'Cancelar');
    const ok = h(
      'button',
      { class: `btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`, type: 'button', autofocus: tone !== 'danger' },
      o.confirmText ?? 'Continuar',
    );
    const dialog = h(
      'dialog',
      { class: `dialog dialog--${tone}`, 'aria-labelledby': 'dialog-title', 'aria-describedby': 'dialog-msg' },
      h(
        'div',
        { class: 'dialog__panel' },
        h('div', { class: 'dialog__icon', 'aria-hidden': 'true' }, o.icon ?? (tone === 'danger' ? '⚠️' : '🎁')),
        h('h2', { class: 'dialog__title', id: 'dialog-title' }, o.title),
        h('p', { class: 'dialog__msg', id: 'dialog-msg' }, o.message),
        h('div', { class: 'dialog__actions' }, cancel, ok),
      ),
    );

    let result = false;
    let closing = false;
    const finish = (value: boolean) => {
      if (closing) return;
      closing = true;
      result = value;
      dialog.classList.add('dialog--closing');
      setTimeout(() => dialog.close(), 150);
    };

    ok.addEventListener('click', () => finish(true));
    cancel.addEventListener('click', () => finish(false));
    // Clic en el fondo (fuera del panel) = cancelar.
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) finish(false);
    });
    // Esc = cancelar, con la misma animación de salida.
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });

    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Deshabilita un botón mientras corre la acción y muestra el error si falla. */
export async function withBusy(button: HTMLButtonElement, action: () => Promise<void>): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Un momento…';
  try {
    await action();
  } catch (e) {
    toast(errorMessage(e), 'error');
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}
