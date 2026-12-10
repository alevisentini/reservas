// Detalle público de una propuesta: sus próximas fechas con tarifas y la galería.
// Lógica pura, testeada aparte.
import type { ListingState, UpcomingOuting } from "./listings";

export type DetailFare = { id: string; outing_id: string; name: string; price: number; position: number };

export type OutingDate = {
  outingId: string;
  startsAt: string;
  available: number;
  state: ListingState;
  fares: { id: string; name: string; price: number }[];
};

/** Fechas próximas en orden, cada una con sus tarifas en el orden que eligió el admin. */
export function buildOutingDates(outings: UpcomingOuting[], fares: DetailFare[]): OutingDate[] {
  return [...outings]
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .map((o) => ({
      outingId: o.outing_id,
      startsAt: o.starts_at,
      available: o.available,
      state: o.bookable ? "open" : o.available === 0 ? "full" : "closed",
      fares: fares
        .filter((f) => f.outing_id === o.outing_id)
        .sort((a, b) => a.position - b.position)
        .map(({ id, name, price }) => ({ id, name, price })),
    }));
}

export type GalleryPhoto = { path: string; position: number; created_at: string };

/** Rutas de la galería: primero la portada, después el resto en su orden. */
export function orderGallery(photos: GalleryPhoto[], coverPath: string | null): string[] {
  const ordered = [...photos]
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    .map((p) => p.path);
  if (!coverPath || !ordered.includes(coverPath)) return ordered;
  return [coverPath, ...ordered.filter((p) => p !== coverPath)];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string) => UUID.test(value);
