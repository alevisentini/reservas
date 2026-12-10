import { describe, expect, it } from "vitest";
import { formatDayMonth } from "../../src/lib/format";
import {
  availabilityText,
  buildListings,
  listingPrice,
  moreDatesText,
  type UpcomingOuting,
} from "../../src/lib/listings";

const proposal = (id: string, title = `Propuesta ${id}`) => ({
  id,
  title,
  short_description: `Bajada ${id}`,
  cover_photo_path: null,
});

let seq = 0;
const outing = (proposalId: string, startsAt: string, extra: Partial<UpcomingOuting> = {}) => ({
  outing_id: `o${seq++}`,
  proposal_id: proposalId,
  starts_at: startsAt,
  status: "published" as const,
  available: 10,
  bookable: true,
  ...extra,
});

describe("buildListings", () => {
  it("una tarjeta por propuesta, con la próxima fecha y cuántas más hay", () => {
    const outings = [
      outing("a", "2027-05-15T00:00:00Z"),
      outing("a", "2027-05-08T00:00:00Z"),
      outing("a", "2027-05-22T00:00:00Z"),
    ];
    const [card, ...rest] = buildListings(outings, [proposal("a")], []);
    expect(rest).toHaveLength(0);
    expect(card).toMatchObject({
      proposalId: "a",
      title: "Propuesta a",
      summary: "Bajada a",
      next: { startsAt: "2027-05-08T00:00:00Z" },
      moreDates: 2,
      state: "open",
    });
  });

  it("destaca la primera fecha que acepta reservas, no la primera llena", () => {
    const outings = [
      outing("a", "2027-05-08T00:00:00Z", { available: 0, bookable: false }),
      outing("a", "2027-05-15T00:00:00Z", { available: 4 }),
    ];
    const [card] = buildListings(outings, [proposal("a")], []);
    expect(card.next).toEqual({ startsAt: "2027-05-15T00:00:00Z", available: 4 });
    expect(card.state).toBe("open");
  });

  it("todas llenas: cupo completo", () => {
    const outings = [
      outing("a", "2027-05-08T00:00:00Z", { available: 0, bookable: false }),
      outing("a", "2027-05-15T00:00:00Z", { status: "closed", available: 0, bookable: false }),
    ];
    const [card] = buildListings(outings, [proposal("a")], []);
    expect(card.state).toBe("full");
    expect(card.next.startsAt).toBe("2027-05-08T00:00:00Z");
  });

  it("ninguna acepta reservas pero alguna tiene lugar: inscripción cerrada", () => {
    const outings = [
      outing("a", "2027-05-08T00:00:00Z", { available: 0, bookable: false }),
      outing("a", "2027-05-15T00:00:00Z", { status: "closed", available: 6, bookable: false }),
    ];
    expect(buildListings(outings, [proposal("a")], [])[0].state).toBe("closed");
  });

  it("ordena las tarjetas por la fecha que muestran", () => {
    const outings = [
      outing("a", "2027-05-01T00:00:00Z", { available: 0, bookable: false }),
      outing("a", "2027-06-01T00:00:00Z"),
      outing("b", "2027-05-10T00:00:00Z"),
    ];
    const cards = buildListings(outings, [proposal("a"), proposal("b")], []);
    expect(cards.map((c) => c.proposalId)).toEqual(["b", "a"]);
  });

  it("ignora salidas de propuestas que no llegaron", () => {
    expect(buildListings([outing("x", "2027-05-01T00:00:00Z")], [], [])).toEqual([]);
  });

  it("el precio sale de las tarifas de todas sus próximas fechas", () => {
    const o1 = outing("a", "2027-05-08T00:00:00Z");
    const o2 = outing("a", "2027-05-15T00:00:00Z");
    const other = outing("b", "2027-05-15T00:00:00Z");
    const fares = [
      { outing_id: o1.outing_id, price: 7000 },
      { outing_id: o2.outing_id, price: 5000 },
      { outing_id: other.outing_id, price: 100 },
    ];
    const [card] = buildListings([o1, o2], [proposal("a")], fares);
    expect(card.price).toEqual({ kind: "paid", amount: 5000, from: true });
  });
});

describe("listingPrice", () => {
  it("menor precio pago, con 'desde' si hay precios distintos o alguno gratis", () => {
    expect(listingPrice([7000, 4500])).toEqual({ kind: "paid", amount: 4500, from: true });
    expect(listingPrice([7000, 0])).toEqual({ kind: "paid", amount: 7000, from: true });
  });

  it("un solo precio: sin 'desde'", () => {
    expect(listingPrice([7000, 7000])).toEqual({ kind: "paid", amount: 7000, from: false });
  });

  it("todo gratis: Gratuita", () => {
    expect(listingPrice([0, 0])).toEqual({ kind: "free" });
  });

  it("sin tarifas: sin precio", () => {
    expect(listingPrice([])).toBeNull();
  });
});

describe("textos de la tarjeta", () => {
  it("lugares", () => {
    expect(availabilityText("open", 1)).toBe("Queda 1 lugar");
    expect(availabilityText("open", 12)).toBe("Quedan 12 lugares");
    expect(availabilityText("full", 0)).toBe("Cupo completo");
    expect(availabilityText("closed", 5)).toBe("Inscripción cerrada");
  });

  it("otras fechas", () => {
    expect(moreDatesText(0)).toBe("");
    expect(moreDatesText(1)).toBe("+1 fecha más");
    expect(moreDatesText(3)).toBe("+3 fechas más");
  });

  it("óvalo de fecha en hora argentina", () => {
    expect(formatDayMonth("2027-03-20T21:00:00-03:00")).toEqual({ day: "20", month: "mar" });
    // 01:00 UTC del 1/4 = 22:00 del 31/3 en Argentina
    expect(formatDayMonth("2027-04-01T01:00:00Z")).toEqual({ day: "31", month: "mar" });
  });
});
