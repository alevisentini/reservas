import "server-only";
import { io } from "next/cache";
import {
  buildListings,
  type ListingFare,
  type ListingProposal,
  type UpcomingOuting,
} from "@/lib/listings";
import { createPublicClient } from "@/lib/supabase/public";

export type ListingsResult =
  | { ok: true; listings: ReturnType<typeof buildListings>; covers: Map<string, string>; instagram: string }
  | { ok: false };

/** Cartelera de la home: próximas salidas visibles, agrupadas por propuesta. */
export async function loadListings(): Promise<ListingsResult> {
  // Lugares libres y fechas cambian todo el tiempo: se resuelve en cada pedido.
  await io();
  const supabase = createPublicClient();

  const { data: outings, error } = await supabase.rpc("upcoming_outings");
  if (error) return { ok: false };
  const upcoming = (outings ?? []) as UpcomingOuting[];

  const proposalIds = [...new Set(upcoming.map((o) => o.proposal_id))];
  const outingIds = upcoming.map((o) => o.outing_id);

  const [proposals, fares, config] = await Promise.all([
    proposalIds.length
      ? supabase
          .from("proposals")
          .select("id, title, short_description, cover_photo_path")
          .in("id", proposalIds)
      : Promise.resolve({ data: [], error: null }),
    outingIds.length
      ? supabase.from("fares").select("outing_id, price").in("outing_id", outingIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("app_config").select("instagram").eq("id", 1).maybeSingle(),
  ]);
  if (proposals.error || fares.error) return { ok: false };

  const listings = buildListings(
    upcoming,
    (proposals.data ?? []) as ListingProposal[],
    (fares.data ?? []) as ListingFare[],
  );
  const covers = new Map<string, string>();
  for (const l of listings) {
    if (l.coverPath) {
      covers.set(l.proposalId, supabase.storage.from("photos").getPublicUrl(l.coverPath).data.publicUrl);
    }
  }
  return { ok: true, listings, covers, instagram: config.data?.instagram ?? "" };
}
