// Cartelera pública: una tarjeta por propuesta (ESPECIFICACION.md, 9 ter).
// Lógica pura: arma las tarjetas a partir de lo que devuelve la base y se testea aparte.

/** Fila de upcoming_outings(): solo publicadas o cerradas con fecha futura, ordenadas por fecha. */
export type UpcomingOuting = {
  outing_id: string;
  proposal_id: string;
  starts_at: string;
  status: "published" | "closed";
  available: number;
  bookable: boolean;
};

export type ListingProposal = {
  id: string;
  title: string;
  short_description: string;
  cover_photo_path: string | null;
};

export type ListingFare = { outing_id: string; price: number };

/** Si se puede reservar alguna fecha, si están todas llenas o si la inscripción está cerrada. */
export type ListingState = "open" | "full" | "closed";

/** Precio de la tarjeta. `from` = hay precios distintos (o alguno gratis): se muestra "desde". */
export type ListingPrice = { kind: "free" } | { kind: "paid"; amount: number; from: boolean };

export type Listing = {
  proposalId: string;
  title: string;
  summary: string;
  coverPath: string | null;
  /** Fecha destacada: la primera que acepta reservas; si no hay, la próxima. */
  next: { startsAt: string; available: number };
  /** Cuántas otras fechas próximas tiene la propuesta. */
  moreDates: number;
  state: ListingState;
  price: ListingPrice | null;
};

export function listingPrice(prices: number[]): ListingPrice | null {
  if (prices.length === 0) return null;
  const paid = prices.filter((p) => p > 0);
  if (paid.length === 0) return { kind: "free" };
  const amount = Math.min(...paid);
  const from = paid.some((p) => p !== amount) || paid.length < prices.length;
  return { kind: "paid", amount, from };
}

export function buildListings(
  outings: UpcomingOuting[],
  proposals: ListingProposal[],
  fares: ListingFare[],
): Listing[] {
  const proposalById = new Map(proposals.map((p) => [p.id, p]));
  const pricesByOuting = new Map<string, number[]>();
  for (const f of fares) {
    pricesByOuting.set(f.outing_id, [...(pricesByOuting.get(f.outing_id) ?? []), f.price]);
  }

  const outingsByProposal = new Map<string, UpcomingOuting[]>();
  for (const o of [...outings].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    outingsByProposal.set(o.proposal_id, [...(outingsByProposal.get(o.proposal_id) ?? []), o]);
  }

  const listings: Listing[] = [];
  for (const [proposalId, list] of outingsByProposal) {
    const proposal = proposalById.get(proposalId);
    if (!proposal) continue;

    const highlight = list.find((o) => o.bookable) ?? list[0];
    const state: ListingState = list.some((o) => o.bookable)
      ? "open"
      : list.every((o) => o.available === 0)
        ? "full"
        : "closed";

    listings.push({
      proposalId,
      title: proposal.title,
      summary: proposal.short_description,
      coverPath: proposal.cover_photo_path,
      next: { startsAt: highlight.starts_at, available: highlight.available },
      moreDates: list.length - 1,
      state,
      price: listingPrice(list.flatMap((o) => pricesByOuting.get(o.outing_id) ?? [])),
    });
  }

  // Ordenadas por la fecha que muestra cada tarjeta.
  return listings.sort((a, b) => a.next.startsAt.localeCompare(b.next.startsAt));
}

/** Texto de lugares de la tarjeta. */
export function availabilityText(state: ListingState, available: number): string {
  if (state === "full") return "Cupo completo";
  if (state === "closed") return "Inscripción cerrada";
  return available === 1 ? "Queda 1 lugar" : `Quedan ${available} lugares`;
}

/** "+1 fecha más" / "+3 fechas más"; vacío si no hay otras. */
export function moreDatesText(n: number): string {
  if (n <= 0) return "";
  return n === 1 ? "+1 fecha más" : `+${n} fechas más`;
}
