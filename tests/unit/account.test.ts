import { describe, expect, it } from "vitest";
import { validatePasswordChange } from "../../src/lib/account";

const ok = { current: "la-de-antes-123", next: "una frase bien larga", confirm: "una frase bien larga" };

describe("validatePasswordChange", () => {
  it("acepta un cambio válido y devuelve la actual y la nueva", () => {
    expect(validatePasswordChange(ok)).toEqual({
      ok: true,
      value: { current: "la-de-antes-123", next: "una frase bien larga" },
    });
  });

  it("pide los tres campos", () => {
    const r = validatePasswordChange({ current: "", next: "", confirm: "" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.current).toMatch(/contraseña actual/);
      expect(r.errors.next).toMatch(/contraseña nueva/);
      expect(r.errors.confirm).toBeUndefined(); // no se compara si la nueva ya está mal
    }
  });

  it("exige al menos 12 caracteres", () => {
    const r = validatePasswordChange({ ...ok, next: "corta-11car", confirm: "corta-11car" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.next).toMatch(/al menos 12/);
    expect(validatePasswordChange({ ...ok, next: "justo-12-car", confirm: "justo-12-car" }).ok).toBe(true);
  });

  it("rechaza más de 72 bytes (bcrypt), contando tildes como dos", () => {
    const long = "a".repeat(73);
    const r = validatePasswordChange({ ...ok, next: long, confirm: long });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.next).toMatch(/muy larga/);
    const accents = "á".repeat(37); // 37 caracteres, 74 bytes
    expect(validatePasswordChange({ ...ok, next: accents, confirm: accents }).ok).toBe(false);
    const max = "a".repeat(72);
    expect(validatePasswordChange({ ...ok, next: max, confirm: max }).ok).toBe(true);
  });

  it("no acepta espacios al principio o al final", () => {
    const r = validatePasswordChange({ ...ok, next: " una frase larga", confirm: " una frase larga" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.next).toMatch(/espacios/);
  });

  it("la nueva tiene que ser distinta de la actual", () => {
    const r = validatePasswordChange({ current: ok.next, next: ok.next, confirm: ok.next });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.next).toMatch(/distinta/);
  });

  it("las dos nuevas tienen que coincidir", () => {
    const r = validatePasswordChange({ ...ok, confirm: "una frase bien largo" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.confirm).toMatch(/no coinciden/);
      expect(r.errors.next).toBeUndefined();
    }
  });

  it("una actual absurdamente larga no puede ser correcta", () => {
    const r = validatePasswordChange({ ...ok, current: "x".repeat(201) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.current).toMatch(/no es correcta/);
  });
});
