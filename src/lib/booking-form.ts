// Formulario de reserva del público (ESPECIFICACION.md 9 ter). Lógica pura: la usan el formulario
// (avisos mientras se completa) y la Server Action (validación real). create_booking vuelve a validar
// todo en la base; estas reglas tienen que coincidir con las suyas.

export const MAX_PARTICIPANTS = 20;
export const NAME_MAX = 120;
export const NOTES_MAX = 1000;
export const EMAIL_MAX = 254;

export type BookingFare = { id: string; name: string; price: number };

export type ParticipantDraft = {
  fareId: string;
  fullName: string;
  dni: string;
  birthDate: string; // como lo escribió la persona: "15/6/2009"
  notes: string;
};

/** Adulto responsable: un participante (por su posición) u otro adulto que no viaja. */
export type GuardianChoice = { kind: "none" } | { kind: "participant"; index: number } | { kind: "other"; dni: string };

export type BookingDraft = {
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  participants: ParticipantDraft[];
  guardian: GuardianChoice;
  consent: boolean;
};

export type BookingContext = {
  fares: BookingFare[];
  /** Fecha de la salida en Argentina (AAAA-MM-DD): la edad se calcula a ese día. */
  outingDate: string;
  /** Hoy en Argentina (AAAA-MM-DD). */
  today: string;
  /** Lugares que se pueden pedir: min(20, libres). */
  maxParticipants: number;
};

export type BookingData = {
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  participants: { full_name: string; dni: string; fare_id: string; birth_date: string; notes: string }[];
  guardianDni: string | null;
};

/** Claves: "contactName", "participants.0.dni", "guardian", "consent", "participants", "_form". */
export type BookingErrors = Record<string, string>;

// Caracteres de control salvo salto de línea y tabulación.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Una línea: sin caracteres de control y con los espacios colapsados. */
export function cleanLine(value: string): string {
  return value.replace(CONTROL, "").replace(/\s+/g, " ").trim();
}

/** Texto libre de varias líneas (aclaraciones). */
export function cleanText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
}

const charCount = (s: string) => [...s].length;

/** "30.123.456" o "30 123 456" → "30123456". null si no son 7 u 8 números. */
export function normalizeDni(value: string): string | null {
  const digits = value.replace(/[.\s-]/g, "");
  return /^\d{7,8}$/.test(digits) ? digits : null;
}

/** "+54 9 (342) 512-3456" → "5493425123456". null si no quedan 8 a 15 números o hay letras. */
export function normalizePhone(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

export function normalizeEmail(value: string): string | null | "invalid" {
  const email = value.trim().toLowerCase();
  if (email === "") return null;
  if (email.length > EMAIL_MAX || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "invalid";
  return email;
}

const isRealDate = (y: number, m: number, d: number) => {
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
};

const iso = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** "15/6/2009", "15-06-2009", "15.06.2009" o "2009-06-15" → "2009-06-15". null si no es una fecha real. */
export function parseBirthDate(value: string): string | null {
  const text = value.trim();
  let y: number, m: number, d: number;
  const ar = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ar) [d, m, y] = [Number(ar[1]), Number(ar[2]), Number(ar[3])];
  else if (isoMatch) [y, m, d] = [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])];
  else return null;
  return isRealDate(y, m, d) ? iso(y, m, d) : null;
}

/**
 * Arma "dd/mm/aaaa" mientras se escribe: el teclado numérico del celular no tiene barra.
 * Día y mes pasan solos a la parte siguiente al llegar a 2 números; una barra, punto, guion o
 * espacio también la cierra ("1/6/2009" queda así). Volver a aplicarla no cambia el resultado,
 * así que borrar funciona normal.
 */
export function formatBirthDateInput(raw: string): string {
  const parts = [""];
  for (const ch of raw) {
    const last = parts.length - 1;
    if (ch >= "0" && ch <= "9") {
      const limit = last < 2 ? 2 : 4;
      if (parts[last].length < limit) parts[last] += ch;
      else if (last < 2) parts.push(ch);
    } else if ("/.-, ".includes(ch) && parts[last] !== "" && last < 2) {
      parts.push("");
    }
  }
  return parts.join("/");
}

/**
 * ¿Es menor de 18 el día `onDate`? Las dos fechas en AAAA-MM-DD.
 * Quien nació un 29/02 cumple los 18 el 28/02 si ese año no es bisiesto (igual que Postgres y el
 * Código Civil: el plazo vence el último día del mes).
 */
export function isMinorOn(birthDate: string, onDate: string): boolean {
  const [y, m, d] = birthDate.split("-").map(Number);
  const year = y + 18;
  const day = isRealDate(year, m, d) ? d : 28; // solo puede fallar el 29/02
  return iso(year, m, day) > onDate;
}

export function bookingTotal(participants: { fareId: string }[], fares: BookingFare[]): number {
  const price = new Map(fares.map((f) => [f.id, f.price]));
  return participants.reduce((sum, p) => sum + (price.get(p.fareId) ?? 0), 0);
}

/** Validación completa. Los errores llevan la clave del campo para mostrarlos al lado. */
export function parseBooking(
  draft: BookingDraft,
  ctx: BookingContext,
): { ok: true; data: BookingData } | { ok: false; errors: BookingErrors } {
  const errors: BookingErrors = {};

  const contactName = cleanLine(draft.contactName);
  if (contactName === "") errors.contactName = "Escribí tu nombre y apellido.";
  else if (charCount(contactName) > NAME_MAX) errors.contactName = `Máximo ${NAME_MAX} caracteres.`;

  const contactPhone = normalizePhone(draft.contactPhone);
  if (!contactPhone) {
    errors.contactPhone = "Escribí un teléfono con código de área, por ejemplo 342 512-3456.";
  }

  // Obligatorio (desde el 18/12): por ahí van la confirmación y el aviso si se cancela la salida.
  const email = normalizeEmail(draft.contactEmail);
  if (email === null) errors.contactEmail = "Escribí tu email: por ahí te mandamos la confirmación.";
  else if (email === "invalid") errors.contactEmail = "Revisá el email.";

  const count = draft.participants.length;
  if (count === 0) errors.participants = "Sumá al menos una persona.";
  else if (count > ctx.maxParticipants) {
    errors.participants =
      ctx.maxParticipants === 1
        ? "Queda 1 lugar para esta salida."
        : `Podés reservar hasta ${ctx.maxParticipants} lugares.`;
  }

  const fareIds = new Set(ctx.fares.map((f) => f.id));
  const participants: BookingData["participants"] = [];
  const minors = new Set<number>();
  const seenDni = new Map<string, number>();

  draft.participants.forEach((p, i) => {
    const key = (field: string) => `participants.${i}.${field}`;

    if (!fareIds.has(p.fareId)) errors[key("fareId")] = "Elegí una tarifa.";

    const fullName = cleanLine(p.fullName);
    if (fullName === "") errors[key("fullName")] = "Escribí nombre y apellido.";
    else if (charCount(fullName) > NAME_MAX) errors[key("fullName")] = `Máximo ${NAME_MAX} caracteres.`;

    const dni = normalizeDni(p.dni);
    if (!dni) errors[key("dni")] = "El DNI tiene que tener 7 u 8 números.";
    else if (seenDni.has(dni)) errors[key("dni")] = `Este DNI ya está en la persona ${seenDni.get(dni)! + 1}.`;
    else seenDni.set(dni, i);

    const birth = parseBirthDate(p.birthDate);
    if (!birth || birth <= "1900-01-01" || birth > ctx.today) {
      errors[key("birthDate")] = "Escribí la fecha de nacimiento como dd/mm/aaaa.";
    } else if (isMinorOn(birth, ctx.outingDate)) {
      minors.add(i);
    }

    const notes = cleanText(p.notes);
    if (charCount(notes) > NOTES_MAX) errors[key("notes")] = `Máximo ${NOTES_MAX} caracteres.`;

    participants.push({ full_name: fullName, dni: dni ?? "", fare_id: p.fareId, birth_date: birth ?? "", notes });
  });

  let guardianDni: string | null = null;
  if (minors.size > 0) {
    const g = draft.guardian;
    if (g.kind === "participant") {
      const chosen = participants[g.index];
      if (!chosen || minors.has(g.index)) {
        errors.guardian = "El adulto responsable tiene que ser mayor de 18 el día de la salida.";
      } else if (!chosen.dni || !chosen.birth_date) {
        errors.guardian = "Completá el DNI y la fecha de nacimiento del adulto responsable.";
      } else {
        guardianDni = chosen.dni;
      }
    } else if (g.kind === "other") {
      const dni = normalizeDni(g.dni);
      if (!dni) errors.guardian = "El DNI del adulto responsable tiene que tener 7 u 8 números.";
      else if ([...minors].some((i) => participants[i].dni === dni)) {
        errors.guardian = "El adulto responsable tiene que ser mayor de 18 el día de la salida.";
      } else guardianDni = dni;
    } else {
      errors.guardian = "Como va un menor, elegí quién es el adulto responsable.";
    }
  }

  if (!draft.consent) errors.consent = "Para reservar tenés que aceptar el uso de los datos.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: { contactName, contactPhone: contactPhone!, contactEmail: email as string, participants, guardianDni },
  };
}

const str = (v: unknown, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Lo que manda el navegador (JSON) → BookingDraft con tipos seguros. No valida reglas: eso es
 * parseBooking. Corta textos absurdamente largos y como mucho toma MAX_PARTICIPANTS + 1 personas
 * (una de más, para que parseBooking avise que se pasó).
 */
export function draftFromUnknown(input: unknown): BookingDraft {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const people = Array.isArray(o.participants) ? o.participants.slice(0, MAX_PARTICIPANTS + 1) : [];
  const g = (o.guardian && typeof o.guardian === "object" ? o.guardian : {}) as Record<string, unknown>;
  const guardian: GuardianChoice =
    g.kind === "participant" && Number.isInteger(g.index) && (g.index as number) >= 0
      ? { kind: "participant", index: g.index as number }
      : g.kind === "other"
        ? { kind: "other", dni: str(g.dni, 40) }
        : { kind: "none" };

  return {
    contactName: str(o.contactName),
    contactPhone: str(o.contactPhone, 40),
    contactEmail: str(o.contactEmail, 400),
    participants: people.map((raw) => {
      const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return {
        fareId: str(p.fareId, 40),
        fullName: str(p.fullName),
        dni: str(p.dni, 40),
        birthDate: str(p.birthDate, 40),
        notes: str(p.notes),
      };
    }),
    guardian,
    consent: o.consent === true,
  };
}

/** Índices de participantes que son menores el día de la salida (con la fecha ya bien escrita). */
export function minorIndexes(participants: ParticipantDraft[], outingDate: string): number[] {
  return participants.flatMap((p, i) => {
    const birth = parseBirthDate(p.birthDate);
    return birth && isMinorOn(birth, outingDate) ? [i] : [];
  });
}
