"use server";

import { refresh } from "next/cache";
import { NOTES_MAX } from "@/lib/admin-bookings";
import { requireAdmin } from "@/lib/auth";
import { sendCancellationEmail } from "@/lib/cancellation-email-server";
import { sendConfirmationEmail, type EmailOutcome } from "@/lib/confirmation-email-server";

export type BookingActionState = { error: string | null; done: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID: BookingActionState = { error: "Pedido inválido. Recargá la página y probá de nuevo.", done: null };
// Reglas de la base con mensajes para el admin: CH001 (estado), CH002 (cupo), CH003 (salida).
const ADMIN_CODES = new Set(["CH001", "CH002", "CH003"]);

type RpcError = { code?: string; message: string } | null;

function result(error: RpcError, done: string): BookingActionState {
  if (!error) {
    refresh();
    return { error: null, done };
  }
  if (error.code && ADMIN_CODES.has(error.code)) return { error: error.message, done: null };
  return { error: "No pudimos guardar el cambio. Probá de nuevo.", done: null };
}

function bookingId(formData: FormData): string | null {
  const id = formData.get("bookingId");
  return typeof id === "string" && UUID_RE.test(id) ? id.toLowerCase() : null;
}

/** Aprobar: la base controla estado y cupo con la salida bloqueada (approve_booking). */
export async function approveBooking(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const { supabase } = await requireAdmin();
  const id = bookingId(formData);
  if (!id) return INVALID;
  const { error } = await supabase.rpc("approve_booking", { p_booking_id: id });
  if (error) return result(error, "");
  const mail = await sendConfirmationEmail(id, { client: supabase });
  return result(null, `Reserva aprobada.${MAIL_NOTE[mail] ?? ""}`);
}

/** Lo que se agrega al mensaje según cómo salió el mail de confirmación. */
const MAIL_NOTE: Partial<Record<EmailOutcome, string>> = {
  sent: " Le mandamos el mail de confirmación.",
  failed: " No pudimos mandar el mail de confirmación: probá con Reenviar.",
  not_configured: " El mail de confirmación no salió: falta configurarlo (ver Ajustes).",
};

/** Manda otra vez el mail de confirmación (o por primera vez, si había fallado). */
export async function resendConfirmationEmail(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const { supabase } = await requireAdmin();
  const id = bookingId(formData);
  if (!id) return INVALID;
  const mail = await sendConfirmationEmail(id, { client: supabase, resend: true });
  switch (mail) {
    case "sent":
      refresh();
      return { error: null, done: "Mail de confirmación enviado." };
    case "no_email":
      return { error: "Esta reserva no tiene email.", done: null };
    case "not_confirmed":
      return { error: "El mail de confirmación se manda solo para reservas confirmadas.", done: null };
    case "in_progress":
      return { error: "El mail se está mandando ahora. Esperá un minuto y recargá la página.", done: null };
    case "not_configured":
      return { error: "Falta configurar el mail: mirá el aviso en Ajustes.", done: null };
    default:
      refresh();
      return { error: "No pudimos mandar el mail. Probá de nuevo en un rato.", done: null };
  }
}

/** Manda otra vez el aviso de cancelación de la salida (o por primera vez, si había fallado). */
export async function resendCancellationEmail(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const { supabase } = await requireAdmin();
  const id = bookingId(formData);
  if (!id) return INVALID;
  const mail = await sendCancellationEmail(supabase, id, { resend: true });
  switch (mail) {
    case "sent":
      refresh();
      return { error: null, done: "Aviso de la cancelación enviado." };
    case "no_email":
      return { error: "Esta reserva no tiene email.", done: null };
    case "outing_not_cancelled":
      return { error: "La salida no está cancelada.", done: null };
    case "not_active":
      return { error: "La reserva ya estaba rechazada o cancelada antes que la salida: no lleva aviso.", done: null };
    case "in_progress":
      return { error: "El aviso se está mandando ahora. Esperá un minuto y recargá la página.", done: null };
    case "not_configured":
      return { error: "Falta configurar el mail: mirá el aviso en Ajustes.", done: null };
    default:
      refresh();
      return { error: "No pudimos mandar el aviso. Probá de nuevo en un rato.", done: null };
  }
}

/** Rechazar una pendiente, con un motivo que ve quien reservó (la base lo valida). */
export async function rejectBooking(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const { supabase } = await requireAdmin();
  const id = bookingId(formData);
  const reason = formData.get("reason");
  if (!id || typeof reason !== "string") return INVALID;
  const { error } = await supabase.rpc("reject_booking", { p_booking_id: id, p_reason: reason });
  return result(error, "Reserva rechazada.");
}

/** Cancelar una pendiente o confirmada (libera el lugar). La devolución se hace en Mercado Pago. */
export async function cancelBooking(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const { supabase } = await requireAdmin();
  const id = bookingId(formData);
  if (!id) return INVALID;
  const { error } = await supabase.rpc("cancel_booking", { p_booking_id: id });
  return result(error, "Reserva cancelada.");
}

/** Notas internas: solo las ve el admin. Quedan en el registro de cambios de la reserva. */
export async function saveAdminNotes(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const { supabase } = await requireAdmin();
  const id = bookingId(formData);
  const raw = formData.get("notes");
  if (!id || typeof raw !== "string") return INVALID;
  const notes = raw.replace(/\r\n/g, "\n").trim();
  if (notes.length > NOTES_MAX) {
    return { error: `Las notas pueden tener hasta ${NOTES_MAX} caracteres.`, done: null };
  }
  const { data, error } = await supabase
    .from("bookings")
    .update({ admin_notes: notes }) // la columna es not null: vacío = ""
    .eq("id", id)
    .select("id");
  if (error) return { error: "No pudimos guardar las notas. Probá de nuevo.", done: null };
  if (!data?.length) return { error: "La reserva ya no existe.", done: null };
  refresh();
  return { error: null, done: "Notas guardadas." };
}
