import { describe, expect, it } from "vitest";
import { parseProposal, type ProposalField } from "../../src/lib/proposals";

const parse = (input: Partial<Record<ProposalField, unknown>>) =>
  parseProposal((f) => input[f]);

describe("validación de propuesta", () => {
  it("acepta una propuesta con solo título", () => {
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
});
