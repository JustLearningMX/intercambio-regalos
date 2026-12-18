import { supabase } from './supabase';

export interface Status {
  event_name: string;
  gift_budget: number;
  registration_open: boolean;
  drawn: boolean;
  drawn_at: string | null;
  participant_count: number;
  is_registered: boolean;
  is_removed: boolean;
  is_admin: boolean;
}

export interface Wishlist {
  name: string;
  gift1: string;
  gift2: string;
  gift3: string;
  link1: string | null;
  link2: string | null;
  link3: string | null;
}

export interface AdminParticipant {
  user_id: string;
  name: string;
  email: string;
  created_at: string;
  email_status: string | null;
}

export interface AdminOverview {
  event_name: string;
  gift_budget: number;
  registration_open: boolean;
  drawn_at: string | null;
  mail_configured: boolean;
  participants: AdminParticipant[];
}

const WISHLIST_COLUMNS = 'name, gift1, gift2, gift3, link1, link2, link3';

/** Convierte errores de PostgREST/Postgres en Error con el mensaje (en español) que lanza la BD. */
function fail(error: { message: string } | null): never {
  throw new Error(error?.message || 'Ocurrió un error inesperado.');
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

export const getStatus = () => rpc<Status>('get_status');

export async function getMyWishlist(userId: string): Promise<Wishlist | null> {
  const { data, error } = await supabase
    .from('participants')
    .select(WISHLIST_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) fail(error);
  return data as Wishlist | null;
}

/** Lista de regalos de la pareja asignada (RLS solo permite leer esa fila). */
export async function getPartner(userId: string): Promise<Wishlist | null> {
  const { data: pair, error } = await supabase
    .from('pairs')
    .select('partner_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) fail(error);
  if (!pair) return null;
  const { data, error: err2 } = await supabase
    .from('participants')
    .select(WISHLIST_COLUMNS)
    .eq('user_id', pair.partner_id)
    .maybeSingle();
  if (err2) fail(err2);
  return data as Wishlist | null;
}

export const saveWishlist = (w: Wishlist) =>
  rpc<void>('save_wishlist', {
    p_name: w.name,
    p_gift1: w.gift1,
    p_gift2: w.gift2,
    p_gift3: w.gift3,
    p_link1: w.link1,
    p_link2: w.link2,
    p_link3: w.link3,
  });

/** Conteos de la verificación del sorteo (sin nombres ni parejas). */
export interface DrawCheck {
  drawn: boolean;
  participants: number;
  assigned: number;
  without_partner: number;
  duplicated: number;
  not_mutual: number;
  self_paired: number;
  ok: boolean;
}

export interface ParticipantName {
  name: string;
  is_me: boolean;
}

/** Nombres de todos los registrados (sin correos ni regalos). Solo para registrados o admin. */
export const listParticipants = () => rpc<ParticipantName[]>('list_participants');

export const leaveEvent = () => rpc<void>('leave_event');

export const adminOverview = () => rpc<AdminOverview>('admin_overview');
export const adminSetRegistration = (open: boolean) => rpc<void>('admin_set_registration', { p_open: open });
export const adminRemoveParticipant = (userId: string) =>
  rpc<void>('admin_remove_participant', { p_user_id: userId });
export const adminDraw = (appUrl: string) =>
  rpc<{ participants: number; emails_queued: number }>('admin_draw', { p_app_url: appUrl });
export const adminResendEmails = (appUrl: string) => rpc<number>('admin_resend_emails', { p_app_url: appUrl });
export const adminResetDraw = () => rpc<void>('admin_reset_draw');
export const adminVerifyDraw = () => rpc<DrawCheck>('admin_verify_draw');
