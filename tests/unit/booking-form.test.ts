import { describe, expect, it } from "vitest";
import {
  bookingTotal,
  draftFromUnknown,
  formatBirthDateInput,
  isMinorOn,
  minorIndexes,
  normalizeDni,
  normalizeEmail,
  normalizePhone,
  parseBirthDate,
  parseBooking,
  type BookingDraft,
  type ParticipantDraft,
} from "../../src/lib/booking-form";

const fares = [
  { id: "adulto", name: "Adulto", price: 7000 },
  { id: "menor", name: "Menor", price: 0 },
];
// Salida el 15/06/2027; hoy 10/12/2026.
const ctx = { fares, outingDate: "2027-06-15", today: "2026-12-10", maxParticipants: 20 };

const person = (extra: Partial<ParticipantDraft> = {}): ParticipantDraft => ({
  fareId: "adulto",
  fullName: "Ana Pérez",
  dni: "30.123.456",
  birthDate: "10/03/1985",
  notes: "",
  ...extra,
});

const draft = (extra: Partial<BookingDraft> = {}): BookingDraft => ({
  contactName: "Ana Pérez",
  contactPhone: "342 512-3456",
  contactEmail: "ana@example.com",
  participants: [person()],
  guardian: { kind: "none" },
  consent: true,
  ...extra,
});

describe("normalizaciones", () => {
  it("DNI con puntos o espacios; 7 u 8 números", () => {
    expect(normalizeDni("30.123.456")).toBe("30123456");
    expect(normalizeDni(" 5 123 456 ")).toBe("5123456");
    expect(normalizeDni("123456")).toBeNull();
    expect(normalizeDni("30123456a")).toBeNull();
  });

  it("teléfono: se guardan solo los números", () => {
    expect(normalizePhone("+54 9 (342) 512-3456")).toBe("5493425123456");
    expect(normalizePhone("3425123456")).toBe("3425123456");
    expect(normalizePhone("342 512")).toBeNull();
    expect(normalizePhone("llamame al 342 5123456")).toBeNull();
  });

  it("email en minúsculas; vacío es null (el formulario lo pide igual)", () => {
    expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com");
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("ana@")).toBe("invalid");
  });

  it("fecha de nacimiento en formato argentino", () => {
    expect(parseBirthDate("15/6/2009")).toBe("2009-06-15");
    expect(parseBirthDate("15-06-2009")).toBe("2009-06-15");
    expect(parseBirthDate("2009-06-15")).toBe("2009-06-15");
    expect(parseBirthDate("31/02/2009")).toBeNull();
    expect(parseBirthDate("06/15/2009")).toBeNull();
    expect(parseBirthDate("15/6/09")).toBeNull();
  });
});

describe("formatBirthDateInput", () => {
  it("pone las barras solas con el teclado numérico", () => {
    expect(formatBirthDateInput("1")).toBe("1");
    expect(formatBirthDateInput("12")).toBe("12");
    expect(formatBirthDateInput("120")).toBe("12/0");
    expect(formatBirthDateInput("12032")).toBe("12/03/2");
    expect(formatBirthDateInput("12032009")).toBe("12/03/2009");
    expect(formatBirthDateInput("120320091")).toBe("12/03/2009");
  });

  it("respeta la barra, el punto o el guion que escribe la persona", () => {
    expect(formatBirthDateInput("1/6/2009")).toBe("1/6/2009");
    expect(formatBirthDateInput("1.6.2009")).toBe("1/6/2009");
    expect(formatBirthDateInput("15-06-2009")).toBe("15/06/2009");
    expect(formatBirthDateInput("12//")).toBe("12/");
    expect(formatBirthDateInput("/12")).toBe("12");
  });

  it("aplicarla de nuevo no cambia nada, así que borrar funciona", () => {
    for (const v of ["12/", "12/0", "1/6/2009", "12/03/2009"]) {
      expect(formatBirthDateInput(v)).toBe(v);
    }
    expect(formatBirthDateInput("12/03/200")).toBe("12/03/200");
  });

  it("lo que arma lo entiende parseBirthDate", () => {
    expect(parseBirthDate(formatBirthDateInput("15062009"))).toBe("2009-06-15");
  });
});

describe("isMinorOn", () => {
  it("cumple 18 ese día: ya es mayor; el día siguiente: menor", () => {
    expect(isMinorOn("2009-06-15", "2027-06-15")).toBe(false);
    expect(isMinorOn("2009-06-16", "2027-06-15")).toBe(true);
  });

  it("29/02: cumple los 18 el 28/02 si el año no es bisiesto (como Postgres)", () => {
    expect(isMinorOn("2008-02-29", "2026-02-28")).toBe(false);
    expect(isMinorOn("2008-02-29", "2026-02-27")).toBe(true);
  });
});

describe("parseBooking", () => {
  it("devuelve los datos normalizados para la base", () => {
    const r = parseBooking(
      draft({
        contactName: "  Ana   Pérez ",
        contactEmail: "Ana@Example.com",
        participants: [person({ fullName: " Ana  Pérez ", notes: "  Celíaca \r\n sin TACC " })],
      }),
      ctx,
    );
    expect(r).toEqual({
      ok: true,
      data: {
        contactName: "Ana Pérez",
        contactPhone: "3425123456",
        contactEmail: "ana@example.com",
        participants: [
          { full_name: "Ana Pérez", dni: "30123456", fare_id: "adulto", birth_date: "1985-03-10", notes: "Celíaca \n sin TACC" },
        ],
        guardianDni: null,
      },
    });
  });

  it("marca cada error en su campo", () => {
    const r = parseBooking(
      draft({
        contactName: "",
        contactPhone: "123",
        contactEmail: "x@",
        participants: [person({ fullName: "", dni: "1", birthDate: "ayer", fareId: "otra" })],
        consent: false,
      }),
      ctx,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(
      [
        "consent",
        "contactEmail",
        "contactName",
        "contactPhone",
        "participants.0.birthDate",
        "participants.0.dni",
        "participants.0.fareId",
        "participants.0.fullName",
      ].sort(),
    );
  });

  it("de 1 al máximo de lugares", () => {
    const none = parseBooking(draft({ participants: [] }), ctx);
    expect(!none.ok && none.errors.participants).toMatch(/al menos una/);
    const many = parseBooking(
      draft({ participants: [person({ dni: "30000001" }), person({ dni: "30000002" })] }),
      { ...ctx, maxParticipants: 1 },
    );
    expect(!many.ok && many.errors.participants).toBe("Queda 1 lugar para esta salida.");
  });

  it("no acepta el mismo DNI dos veces", () => {
    const r = parseBooking(draft({ participants: [person(), person({ dni: "30123456" })] }), ctx);
    expect(!r.ok && r.errors["participants.1.dni"]).toBe("Este DNI ya está en la persona 1.");
  });

  it("no acepta fechas de nacimiento futuras", () => {
    const r = parseBooking(draft({ participants: [person({ birthDate: "11/12/2026" })] }), ctx);
    expect(!r.ok && r.errors["participants.0.birthDate"]).toBeTruthy();
  });

  describe("menores", () => {
    const kid = person({ fareId: "menor", fullName: "Nico", dni: "50111222", birthDate: "01/04/2015" });

    it("con un menor hay que elegir un adulto responsable", () => {
      const r = parseBooking(draft({ participants: [person(), kid] }), ctx);
      expect(!r.ok && r.errors.guardian).toMatch(/elegí quién es el adulto responsable/);
    });

    it("un participante mayor como responsable", () => {
      const r = parseBooking(
        draft({ participants: [person(), kid], guardian: { kind: "participant", index: 0 } }),
        ctx,
      );
      expect(r.ok && r.data.guardianDni).toBe("30123456");
    });

    it("un menor no puede ser el responsable", () => {
      const r = parseBooking(
        draft({ participants: [person(), kid], guardian: { kind: "participant", index: 1 } }),
        ctx,
      );
      expect(!r.ok && r.errors.guardian).toMatch(/mayor de 18/);
    });

    it("otro adulto que no viaja, con su DNI", () => {
      const ok = parseBooking(draft({ participants: [kid], guardian: { kind: "other", dni: "17.123.456" } }), ctx);
      expect(ok.ok && ok.data.guardianDni).toBe("17123456");
      const bad = parseBooking(draft({ participants: [kid], guardian: { kind: "other", dni: "17" } }), ctx);
      expect(!bad.ok && bad.errors.guardian).toMatch(/7 u 8 números/);
      const minorDni = parseBooking(draft({ participants: [kid], guardian: { kind: "other", dni: "50111222" } }), ctx);
      expect(!minorDni.ok && minorDni.errors.guardian).toMatch(/mayor de 18/);
    });

    it("sin menores, el responsable no se guarda aunque se haya elegido", () => {
      const r = parseBooking(draft({ guardian: { kind: "other", dni: "17123456" } }), ctx);
      expect(r.ok && r.data.guardianDni).toBeNull();
    });

    it("la edad cuenta al día de la salida, no hoy", () => {
      // Hoy (10/12/2026) tiene 17; el 15/06/2027 cumple 18.
      const r = parseBooking(draft({ participants: [person({ birthDate: "15/06/2009" })] }), ctx);
      expect(r.ok).toBe(true);
    });

    it("minorIndexes marca solo a los menores con fecha válida", () => {
      expect(minorIndexes([person(), kid, person({ birthDate: "" })], ctx.outingDate)).toEqual([1]);
    });
  });
});

describe("parseBooking: email obligatorio", () => {
  it("sin email no se puede reservar", () => {
    const r = parseBooking(draft({ contactEmail: "   " }), ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.contactEmail).toBe("Escribí tu email: por ahí te mandamos la confirmación.");
  });

  it("un email mal escrito se marca", () => {
    const r = parseBooking(draft({ contactEmail: "ana@example" }), ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.contactEmail).toBe("Revisá el email.");
  });
});

describe("draftFromUnknown", () => {
  it("convierte cualquier cosa en un borrador con tipos seguros", () => {
    expect(draftFromUnknown(null)).toEqual({
      contactName: "",
      contactPhone: "",
      contactEmail: "",
      participants: [],
      guardian: { kind: "none" },
      consent: false,
    });
    const d = draftFromUnknown({
      contactName: 42,
      participants: [{ fullName: "Ana", dni: 30123456 }, "x"],
      guardian: { kind: "participant", index: -1 },
      consent: "true",
    });
    expect(d.contactName).toBe("");
    expect(d.participants[0]).toEqual({ fareId: "", fullName: "Ana", dni: "", birthDate: "", notes: "" });
    expect(d.participants[1].fullName).toBe("");
    expect(d.guardian).toEqual({ kind: "none" });
    expect(d.consent).toBe(false);
  });

  it("toma como mucho una persona de más (para que la validación avise)", () => {
    const d = draftFromUnknown({ participants: Array.from({ length: 500 }, () => ({})) });
    expect(d.participants).toHaveLength(21);
  });

  it("respeta la elección de responsable", () => {
    expect(draftFromUnknown({ guardian: { kind: "participant", index: 2 } }).guardian).toEqual({
      kind: "participant",
      index: 2,
    });
    expect(draftFromUnknown({ guardian: { kind: "other", dni: "17123456" } }).guardian).toEqual({
      kind: "other",
      dni: "17123456",
    });
  });
});

describe("bookingTotal", () => {
  it("suma el precio de la tarifa de cada participante", () => {
    expect(bookingTotal([{ fareId: "adulto" }, { fareId: "adulto" }, { fareId: "menor" }], fares)).toBe(14000);
  });
});
