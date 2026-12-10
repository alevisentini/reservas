import { describe, expect, it } from "vitest";
import { canTransition, statusActions } from "../../src/lib/outings";
import { formatOutingDate } from "../../src/lib/format";

const targets = (status: Parameters<typeof statusActions>[0], isPast = false) =>
  statusActions(status, isPast).map((a) => a.to);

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
    expect(canTransition("cancelled", "published", false)).toBe(false);
  });

  it("una salida pasada no se publica ni se reabre", () => {
    expect(targets("draft", true)).toEqual(["cancelled"]);
    expect(targets("closed", true)).toEqual(["cancelled"]);
    expect(canTransition("draft", "published", true)).toBe(false);
  });

  it("no permite saltos que no están en la lista", () => {
    expect(canTransition("draft", "closed", false)).toBe(false);
    expect(canTransition("published", "draft", false)).toBe(false);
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
});
