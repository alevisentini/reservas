"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { cancelOutcomeMessage, parseCancellationReason } from "@/lib/cancellation-email";
import { notifyOutingCancelled } from "@/lib/cancellation-email-server";
import { canTransition, isOutingStatus, type OutingStatus } from "@/lib/outings";

export type StatusFormState = { error: string | null; done?: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cambia el estado de una salida. No confía en el estado que manda el navegador:
 * lee el actual de la base, valida la transición y actualiza solo si nadie lo cambió en el medio.
 */
export async function changeOutingStatus(
  _prev: StatusFormState,
  formData: FormData,
): Promise<StatusFormState> {
  const { supabase } = await requireAdmin();

  const outingId = formData.get("outingId");
  const to = formData.get("to");
  if (typeof outingId !== "string" || !UUID_RE.test(outingId) || !isOutingStatus(to)) {
    return { error: "Pedido inválido. Recargá la página y probá de nuevo." };
  }
  // Motivo opcional al cancelar: va en el aviso por mail y en la página de la reserva.
  const reason = parseCancellationReason(to === "cancelled" ? formData.get("reason") : null);
  if (!reason.ok) return { error: reason.error };

  const { data: outing, error: readError } = await supabase
    .from("outings")
    .select("status, starts_at, fares(count)")
    .eq("id", outingId)
    .maybeSingle<{ status: OutingStatus; starts_at: string; fares: { count: number }[] }>();
  if (readError) return { error: "No pudimos leer la salida. Probá de nuevo." };
  if (!outing) return { error: "La salida ya no existe." };

  const isPast = new Date(outing.starts_at).getTime() < Date.now();
  const hasFares = (outing.fares[0]?.count ?? 0) > 0;
  if (to === "published" && !hasFares) {
    return { error: "Cargá al menos una tarifa antes de publicar la salida." };
  }
  if (!canTransition(outing.status, to, isPast, hasFares)) {
    return { error: "Ese cambio no se puede hacer con el estado actual de la salida." };
  }

  const { data: updated, error } = await supabase
    .from("outings")
    .update(to === "cancelled" ? { status: to, cancellation_reason: reason.reason } : { status: to })
    .eq("id", outingId)
    .eq("status", outing.status)
    .select("id");
  if (error) {
    // P0001: regla de la base (publicar sin tarifas o con fecha pasada); el mensaje es para el admin.
    return { error: error.code === "P0001" ? error.message : "No pudimos guardar el cambio. Probá de nuevo." };
  }
  if (!updated?.length) {
    return { error: "La salida cambió mientras tanto. Recargá la página y revisala." };
  }

  if (to === "cancelled") {
    // Aviso por mail a las reservas activas con email (ESPECIFICACION 6 quater), si no empezó.
    const notice = isPast
      ? cancelOutcomeMessage(null, true)
      : cancelOutcomeMessage(await notifyOutingCancelled(supabase, outingId), false);
    refresh();
    return notice.ok ? { error: null, done: notice.text } : { error: notice.text, done: null };
  }

  refresh();
  return { error: null };
}
