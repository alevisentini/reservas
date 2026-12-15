import { describe, expect, it } from "vitest";
import { canTransition, statusActions, type OutingStatus } from "../../src/lib/outings";
import { formatOutingDate, formatOutingDateText, formatPrice } from "../../src/lib/format";

describe("formato de precio", () => {
  it("usa pesos con punto de miles", () => {
    expect(formatPrice(4500)).toBe("$4.500");
    expect(formatPrice(125000)).toBe("$125.000");
    expect(formatPrice(900)).toBe("$900");
  });

  it("un precio de $0 se muestra como Gratuita", () => {
    expect(formatPrice(0)).toBe("Gratuita");
  });
});

const targets = (status: OutingStatus, { isPast = false, hasFares = true } = {}) =>
  statusActions(status, isPast, hasFares).map((a) => a.to);

describe("acciones de estado de una salida", () => {
  it("borrador: publicar o cancelar", () => {
    expect(targets("draft")).toEqual(["published", "cancelled"]);
  });

  it("publicada: cerrar o cancelar", () => {
    expect(targets("published")).toEqual(["closed", "cancelled"]);
  });

  it("cerrada: reabrir o cancelar", () => {
    expect(targets("closed")).toEqual(["published", "cancelled"]);
  });

  it("cancelada es final", () => {
    expect(targets("cancelled")).toEqual([]);
    expect(canTransition("cancelled", "published", false, true)).toBe(false);
  });

  it("una salida pasada no se publica ni se reabre", () => {
    expect(targets("draft", { isPast: true })).toEqual(["cancelled"]);
    expect(targets("closed", { isPast: true })).toEqual(["cancelled"]);
    expect(canTransition("draft", "published", true, true)).toBe(false);
  });

  it("sin tarifas no se publica ni se reabre", () => {
    expect(targets("draft", { hasFares: false })).toEqual(["cancelled"]);
    expect(targets("closed", { hasFares: false })).toEqual(["cancelled"]);
    expect(targets("published", { hasFares: false })).toEqual(["closed", "cancelled"]);
    expect(canTransition("draft", "published", false, false)).toBe(false);
  });

  it("no permite saltos que no están en la lista", () => {
    expect(canTransition("draft", "closed", false, true)).toBe(false);
    expect(canTransition("published", "draft", false, true)).toBe(false);
  });
});

describe("formato de fecha de salida", () => {
  it("usa día/mes y hora de Argentina", () => {
    expect(formatOutingDate("2027-03-20T21:00:00-03:00")).toBe("sáb 20/3 · 21:00");
  });

  it("convierte desde UTC a hora argentina", () => {
    // 00:30 UTC del domingo = 21:30 del sábado en Argentina
    expect(formatOutingDate("2027-03-21T00:30:00Z")).toBe("sáb 20/3 · 21:30");
  });

  it("sin barras, con el mes en letras (para Mercado Pago)", () => {
    expect(formatOutingDateText("2027-03-20T21:00:00-03:00")).toBe("sáb 20 mar · 21:00");
    expect(formatOutingDateText("2026-12-21T13:02:00-03:00")).toBe("lun 21 dic · 13:02");
    expect(formatOutingDateText("2027-03-21T00:30:00Z")).toBe("sáb 20 mar · 21:30");
  });
});
