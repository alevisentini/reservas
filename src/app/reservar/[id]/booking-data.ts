import "server-only";
import { io } from "next/cache";
import { MAX_PARTICIPANTS, type BookingFare } from "@/lib/booking-form";
import type { ListingState, UpcomingOuting } from "@/lib/listings";
import { toArgentinaFields } from "@/lib/outing-form";
import { argentinaNow } from "@/lib/outing-dates";
import { isUuid } from "@/lib/proposal-detail";
import { createPublicClient } from "@/lib/supabase/public";

export type BookableOuting = {
  outingId: string;
  proposalId: string;
  title: string;
  cancellationPolicy: string;
  /** Las reservas sin cargo esperan la aprobación del admin (si no, se confirman solas). */
  manualFreeApproval: boolean;
  startsAt: string;
  /** Fecha de la salida en Argentina (AAAA-MM-DD): la edad de los menores se calcula a ese día. */
  outingDate: string;
  today: string;
  available: number;
  maxParticipants: number;
  fares: BookingFare[];
};

export type BookingPageResult =
  | { status: "ok"; outing: BookableOuting }
  | { status: "missing" }
  | { status: "error" }
  /** La salida existe pero hoy no se puede reservar. */
  | { status: "unavailable"; reason: "bookings-closed" | ListingState; proposalId: string; title: string };

type OutingRow = {
  id: string;
  proposal_id: string;
  starts_at: string;
  proposal: { title: string; cancellation_policy: string; manual_free_approval: boolean } | null;
  fares: { id: string; name: string; price: number; position: number }[];
};

/** Datos para reservar una salida, vistos como cualquier visitante. */
export async function loadBookableOuting(outingId: string): Promise<BookingPageResult> {
  await io();
  if (!isUuid(outingId)) return { status: "missing" };
  const supabase = createPublicClient();

  const [outingRes, configRes] = await Promise.all([
    supabase
      .from("outings")
      .select("id, proposal_id, starts_at, proposal:proposals(title, cancellation_policy, manual_free_approval), fares(id, name, price, position)")
      .eq("id", outingId)
      .maybeSingle(),
    supabase.from("app_config").select("bookings_enabled").eq("id", 1).maybeSingle(),
  ]);
  if (outingRes.error || configRes.error) return { status: "error" };
  const row = outingRes.data as unknown as OutingRow | null;
  if (!row) return { status: "missing" };

  const upcomingRes = await supabase.rpc("upcoming_outings", { p_proposal_id: row.proposal_id });
  if (upcomingRes.error) return { status: "error" };
  const upcoming = ((upcomingRes.data ?? []) as UpcomingOuting[]).find((o) => o.outing_id === row.id);

  const title = row.proposal?.title ?? "Salida";
  // Ya empezó: no figura entre las próximas.
  if (!upcoming) return { status: "missing" };
  if (configRes.data?.bookings_enabled !== true) {
    return { status: "unavailable", reason: "bookings-closed", proposalId: row.proposal_id, title };
  }
  if (!upcoming.bookable) {
    return {
      status: "unavailable",
      reason: upcoming.available === 0 ? "full" : "closed",
      proposalId: row.proposal_id,
      title,
    };
  }

  return {
    status: "ok",
    outing: {
      outingId: row.id,
      proposalId: row.proposal_id,
      title,
      cancellationPolicy: row.proposal?.cancellation_policy ?? "",
      manualFreeApproval: row.proposal?.manual_free_approval === true,
      startsAt: row.starts_at,
      outingDate: toArgentinaFields(row.starts_at).date,
      today: argentinaNow().today,
      available: upcoming.available,
      maxParticipants: Math.min(MAX_PARTICIPANTS, upcoming.available),
      fares: [...row.fares]
        .sort((a, b) => a.position - b.position)
        .map(({ id, name, price }) => ({ id, name, price })),
    },
  };
}
