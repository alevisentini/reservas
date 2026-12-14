import { describe, expect, it } from "vitest";
import {
  ageOn,
  attendeesCsv,
  csvDigits,
  attendeesFileName,
  buildAttendees,
  csvCell,
  type AttendeeBooking,
} from "../../src/lib/attendees";

const DAY = "2026-12-20";

const person = (fullName: string, extra: Partial<AttendeeBooking["participants"][number]> = {}) => ({
  fullName,
  dni: "30111222",
  birthDate: "1990-01-01",
  notes: "",
  fare: "Adulto",
  position: 0,
  ...extra,
});

const booking = (id: string, contactName: string, participants: AttendeeBooking["participants"], guardianDni: string | null = null) => ({
  id,
  contactName,
  contactPhone: "5493425000000",
  guardianDni,
  participants,
});

describe("ageOn", () => {
  it("cuenta los años cumplidos el día de la salida", () => {
    expect(ageOn("2008-12-20", DAY)).toBe(18);
    expect(ageOn("2008-12-21", DAY)).toBe(17);
    expect(ageOn("1990-01-01", DAY)).toBe(36);
  });

  it("quien nació un 29/02 cumple el 28/02 los años no bisiestos", () => {
    expect(ageOn("2008-02-29", "2026-02-28")).toBe(18);
    expect(ageOn("2008-02-29", "2026-02-27")).toBe(17);
    expect(ageOn("2008-02-29", "2028-02-28")).toBe(19);
    expect(ageOn("2008-02-29", "2028-02-29")).toBe(20);
  });
});

describe("buildAttendees", () => {
  it("agrupa por reserva (por nombre de contacto) y respeta el orden de carga", () => {
    const rows = buildAttendees(
      [
        booking("b2", "Zoe Ruiz", [person("Zoe Ruiz")]),
        booking("b1", "ana Pérez", [person("Nene Pérez", { position: 1 }), person("Ana Pérez", { position: 0 })]),
      ],
      DAY,
    );
    expect(rows.map((r) => [r.n, r.fullName, r.contactName])).toEqual([
      [1, "Ana Pérez", "ana Pérez"],
      [2, "Nene Pérez", "ana Pérez"],
      [3, "Zoe Ruiz", "Zoe Ruiz"],
    ]);
  });

  it("marca a los menores el día de la salida y lleva el DNI del adulto responsable", () => {
    const [adult, kid] = buildAttendees(
      [booking("b1", "Ana", [person("Ana"), person("Nene", { birthDate: "2008-12-21", position: 1 })], "30111222")],
      DAY,
    );
    expect(adult).toMatchObject({ minor: false, age: 36, guardianDni: "30111222" });
    expect(kid).toMatchObject({ minor: true, age: 17 });
  });

  it("sin reservas, sin filas", () => {
    expect(buildAttendees([], DAY)).toEqual([]);
  });
});

describe("csvCell", () => {
  it("va entre comillas y duplica las comillas internas", () => {
    expect(csvCell('Dijo "hola"; chau')).toBe('"Dijo ""hola""; chau"');
    expect(csvCell(12)).toBe('"12"');
  });

  it("no deja que Excel lo tome como fórmula", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+54")).toBe('"\'+54"');
    expect(csvCell("-1")).toBe('"\'-1"');
    expect(csvCell("@SUM(A1)")).toBe('"\'@SUM(A1)"');
    expect(csvCell("\tx")).toBe('"\'\tx"');
    expect(csvCell("Celíaca")).toBe('"Celíaca"');
  });
});

describe("csvDigits", () => {
  it("solo números: como texto para Excel (sin notación científica)", () => {
    expect(csvDigits("5493425123456")).toBe('"=""5493425123456"""');
  });

  it("cualquier otra cosa va como una celda común, con la protección de fórmulas", () => {
    expect(csvDigits("=1+1")).toBe('"\'=1+1"');
    expect(csvDigits("")).toBe('""');
  });
});

describe("attendeesCsv", () => {
  it("BOM, punto y coma, encabezado y una línea por persona con fin de línea de Windows", () => {
    const rows = buildAttendees(
      [booking("b1", "Ana", [person("Ana", { notes: "Celíaca\nsin TACC" }), person("Nene", { birthDate: "2015-03-12", position: 1 })], "30111222")],
      DAY,
    );
    const csv = attendeesCsv(rows);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe(
      '"N.º";"Participante";"DNI";"Edad";"Menor";"Tarifa";"Aclaraciones";"Reserva a nombre de";"WhatsApp";"DNI adulto responsable"',
    );
    expect(lines[1]).toBe('"1";"Ana";"30111222";"36";"No";"Adulto";"Celíaca\nsin TACC";"Ana";"=""5493425000000""";""');
    expect(lines[2]).toBe('"2";"Nene";"30111222";"11";"Sí";"Adulto";"";"Ana";"=""5493425000000""";"30111222"');
    expect(lines[3]).toBe("");
  });

  it("sin filas, solo el encabezado", () => {
    expect(attendeesCsv([]).split("\r\n")).toHaveLength(2);
  });
});

describe("attendeesFileName", () => {
  it("sin acentos ni símbolos, con la fecha", () => {
    expect(attendeesFileName("Paseo por la Costanera ¡Ñandú!", DAY)).toBe("asistentes-paseo-por-la-costanera-nandu-2026-12-20.csv");
  });

  it("título sin letras usables", () => {
    expect(attendeesFileName("¡¡!!", DAY)).toBe("asistentes-salida-2026-12-20.csv");
  });
});
