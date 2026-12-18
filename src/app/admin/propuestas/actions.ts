"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import {
  parseProposal,
  PROPOSAL_FIELDS,
  type ProposalErrors,
  type ProposalInput,
} from "@/lib/proposals";
import { removePhotoFiles } from "./photo-storage";

export type ProposalFormState = {
  values: ProposalInput;
  /** Las reservas sin cargo esperan la aprobación del admin (si no, se confirman solas). */
  manualFreeApproval: boolean;
  errors: ProposalErrors;
  error: string | null;
  saved: boolean;
};

export type DeleteState = { error: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Crea o actualiza una propuesta (solo textos; las fotos van aparte). */
export async function saveProposal(
  _prev: ProposalFormState,
  formData: FormData,
): Promise<ProposalFormState> {
  const { supabase } = await requireAdmin();

  const rawId = formData.get("id");
  const id = typeof rawId === "string" && rawId !== "" ? rawId : null;
  if (id !== null && !UUID_RE.test(id)) {
    return { ...emptyState(), error: "Pedido inválido. Recargá la página y probá de nuevo." };
  }

  const parsed = parseProposal((f) => formData.get(f));
  // Casilla: viene "on" solo si está marcada.
  const manualFreeApproval = formData.get("manual_free_approval") === "on";
  if (!parsed.ok) {
    return {
      values: parsed.values,
      manualFreeApproval,
      errors: parsed.errors,
      error: "Revisá los campos marcados.",
      saved: false,
    };
  }

  if (id === null) {
    const { data, error } = await supabase
      .from("proposals")
      .insert({ ...parsed.data, manual_free_approval: manualFreeApproval })
      .select("id")
      .single<{ id: string }>();
    if (error) return { values: parsed.data, manualFreeApproval, errors: {}, error: SAVE_ERROR, saved: false };
    redirect(`/admin/propuestas/${data.id}`);
  }

  const { data, error } = await supabase
    .from("proposals")
    .update({ ...parsed.data, manual_free_approval: manualFreeApproval })
    .eq("id", id)
    .select("id");
  if (error) return { values: parsed.data, manualFreeApproval, errors: {}, error: SAVE_ERROR, saved: false };
  if (!data?.length) {
    return { values: parsed.data, manualFreeApproval, errors: {}, error: "La propuesta ya no existe.", saved: false };
  }

  refresh();
  return { values: parsed.data, manualFreeApproval, errors: {}, error: null, saved: true };
}

/** Borra una propuesta solo si no tiene salidas (la base también lo impide). */
export async function deleteProposal(_prev: DeleteState, formData: FormData): Promise<DeleteState> {
  const { supabase } = await requireAdmin();

  const id = formData.get("id");
  if (typeof id !== "string" || !UUID_RE.test(id)) {
    return { error: "Pedido inválido. Recargá la página y probá de nuevo." };
  }

  const { count, error: countError } = await supabase
    .from("outings")
    .select("id", { count: "exact", head: true })
    .eq("proposal_id", id);
  if (countError) return { error: "No pudimos revisar la propuesta. Probá de nuevo." };
  if ((count ?? 0) > 0) {
    return { error: "Esta propuesta tiene salidas: no se puede borrar. Podés cancelar sus salidas." };
  }

  // Sin la lista de fotos no se borra: los archivos quedarían huérfanos en el bucket público.
  const { data: photos, error: photosError } = await supabase
    .from("proposal_photos")
    .select("path")
    .eq("proposal_id", id);
  if (photosError || !photos) return { error: "No pudimos revisar las fotos. Probá de nuevo." };

  const { data: deleted, error } = await supabase.from("proposals").delete().eq("id", id).select("id");
  if (error) return { error: "No pudimos borrar la propuesta. Probá de nuevo." };
  if (!deleted?.length) return { error: "La propuesta ya no existe." };

  // Las filas de fotos se borran en cascada; los archivos hay que sacarlos del bucket.
  await removePhotoFiles(
    supabase,
    photos.map((p) => p.path as string),
  );

  redirect("/admin/propuestas");
}

const SAVE_ERROR = "No pudimos guardar la propuesta. Probá de nuevo.";

function emptyState(): ProposalFormState {
  const values = Object.fromEntries(PROPOSAL_FIELDS.map((f) => [f, ""])) as ProposalInput;
  return { values, manualFreeApproval: false, errors: {}, error: null, saved: false };
}
