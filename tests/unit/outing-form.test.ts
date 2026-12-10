import { describe, expect, it } from "vitest";
import {
  parseOutingForm,
  parsePrice,
  toArgentinaFields,
  toArgentinaInstant,
} from "../../src/lib/outing-form";

// 10/12/2026 12:00 en Argentina.
const NOW = new Date("2026-12-10T12:00:00-03:00").getTime();

const form = (over: Partial<Record<"date" | "time" | "capacity" | "fares", unknown>> = {}) =>
  parseOutingForm({
    date: "2027-03-20",
    time: "21:00",
    capacity: "30",
    fares: JSON.stringify([{ name: "Adulto", price: "7.000" }]),
    now: NOW,
    ...over,
  });

describe("precio", () => {
  it("acepta pesos con o sin punto de miles y signo", () => {
    expect(parsePrice("4.500")).toBe(4500);
    expect(parsePrice("$ 4500")).toBe(4500);
    expect(parsePrice("0")).toBe(0);
  });
  it("rechaza decimales, negativos y texto", () => {
    expect(parsePrice("4500,50")).toBeNull();
    expect(parsePrice("-100")).toBeNull();
    expect(parsePrice("gratis")).toBeNull();
    expect(parsePrice("")).toBeNull();
  });
  it("el punto solo vale como separador de miles", () => {
    expect(parsePrice("1.234.567")).toBe(1234567);
    expect(parsePrice("4.5")).toBeNull();
    expect(parsePrice("7.5")).toBeNull();
    expect(parsePrice("4500.50")).toBeNull();
    expect(parsePrice("1.2.3")).toBeNull();
    expect(parsePrice("45.00")).toBeNull();
    expect(parsePrice(".500")).toBeNull();
  });
});

describe("fecha y hora de Argentina", () => {
  it("arma el instante con −03:00", () => {
    expect(toArgentinaInstant("2027-03-20", "21:00")).toBe("2027-03-20T21:00:00-03:00");
  });
  it("rechaza fechas que no existen", () => {
    expect(toArgentinaInstant("2027-02-30", "21:00")).toBeNull();
    expect(toArgentinaInstant("2027-03-20", "25:00")).toBeNull();
    expect(toArgentinaInstant("20/03/2027", "21:00")).toBeNull();
  });
  it("vuelve a mostrar la hora argentina aunque el instante esté en UTC", () => {
    expect(toArgentinaFields("2027-03-21T00:30:00Z")).toEqual({ date: "2027-03-20", time: "21:30" });
  });
});

describe("formulario de salida", () => {
  it("acepta datos válidos y normaliza tarifas", () => {
    const r = form({
      fares: JSON.stringify([
        { id: "0b6f2a3e-2d0c-4a8e-9b1e-1f2e3d4c5b6a", name: "  Adulto  ", price: "$7.000" },
        { name: "Menor", price: "0" },
      ]),
    });
    expect(r).toEqual({
      ok: true,
      data: {
        startsAt: "2027-03-20T21:00:00-03:00",
        capacity: 30,
        fares: [
          { id: "0b6f2a3e-2d0c-4a8e-9b1e-1f2e3d4c5b6a", name: "Adulto", price: 7000 },
          { name: "Menor", price: 0 },
        ],
      },
    });
  });

  it("permite guardar sin tarifas (borrador)", () => {
    expect(form({ fares: "[]" }).ok).toBe(true);
  });

  it("marca fecha, hora y cupo faltantes o inválidos", () => {
    const r = form({ date: "", time: "", capacity: "0" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.date).toBeDefined();
      expect(r.errors.time).toBeDefined();
      expect(r.errors.capacity).toBeDefined();
    }
    expect(form({ capacity: "10001" }).ok).toBe(false);
    expect(form({ capacity: "12.5" }).ok).toBe(false);
  });

  it("no acepta una fecha y hora que ya pasaron", () => {
    const r = form({ date: "2026-12-10", time: "11:00" });
    expect(!r.ok && r.errors.date).toMatch(/ya pasó/);
    expect(form({ date: "2026-12-10", time: "13:00" }).ok).toBe(true);
  });

  it("marca la fila de la tarifa con error", () => {
    const r = form({
      fares: JSON.stringify([
        { name: "Adulto", price: "7000" },
        { name: "", price: "abc" },
      ]),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.fareRows?.[0]).toBeUndefined();
      expect(r.errors.fareRows?.[1]).toEqual({
        name: expect.any(String),
        price: expect.any(String),
      });
    }
  });

  it("descarta ids que no son uuid y rechaza listas inválidas", () => {
    const r = form({ fares: JSON.stringify([{ id: "1; drop table", name: "A", price: "1" }]) });
    expect(r.ok && r.data.fares[0]).toEqual({ name: "A", price: 1 });
    expect(form({ fares: "no es json" }).ok).toBe(false);
    expect(form({ fares: JSON.stringify(Array.from({ length: 21 }, () => ({ name: "A", price: "1" }))) }).ok).toBe(false);
  });
});
