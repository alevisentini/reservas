import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OutingStatus } from "@/lib/outings";

export type AdminOuting = {
  id: string;
  startsAt: string;
  capacity: number;
  status: OutingStatus;
  proposalId: string;
  title: string;
  coverUrl: string | null;
  fareCount: number;
  confirmed: number;
  isPast: boolean;
};

type OutingRow = {
  id: string;
  proposal_id: string;
  starts_at: string;
  capacity: number;
  status: OutingStatus;
  proposal: { title: string; cover_photo_path: string | null } | null;
  fares: { count: number }[];
};

type ConfirmedRow = { outing_id: string; participants: { count: number }[] };

/**
 * Salidas para la lista del admin, con lugares confirmados (solo reservas confirmadas).
 * Usa el cliente con la sesión del admin: las políticas RLS siguen aplicando.
 */
export async function loadAdminOutings(
  supabase: SupabaseClient,
): Promise<{ upcoming: AdminOuting[]; past: AdminOuting[] } | null> {
  const [outingsRes, confirmedRes] = await Promise.all([
    supabase
      .from("outings")
      .select(
        "id, proposal_id, starts_at, capacity, status, proposal:proposals(title, cover_photo_path), fares(count)",
      )
      .order("starts_at", { ascending: true }),
    supabase.from("bookings").select("outing_id, participants(count)").eq("status", "confirmed"),
  ]);
  if (outingsRes.error || confirmedRes.error) return null;

  const confirmedByOuting = new Map<string, number>();
  for (const b of confirmedRes.data as unknown as ConfirmedRow[]) {
    const n = b.participants[0]?.count ?? 0;
    confirmedByOuting.set(b.outing_id, (confirmedByOuting.get(b.outing_id) ?? 0) + n);
  }

  const now = Date.now();
  const outings = (outingsRes.data as unknown as OutingRow[]).map<AdminOuting>((o) => {
    const cover = o.proposal?.cover_photo_path ?? null;
    return {
      id: o.id,
      startsAt: o.starts_at,
      capacity: o.capacity,
      status: o.status,
      proposalId: o.proposal_id,
      title: o.proposal?.title ?? "Propuesta sin título",
      coverUrl: cover ? supabase.storage.from("photos").getPublicUrl(cover).data.publicUrl : null,
      fareCount: o.fares[0]?.count ?? 0,
      confirmed: confirmedByOuting.get(o.id) ?? 0,
      isPast: new Date(o.starts_at).getTime() < now,
    };
  });

  return {
    upcoming: outings.filter((o) => !o.isPast),
    past: outings.filter((o) => o.isPast).reverse(),
  };
}
