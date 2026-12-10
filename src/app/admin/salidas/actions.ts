"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { PostgrestError } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth";
import { parseDuplicateDates } from "@/lib/outing-dates";
import { parseOutingForm, type OutingErrors } from "@/lib/outing-form";
import { loadFareRows, type FareRow } from "./fare-rows";

export type OutingFormState = {
  errors: OutingErrors;
  error: string | null;
  saved: boolean;
  /** Tarifas recién guardadas (con sus ids), para que el formulario se ponga al día. */
  fares: FareRow[] | null;
  /** Se guardó pero no se pudieron releer las tarifas: hay que recargar antes de volver a guardar. */
  needsReload: boolean;
};

export type DeleteOutingState = { error: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID = "Pedido inválido. Recargá la página y probá de nuevo.";

/** Mensajes de las reglas de la base (raise exception sin código = P0001): se muestran tal cual. */
function dbMessage(error: PostgrestError, fallback: string) {
  return error.code === "P0001" ? error.message : fallback;
}

export async function saveOuting(
  _prev: OutingFormState,
  formData: FormData,
): Promise<OutingFormState> {
  const { supabase } = await requireAdmin();
  const fail = (error: string, errors: OutingErrors = {}): OutingFormState => ({
    errors,
    error,
    saved: false,
    fares: null,
    needsReload: false,
  });

  const rawOutingId = formData.get("outingId");
  const outingId = typeof rawOutingId === "string" && rawOutingId !== "" ? rawOutingId : null;
  const proposalId = formData.get("proposalId");
  if (
    (outingId !== null && !UUID_RE.test(outingId)) ||
    typeof proposalId !== "string" ||
    !UUID_RE.test(proposalId)
  ) {
    return fail(INVALID);
  }

  const parsed = parseOutingForm({
    date: formData.get("date"),
    time: formData.get("time"),
    capacity: formData.get("capacity"),
    fares: formData.get("fares"),
    now: Date.now(),
  });
  if (!parsed.ok) return fail("Revisá los campos marcados.", parsed.errors);

  const { data: savedId, error } = await supabase.rpc("save_outing", {
    p_outing_id: outingId,
    p_proposal_id: proposalId,
    p_starts_at: parsed.data.startsAt,
    p_capacity: parsed.data.capacity,
    p_fares: parsed.data.fares,
  });
  if (error) return fail(dbMessage(error, "No pudimos guardar la salida. Probá de nuevo."));

  if (outingId === null) redirect(`/admin/salidas/${savedId as string}`);

  refresh();
  const fares = await loadFareRows(supabase, outingId);
  if (!fares) {
    return {
      errors: {},
      error: "Se guardó, pero no pudimos volver a leer las tarifas. Recargá la página antes de seguir.",
      saved: true,
      fares: null,
      needsReload: true,
    };
  }
  return { errors: {}, error: null, saved: true, fares, needsReload: false };
}

export type DuplicateOutingState = { error: string | null };

/**
 * Copia la salida (cupo y tarifas) a una o varias fechas, todas en borrador.
 * La función de la base hace todo en una transacción: se crean todas o ninguna.
 */
export async function duplicateOuting(
  _prev: DuplicateOutingState,
  formData: FormData,
): Promise<DuplicateOutingState> {
  const { supabase } = await requireAdmin();
  const id = formData.get("outingId");
  if (typeof id !== "string" || !UUID_RE.test(id)) return { error: INVALID };

  const parsed = parseDuplicateDates({
    dates: formData.get("dates"),
    time: formData.get("time"),
    now: Date.now(),
  });
  if (!parsed.ok) return { error: parsed.error };

  const { data: outing, error: readError } = await supabase
    .from("outings")
    .select("proposal_id")
    .eq("id", id)
    .maybeSingle<{ proposal_id: string }>();
  if (readError) return { error: "No pudimos leer la salida. Probá de nuevo." };
  if (!outing) return { error: "La salida ya no existe." };

  const { error } = await supabase.rpc("duplicate_outing", {
    p_outing_id: id,
    p_starts_at: parsed.startsAt,
  });
  if (error) {
    // 22023: validación de la función (fechas); el mensaje está pensado para mostrarse.
    const shown = error.code === "22023" || error.code === "P0002";
    return { error: shown ? error.message : "No pudimos crear las salidas. Probá de nuevo." };
  }

  redirect(`/admin/propuestas/${outing.proposal_id}?copias=${parsed.startsAt.length}`);
}

/** Borra una salida solo si está en borrador y no tiene reservas (la base impide borrar con reservas). */
export async function deleteOuting(
  _prev: DeleteOutingState,
  formData: FormData,
): Promise<DeleteOutingState> {
  const { supabase } = await requireAdmin();
  const id = formData.get("outingId");
  if (typeof id !== "string" || !UUID_RE.test(id)) return { error: INVALID };

  const { data: outing, error: readError } = await supabase
    .from("outings")
    .select("status, proposal_id, bookings(count)")
    .eq("id", id)
    .maybeSingle<{ status: string; proposal_id: string; bookings: { count: number }[] }>();
  if (readError) return { error: "No pudimos leer la salida. Probá de nuevo." };
  if (!outing) return { error: "La salida ya no existe." };
  if (outing.status !== "draft") {
    return { error: "Solo se borran salidas en borrador. Esta podés cancelarla." };
  }
  if ((outing.bookings[0]?.count ?? 0) > 0) {
    return { error: "Tiene reservas: no se puede borrar. Podés cancelarla." };
  }

  const { data: deleted, error } = await supabase
    .from("outings")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) return { error: "No pudimos borrar la salida. Probá de nuevo." };
  if (!deleted?.length) {
    return { error: "La salida cambió mientras tanto y no se borró. Recargá la página y revisala." };
  }

  redirect(`/admin/propuestas/${outing.proposal_id}`);
}
