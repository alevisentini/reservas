import { describe, expect, it } from "vitest";
import { buildOutingDates, isUuid, orderGallery } from "../../src/lib/proposal-detail";

const outing = (id: string, startsAt: string, extra: { available?: number; bookable?: boolean; status?: "published" | "closed" } = {}) => ({
  outing_id: id,
  proposal_id: "p",
  starts_at: startsAt,
  status: extra.status ?? ("published" as const),
  available: extra.available ?? 10,
  bookable: extra.bookable ?? true,
});

describe("buildOutingDates", () => {
  it("ordena las fechas y le asigna a cada una sus tarifas en orden", () => {
    const dates = buildOutingDates(
      [outing("b", "2027-05-15T00:00:00Z"), outing("a", "2027-05-08T00:00:00Z")],
      [
        { id: "f2", outing_id: "a", name: "Menor", price: 0, position: 1 },
        { id: "f1", outing_id: "a", name: "Adulto", price: 7000, position: 0 },
        { id: "f3", outing_id: "b", name: "Única", price: 5000, position: 0 },
      ],
    );
    expect(dates.map((d) => d.outingId)).toEqual(["a", "b"]);
    expect(dates[0].fares).toEqual([
      { id: "f1", name: "Adulto", price: 7000 },
      { id: "f2", name: "Menor", price: 0 },
    ]);
    expect(dates[1].fares).toEqual([{ id: "f3", name: "Única", price: 5000 }]);
  });

  it("estado de cada fecha: abierta, cupo completo o inscripción cerrada", () => {
    const dates = buildOutingDates(
      [
        outing("a", "2027-05-01T00:00:00Z"),
        outing("b", "2027-05-02T00:00:00Z", { available: 0, bookable: false }),
        outing("c", "2027-05-03T00:00:00Z", { status: "closed", available: 4, bookable: false }),
      ],
      [],
    );
    expect(dates.map((d) => d.state)).toEqual(["open", "full", "closed"]);
  });
});

describe("orderGallery", () => {
  const photo = (path: string, position: number) => ({ path, position, created_at: "2026-12-01T00:00:00Z" });

  it("la portada va primero y el resto en su orden", () => {
    expect(orderGallery([photo("c", 2), photo("a", 0), photo("b", 1)], "b")).toEqual(["b", "a", "c"]);
  });

  it("sin portada (o una que ya no está en la galería), solo el orden", () => {
    expect(orderGallery([photo("b", 1), photo("a", 0)], null)).toEqual(["a", "b"]);
    expect(orderGallery([photo("a", 0)], "x")).toEqual(["a"]);
  });
});

describe("isUuid", () => {
  it("acepta solo ids con formato UUID", () => {
    expect(isUuid("3f2a8c1e-1b2c-4d5e-8f90-123456789abc")).toBe(true);
    expect(isUuid("noche-en-el-cementerio")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});
