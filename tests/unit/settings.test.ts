import { describe, expect, it } from "vitest";
import {
  normalizeInstagram,
  paymentSetupMissing,
  validateContact,
  whatsappWarning,
} from "../../src/lib/settings";

describe("normalizeInstagram", () => {
  it("acepta usuario, @usuario y el link del perfil", () => {
    expect(normalizeInstagram("elchimi.sf")).toBe("elchimi.sf");
    expect(normalizeInstagram("  @el_chimi ")).toBe("el_chimi");
    expect(normalizeInstagram("https://www.instagram.com/elchimi/")).toBe("elchimi");
    expect(normalizeInstagram("instagram.com/elchimi?igsh=abc")).toBe("elchimi");
  });

  it("vacío es válido (sin Instagram)", () => {
    expect(normalizeInstagram("   ")).toBe("");
  });

  it("rechaza lo que no es un usuario", () => {
    expect(normalizeInstagram("el chimi")).toBeNull();
    expect(normalizeInstagram("https://evil.com/x")).toBeNull();
    expect(normalizeInstagram("a".repeat(31))).toBeNull();
    expect(normalizeInstagram("@")).toBeNull();
    expect(normalizeInstagram("<script>")).toBeNull();
  });
});

describe("validateContact", () => {
  it("normaliza el WhatsApp a solo números", () => {
    expect(validateContact({ whatsapp: "+54 9 (342) 512-3456", instagram: "@chimi" })).toEqual({
      ok: true,
      value: { whatsapp: "5493425123456", instagram: "chimi" },
    });
  });

  it("los dos pueden quedar vacíos", () => {
    expect(validateContact({ whatsapp: " ", instagram: "" })).toEqual({
      ok: true,
      value: { whatsapp: "", instagram: "" },
    });
  });

  it("errores por campo", () => {
    const r = validateContact({ whatsapp: "342-abc", instagram: "no válido" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.whatsapp).toMatch(/código de país/);
      expect(r.errors.instagram).toMatch(/usuario de Instagram/);
    }
    expect(validateContact({ whatsapp: "1234567", instagram: "" }).ok).toBe(false); // 7 números
  });
});

describe("whatsappWarning", () => {
  it("avisa si no empieza con 54", () => {
    expect(whatsappWarning("3425123456")).toMatch(/549/);
    expect(whatsappWarning("5493425123456")).toBeNull();
    expect(whatsappWarning("")).toBeNull();
  });
});

describe("paymentSetupMissing", () => {
  const ready = {
    MP_ACCESS_TOKEN: "APP_USR-x",
    MP_WEBHOOK_SECRET: "s",
    PAYMENT_SYNC_KEY: "k",
    SITE_URL: "https://chimitur.com.ar",
  };

  it("nada si está todo", () => {
    expect(paymentSetupMissing(ready)).toEqual([]);
  });

  it("lista lo que falta, sin valores", () => {
    expect(paymentSetupMissing({})).toEqual([
      "MP_ACCESS_TOKEN",
      "MP_WEBHOOK_SECRET",
      "PAYMENT_SYNC_KEY",
      "SITE_URL (con https)",
    ]);
    expect(paymentSetupMissing({ ...ready, SITE_URL: "http://localhost:3000", MP_ACCESS_TOKEN: " " })).toEqual([
      "MP_ACCESS_TOKEN",
      "SITE_URL (con https)",
    ]);
  });
});
