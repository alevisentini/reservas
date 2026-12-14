import { describe, expect, it } from "vitest";
import { bookingCode, bookingWhatsappText, parseBookingCode, whatsappLink } from "../../src/lib/whatsapp";

const ID = "1a2b3c4d-5e6f-4a1b-8c2d-0123456789ab";

describe("bookingCode", () => {
  it("los primeros 8 caracteres del id, en mayúsculas", () => {
    expect(bookingCode(ID)).toBe("1A2B3C4D");
  });
});

describe("parseBookingCode", () => {
  it("acepta el código con o sin #, espacios, guiones o minúsculas", () => {
    expect(parseBookingCode("1A2B3C4D")).toBe("1a2b3c4d");
    expect(parseBookingCode("  #1a2b 3c4d ")).toBe("1a2b3c4d");
    expect(parseBookingCode("1a2b-3c4d")).toBe("1a2b3c4d");
  });

  it("acepta el id entero", () => {
    expect(parseBookingCode(ID)).toBe("1a2b3c4d");
    expect(parseBookingCode(ID.toUpperCase())).toBe("1a2b3c4d");
  });

  it("rechaza lo que no es un código", () => {
    expect(parseBookingCode("")).toBeNull();
    expect(parseBookingCode("1A2B3C4")).toBeNull();
    expect(parseBookingCode("1A2B3C4D5")).toBeNull();
    expect(parseBookingCode("ZZZZZZZZ")).toBeNull();
    expect(parseBookingCode("Ana Pérez")).toBeNull();
  });
});

describe("whatsappLink", () => {
  it("arma el link de wa.me con el texto codificado", () => {
    expect(whatsappLink("5493425123456", "¡Hola! 2 personas & más")).toBe(
      "https://wa.me/5493425123456?text=%C2%A1Hola!%202%20personas%20%26%20m%C3%A1s",
    );
  });

  it("sin número válido, sin link", () => {
    expect(whatsappLink("", "Hola")).toBeNull();
    expect(whatsappLink("+5493425123456", "Hola")).toBeNull();
    expect(whatsappLink("1234567", "Hola")).toBeNull();
  });
});

describe("bookingWhatsappText", () => {
  it("nombre, salida, fecha en hora de Argentina, personas y código", () => {
    const text = bookingWhatsappText({
      bookingId: ID,
      contactName: "Ana Pérez",
      people: 3,
      outing: { title: "Paseo por la Costanera", startsAt: "2026-12-20T21:00:00Z" },
    });
    expect(text).toBe(
      "¡Hola Chimi! Soy Ana Pérez. Te escribo por mi reserva para Paseo por la Costanera, " +
        "dom 20/12 · 18:00 (3 personas). Código de reserva: 1A2B3C4D.",
    );
  });

  it("una sola persona", () => {
    const text = bookingWhatsappText({
      bookingId: ID,
      contactName: "Ana",
      people: 1,
      outing: { title: "Paseo", startsAt: "2026-12-20T21:00:00Z" },
    });
    expect(text).toContain("(1 persona)");
  });
});
