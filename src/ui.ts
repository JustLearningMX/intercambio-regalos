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

/** Aviso flotante breve. */
export function toast(message: string, kind: 'ok' | 'error' = 'ok'): void {
  const el = h('div', { class: `toast toast--${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  document.body.append(el);
  // Los errores se quedan más tiempo para que alcancen a leerse.
  const ms = kind === 'error' ? 8000 : 3500;
  setTimeout(() => el.classList.add('toast--out'), ms);
  setTimeout(() => el.remove(), ms + 500);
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
