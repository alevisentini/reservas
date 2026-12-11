import "server-only";
import { io } from "next/cache";
import {
  buildListings,
  type ListingFare,
  type ListingProposal,
  type UpcomingOuting,
} from "@/lib/listings";
import { fetchAll } from "@/lib/fetch-all";
import { createPublicClient } from "@/lib/supabase/public";

export type ListingsResult =
  | { ok: true; listings: ReturnType<typeof buildListings>; covers: Map<string, string>; instagram: string }
  | { ok: false };

/** Cartelera de la home: próximas salidas visibles, agrupadas por propuesta. */
export async function loadListings(): Promise<ListingsResult> {
  // Lugares libres y fechas cambian todo el tiempo: se resuelve en cada pedido.
  await io();
  const supabase = createPublicClient();

  // Todo por páginas (fetchAll): la API corta cada respuesta en 1000 filas, y con cientos de
  // salidas las tarifas pasan ese número. Cada consulta con un orden estable.
  const { data: upcoming, error } = await fetchAll<UpcomingOuting>((from, to) =>
    supabase.rpc("upcoming_outings").order("starts_at").order("outing_id").range(from, to),
  );
  if (error) return { ok: false };

  // Propuestas y tarifas de salidas futuras, filtradas por fecha en la base (RLS ya deja solo las
  // publicadas o cerradas). Sin listas de ids en la URL: con cientos de salidas la URL no entra.
  // buildListings descarta lo que no esté en `upcoming`.
  const now = new Date().toISOString();
  const none = Promise.resolve({ data: [], error: null });
  const [proposals, fares, config] = await Promise.all([
    upcoming.length
      ? fetchAll<ListingProposal>((from, to) =>
          supabase
            .from("proposals")
            .select("id, title, short_description, cover_photo_path, outings!inner()")
            .gt("outings.starts_at", now)
            .order("id")
            .range(from, to),
        )
      : none,
    upcoming.length
      ? fetchAll<ListingFare>((from, to) =>
          supabase
            .from("fares")
            .select("outing_id, price, outings!inner()")
            .gt("outings.starts_at", now)
            .order("id")
            .range(from, to),
        )
      : none,
    supabase.from("app_config").select("instagram").eq("id", 1).maybeSingle(),
  ]);
  if (proposals.error || fares.error) return { ok: false };

  const listings = buildListings(upcoming, proposals.data, fares.data);
  const covers = new Map<string, string>();
  for (const l of listings) {
    if (l.coverPath) {
      covers.set(l.proposalId, supabase.storage.from("photos").getPublicUrl(l.coverPath).data.publicUrl);
    }
  }
  return { ok: true, listings, covers, instagram: config.data?.instagram ?? "" };
}
