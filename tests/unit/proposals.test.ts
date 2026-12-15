import { describe, expect, it } from "vitest";
import {
  DEFAULT_CANCELLATION_POLICY,
  parseProposal,
  PROPOSAL_LIMITS,
  type ProposalField,
} from "../../src/lib/proposals";

// La política es obligatoria: si el caso no la trae, va la de siempre.
const parse = (input: Partial<Record<ProposalField, unknown>>) =>
  parseProposal((f) => (f === "cancellation_policy" && !(f in input) ? DEFAULT_CANCELLATION_POLICY : input[f]));

describe("validación de propuesta", () => {
  it("acepta una propuesta con solo título (y la política)", () => {
    const r = parse({ title: "Una noche en el cementerio" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.title).toBe("Una noche en el cementerio");
      expect(r.data.long_description).toBe("");
    }
  });

  it("exige título (los espacios no cuentan)", () => {
    const r = parse({ title: "   " });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.title).toMatch(/título/);
  });

  it("recorta espacios y normaliza saltos de línea", () => {
    const r = parse({ title: "  Mirá para arriba ", long_description: " Línea 1\r\nLínea 2 " });
    expect(r.ok && r.data).toMatchObject({
      title: "Mirá para arriba",
      long_description: "Línea 1\nLínea 2",
    });
  });

  it("título y punto de encuentro son de una sola línea", () => {
    const r = parse({ title: "Patio\nCatedral", meeting_point: "1° de Mayo 2435\r\nfrente" });
    expect(r.ok && r.data).toMatchObject({
      title: "Patio Catedral",
      meeting_point: "1° de Mayo 2435 frente",
    });
  });

  it("quita caracteres de control pero conserva saltos de línea", () => {
    const r = parse({ title: "Hola\u0000", notes: "a\u0007\nb" });
    expect(r.ok && r.data).toMatchObject({ title: "Hola", notes: "a\nb" });
  });

  it("respeta los límites en caracteres (no en bytes)", () => {
    expect(parse({ title: "ñ".repeat(120) }).ok).toBe(true);
    const r = parse({ title: "ñ".repeat(121), short_description: "x".repeat(301) });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.title).toMatch(/120/);
      expect(r.errors.short_description).toMatch(/300/);
      // devuelve los valores para no perder lo escrito
      expect(r.values.title).toHaveLength(121);
    }
  });

  it("ignora valores que no son texto", () => {
    const r = parse({ title: "Ok", includes: 42 as unknown as string });
    expect(r.ok && r.data.includes).toBe("");
  });

  it("exige la política de cancelación, multilínea y hasta 2.000 caracteres", () => {
    const empty = parse({ title: "Ok", cancellation_policy: " \n " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors.cancellation_policy).toMatch(/política de cancelación/);

    const multi = parse({ title: "Ok", cancellation_policy: " Hasta 48 h: 100 %.\r\nDespués: 50 %. " });
    expect(multi.ok && multi.data.cancellation_policy).toBe("Hasta 48 h: 100 %.\nDespués: 50 %.");

    expect(PROPOSAL_LIMITS.cancellation_policy).toBe(2000);
    expect(parse({ title: "Ok", cancellation_policy: "x".repeat(2000) }).ok).toBe(true);
    const long = parse({ title: "Ok", cancellation_policy: "x".repeat(2001) });
    expect(!long.ok && long.errors.cancellation_policy).toMatch(/2\.000/);
  });

  it("el texto de siempre: 24 horas, 100 % antes y nada después", () => {
    expect(DEFAULT_CANCELLATION_POLICY).toMatch(/24 horas antes/);
    expect(DEFAULT_CANCELLATION_POLICY).toMatch(/100 %/);
    expect(DEFAULT_CANCELLATION_POLICY).toMatch(/no hay devolución/);
  });
});
