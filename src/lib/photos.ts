// Reglas de las fotos de propuestas. Lógica pura: la usa la Server Action y se testea aparte.

/** Tamaño máximo que acepta el servidor (la foto llega ya achicada desde el navegador). */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/** Fotos por propuesta (portada incluida). */
export const MAX_PHOTOS_PER_PROPOSAL = 12;

export type PhotoType = "image/webp" | "image/jpeg" | "image/png";

export const PHOTO_EXTENSION: Record<PhotoType, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * Tipo real de la imagen según sus primeros bytes (no según el nombre ni lo que diga el navegador).
 * Devuelve null si no es WebP, JPEG ni PNG.
 */
export function detectImageType(bytes: Uint8Array): PhotoType | null {
  const at = (i: number) => bytes[i];
  const ascii = (from: number, text: string) =>
    [...text].every((ch, i) => at(from + i) === ch.charCodeAt(0));

  if (bytes.length >= 12 && ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => at(i) === b)
  ) {
    return "image/png";
  }
  return null;
}

/**
 * Nueva posición tras mover una foto un lugar antes o después.
 * Devuelve el orden de ids resultante, o null si no se puede mover.
 */
export function movePhotoOrder(
  ids: string[],
  photoId: string,
  direction: "before" | "after",
): string[] | null {
  const i = ids.indexOf(photoId);
  const j = direction === "before" ? i - 1 : i + 1;
  if (i === -1 || j < 0 || j >= ids.length) return null;
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
