"use server";

import { refresh } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth";
import {
  detectImageType,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROPOSAL,
  movePhotoOrder,
  PHOTO_EXTENSION,
} from "@/lib/photos";
import { removePhotoFiles } from "./photo-storage";

export type PhotoResult = { error: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = "photos";
const INVALID = { error: "Pedido inválido. Recargá la página y probá de nuevo." };

/** Sube una foto a la galería de la propuesta. Si no tenía portada, pasa a ser la portada. */
export async function uploadProposalPhoto(formData: FormData): Promise<PhotoResult> {
  const { supabase } = await requireAdmin();

  const proposalId = formData.get("proposalId");
  const file = formData.get("photo");  // Blob (no solo File): según cómo se decodifique el pedido, el archivo puede llegar como Blob.
  // El tipo real se valida igual por sus primeros bytes.
  if (typeof proposalId !== "string" || !UUID_RE.test(proposalId) || !(file instanceof Blob)) {
    return INVALID;
  }
  if (file.size === 0) return { error: "El archivo está vacío." };
  if (file.size > MAX_PHOTO_BYTES) return { error: "La foto pesa demasiado (máximo 3 MB)." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectImageType(bytes);
  if (!type) return { error: "Formato no admitido. Usá una foto JPG, PNG o WebP." };

  // Chequeo previo para no subir el archivo en vano. El límite real lo hace cumplir la base.
  const { data: proposal, error: readError } = await supabase
    .from("proposals")
    .select("id, proposal_photos(count)")
    .eq("id", proposalId)
    .maybeSingle<{ id: string; proposal_photos: { count: number }[] }>();
  if (readError) return { error: "No pudimos leer la propuesta. Probá de nuevo." };
  if (!proposal) return { error: "La propuesta ya no existe." };
  if ((proposal.proposal_photos[0]?.count ?? 0) >= MAX_PHOTOS_PER_PROPOSAL) {
    return { error: `Ya tiene ${MAX_PHOTOS_PER_PROPOSAL} fotos, que es el máximo. Borrá alguna.` };
  }

  // El nombre lo pone el servidor: nunca se usa el nombre del archivo que manda el navegador.
  const path = `proposals/${proposalId}/${crypto.randomUUID()}.${PHOTO_EXTENSION[type]}`;
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: type, upsert: false, cacheControl: "31536000" });
  if (uploadError) return { error: "No pudimos subir la foto. Probá de nuevo." };

  // Fila, posición y portada (si no tenía) en una sola transacción, con la propuesta bloqueada.
  const { error: insertError } = await supabase.rpc("add_proposal_photo", {
    p_proposal_id: proposalId,
    p_path: path,
  });
  if (insertError) {
    await removePhotoFiles(supabase, [path]);
    return {
      error:
        insertError.code === "P0001" ? insertError.message : "No pudimos guardar la foto. Probá de nuevo.",
    };
  }

  refresh();
  return { error: null };
}

/** Marca una foto de la galería como portada. */
export async function setCoverPhoto(photoId: string): Promise<PhotoResult> {
  const { supabase } = await requireAdmin();
  const photo = await readPhoto(supabase, photoId);
  if ("error" in photo) return photo;

  const { error } = await supabase
    .from("proposals")
    .update({ cover_photo_path: photo.path })
    .eq("id", photo.proposal_id);
  if (error) return { error: "No pudimos cambiar la portada. Probá de nuevo." };

  refresh();
  return { error: null };
}

/** Mueve una foto un lugar antes o después en la galería. */
export async function moveProposalPhoto(
  photoId: string,
  direction: "before" | "after",
): Promise<PhotoResult> {
  const { supabase } = await requireAdmin();
  if (direction !== "before" && direction !== "after") return INVALID;
  const photo = await readPhoto(supabase, photoId);
  if ("error" in photo) return photo;

  const { data: photos, error } = await supabase
    .from("proposal_photos")
    .select("id")
    .eq("proposal_id", photo.proposal_id)
    .order("position")
    .order("created_at");
  if (error || !photos) return { error: "No pudimos leer las fotos. Probá de nuevo." };

  const order = movePhotoOrder(
    photos.map((p) => p.id as string),
    photoId,
    direction,
  );
  if (!order) return { error: null }; // ya está en el extremo: no hay nada que mover

  // Renumera 0..n-1 en una sola transacción (todo o nada).
  const { error: reorderError } = await supabase.rpc("reorder_proposal_photos", {
    p_proposal_id: photo.proposal_id,
    p_ids: order,
  });
  if (reorderError) {
    return {
      error:
        reorderError.code === "P0001"
          ? reorderError.message
          : "No pudimos reordenar las fotos. Probá de nuevo.",
    };
  }

  refresh();
  return { error: null };
}

/** Borra una foto. Si era la portada, la portada pasa a la primera foto que quede (o a ninguna). */
export async function deleteProposalPhoto(photoId: string): Promise<PhotoResult> {
  const { supabase } = await requireAdmin();
  if (typeof photoId !== "string" || !UUID_RE.test(photoId)) return INVALID;

  // Borra la fila y reasigna la portada en una transacción; devuelve la ruta del archivo.
  const { data: path, error } = await supabase.rpc("delete_proposal_photo", { p_photo_id: photoId });
  if (error) {
    return { error: error.code === "P0001" ? error.message : "No pudimos borrar la foto. Probá de nuevo." };
  }
  await removePhotoFiles(supabase, [path as string]);

  refresh();
  return { error: null };
}

async function readPhoto(
  supabase: SupabaseClient,
  photoId: unknown,
): Promise<{ path: string; proposal_id: string } | PhotoResult> {
  if (typeof photoId !== "string" || !UUID_RE.test(photoId)) return INVALID;
  const { data, error } = await supabase
    .from("proposal_photos")
    .select("path, proposal_id")
    .eq("id", photoId)
    .maybeSingle<{ path: string; proposal_id: string }>();
  if (error) return { error: "No pudimos leer la foto. Probá de nuevo." };
  if (!data) return { error: "La foto ya no existe." };
  return data;
}
