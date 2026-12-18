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
  /** Reservas pendientes y confirmadas con email: reciben el aviso si se cancela (solo futuras). */
  notify: number;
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

type ConfirmedRow = { outing_id: string; confirmed: number };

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
    // Una fila por salida, contada en la base (no depende del límite de filas de la API).
    supabase.rpc("outing_confirmed_counts"),
  ]);
  if (outingsRes.error || confirmedRes.error) return null;

  const confirmedByOuting = new Map<string, number>(
    (confirmedRes.data as ConfirmedRow[]).map((r) => [r.outing_id, r.confirmed]),
  );

  const now = Date.now();
  const rows = outingsRes.data as unknown as OutingRow[];

  // A quiénes se avisaría si se cancela: solo salidas futuras y sin cancelar (pocas).
  const cancellable = rows
    .filter((o) => o.status !== "cancelled" && new Date(o.starts_at).getTime() >= now)
    .map((o) => o.id);
  const notifyByOuting = new Map<string, number>();
  if (cancellable.length > 0) {
    const { data, error } = await supabase
      .from("bookings")
      .select("outing_id")
      .in("outing_id", cancellable)
      .in("status", ["pending", "confirmed"])
      .not("contact_email", "is", null);
    if (error) return null;
    for (const b of data as { outing_id: string }[]) {
      notifyByOuting.set(b.outing_id, (notifyByOuting.get(b.outing_id) ?? 0) + 1);
    }
  }

  const outings = rows.map<AdminOuting>((o) => {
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
      notify: notifyByOuting.get(o.id) ?? 0,
      isPast: new Date(o.starts_at).getTime() < now,
    };
  });

  return {
    upcoming: outings.filter((o) => !o.isPast),
    past: outings.filter((o) => o.isPast).reverse(),
  };
}
