import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** false si faltan las variables VITE_SUPABASE_*; la app muestra un aviso en vez de romperse. */
export const isConfigured = Boolean(url && key);

export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: {
    // PKCE: el callback de Google regresa con ?code=..., que main.ts limpia de la URL.
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/** URL pública de la app (sin query ni hash). Se usa para el redirect de OAuth y los links del correo. */
export function appUrl(): string {
  return window.location.origin + window.location.pathname;
}
