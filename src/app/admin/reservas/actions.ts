"use server";

import { refresh } from "next/cache";
import { NOTES_MAX } from "@/lib/admin-bookings";
import { requireAdmin } from "@/lib/auth";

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
  return result(error, "Reserva aprobada.");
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
