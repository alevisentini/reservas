import "server-only";
import { io } from "next/cache";
import type { UpcomingOuting } from "@/lib/listings";
import {
  buildOutingDates,
  isUuid,
  orderGallery,
  type DetailFare,
  type GalleryPhoto,
  type OutingDate,
} from "@/lib/proposal-detail";
import { createPublicClient } from "@/lib/supabase/public";

export type ProposalDetail = {
  title: string;
  shortDescription: string;
  longDescription: string;
  meetingPoint: string;
  includes: string;
  whatToBring: string;
  notes: string;
  cancellationPolicy: string;
  photoUrls: string[];
  dates: OutingDate[];
  bookingsEnabled: boolean;
};

export type DetailResult =
  | { status: "ok"; detail: ProposalDetail }
  | { status: "missing" }
  | { status: "error" };

type ProposalRow = {
  title: string;
  short_description: string;
  long_description: string;
  meeting_point: string;
  includes: string;
  what_to_bring: string;
  notes: string;
  cancellation_policy: string;
  cover_photo_path: string | null;
  proposal_photos: GalleryPhoto[];
};

/** Detalle público. "missing" si el id no existe, no es público o no le quedan fechas próximas. */
export async function loadProposalDetail(id: string): Promise<DetailResult> {
  await io();
  if (!isUuid(id)) return { status: "missing" };
  const supabase = createPublicClient();

  const [outingsRes, proposalRes, configRes] = await Promise.all([
    supabase.rpc("upcoming_outings", { p_proposal_id: id }),
    supabase
      .from("proposals")
      .select(
        "title, short_description, long_description, meeting_point, includes, what_to_bring, notes, cancellation_policy, cover_photo_path, proposal_photos(path, position, created_at)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.from("app_config").select("bookings_enabled").eq("id", 1).maybeSingle(),
  ]);
  if (outingsRes.error || proposalRes.error || configRes.error) return { status: "error" };

  const outings = (outingsRes.data ?? []) as UpcomingOuting[];
  const proposal = proposalRes.data as ProposalRow | null;
  if (!proposal || outings.length === 0) return { status: "missing" };

  const faresRes = await supabase
    .from("fares")
    .select("id, outing_id, name, price, position")
    .in(
      "outing_id",
      outings.map((o) => o.outing_id),
    );
  if (faresRes.error) return { status: "error" };

  const photoUrls = orderGallery(proposal.proposal_photos, proposal.cover_photo_path).map(
    (path) => supabase.storage.from("photos").getPublicUrl(path).data.publicUrl,
  );

  return {
    status: "ok",
    detail: {
      title: proposal.title,
      shortDescription: proposal.short_description,
      longDescription: proposal.long_description,
      meetingPoint: proposal.meeting_point,
      includes: proposal.includes,
      whatToBring: proposal.what_to_bring,
      notes: proposal.notes,
      cancellationPolicy: proposal.cancellation_policy,
      photoUrls,
      dates: buildOutingDates(outings, (faresRes.data ?? []) as DetailFare[]),
      bookingsEnabled: configRes.data?.bookings_enabled === true,
    },
  };
}

/** Solo el título, para la pestaña del navegador y la vista previa al compartir. */
export async function loadProposalTitle(id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const { data } = await createPublicClient()
    .from("proposals")
    .select("title")
    .eq("id", id)
    .maybeSingle();
  return data?.title ?? null;
}
