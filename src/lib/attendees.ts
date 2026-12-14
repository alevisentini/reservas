// Lista de asistentes de una salida (A10): participantes de reservas confirmadas, para el día de la
// salida. Lógica pura: la usan la página del panel y la descarga en CSV.
import { isMinorOn } from "./booking-form";

export type AttendeeBooking = {
  id: string;
  contactName: string;
  contactPhone: string;
  guardianDni: string | null;
  participants: {
    fullName: string;
    dni: string;
    birthDate: string; // AAAA-MM-DD
    notes: string;
    fare: string;
    position: number;
  }[];
};

export type AttendeeRow = {
  n: number;
  bookingId: string;
  fullName: string;
  dni: string;
  age: number;
  minor: boolean;
  fare: string;
  notes: string;
  contactName: string;
  contactPhone: string;
  guardianDni: string;
};

/**
 * Edad cumplida el día `onDate` (AAAA-MM-DD). Quien nació un 29/02 cumple el 28/02 los años no
 * bisiestos, igual que isMinorOn.
 */
export function ageOn(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = onDate.split("-").map(Number);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const birthday = bm === 2 && bd === 29 && !leap ? 28 : bd;
  const before = m < bm || (m === bm && d < birthday);
  return y - by - (before ? 1 : 0);
}

const byName = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" });

/**
 * Una fila por participante, numeradas. Agrupadas por reserva (por nombre de contacto) para que
 * una familia quede junta; dentro de cada reserva, en el orden en que se cargaron.
 */
export function buildAttendees(bookings: AttendeeBooking[], outingDay: string): AttendeeRow[] {
  const rows: AttendeeRow[] = [];
  const sorted = [...bookings].sort((a, b) => byName(a.contactName, b.contactName) || a.id.localeCompare(b.id));
  for (const b of sorted) {
    for (const p of [...b.participants].sort((x, y) => x.position - y.position)) {
      rows.push({
        n: rows.length + 1,
        bookingId: b.id,
        fullName: p.fullName,
        dni: p.dni,
        age: ageOn(p.birthDate, outingDay),
        minor: isMinorOn(p.birthDate, outingDay),
        fare: p.fare,
        notes: p.notes,
        contactName: b.contactName,
        contactPhone: b.contactPhone,
        guardianDni: b.guardianDni ?? "",
      });
    }
  }
  return rows;
}

const CSV_HEADER = [
  "N.º",
  "Participante",
  "DNI",
  "Edad",
  "Menor",
  "Tarifa",
  "Aclaraciones",
  "Reserva a nombre de",
  "WhatsApp",
  "DNI adulto responsable",
];

/**
 * Una celda de CSV. Entre comillas (las aclaraciones pueden traer ; o saltos de línea). Si empieza
 * con = + - @ o tabulación, va con un apóstrofo adelante: así Excel no la toma como fórmula
 * (lo escribe quien reserva, no se puede confiar).
 */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * CSV para Excel en español: separado por punto y coma, con BOM (para que lea bien los acentos)
 * y saltos de línea de Windows.
 */
export function attendeesCsv(rows: AttendeeRow[]): string {
  const lines = [
    CSV_HEADER,
    ...rows.map((r) => [
      r.n,
      r.fullName,
      r.dni,
      r.age,
      r.minor ? "Sí" : "No",
      r.fare,
      r.notes,
      r.contactName,
      r.contactPhone,
      r.minor ? r.guardianDni : "",
    ]),
  ].map((cells) => cells.map(csvCell).join(";"));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** "asistentes-paseo-por-la-costanera-2026-12-20.csv": sin acentos ni símbolos. */
export function attendeesFileName(title: string, outingDay: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `asistentes-${slug || "salida"}-${outingDay}.csv`;
}
