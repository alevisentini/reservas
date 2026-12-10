// Validación del formulario de salida (fecha, hora, cupo y tarifas). Lógica pura, testeada aparte.
// Argentina usa UTC−3 todo el año (sin horario de verano), por eso el desplazamiento es fijo.

const AR_OFFSET = "-03:00";
const AR_TZ = "America/Argentina/Buenos_Aires";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_FARES = 20;
export const MAX_FARE_PRICE = 10_000_000;
export const MAX_CAPACITY = 10_000;

export type FareInput = { id?: string; name: string; price: number };
export type OutingData = { startsAt: string; capacity: number; fares: FareInput[] };

/** Tarifa tal como la edita el formulario (precio como texto). */
export type FareDraft = { id?: string; name: string; price: string };

export type OutingErrors = {
  date?: string;
  time?: string;
  capacity?: string;
  fares?: string;
  fareRows?: Record<number, { name?: string; price?: string }>;
};

/**
 * "4.500", "$ 4500" o "4500" → 4500. El punto solo vale como separador de miles
 * (grupos de 3): "4.5" o "4500.50" devuelven null en vez de convertirse en otro número.
 */
export function parsePrice(text: string): number | null {
  const clean = text.replace(/[$\s]/g, "");
  if (!/^\d+$/.test(clean) && !/^\d{1,3}(\.\d{3})+$/.test(clean)) return null;
  const n = Number(clean.replace(/\./g, ""));
  return Number.isSafeInteger(n) ? n : null;
}

/** Fecha (AAAA-MM-DD) y hora (HH:MM) de Argentina → instante ISO con desplazamiento −03:00. */
export function toArgentinaInstant(date: string, time: string): string | null {
  const d = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = time.match(/^(\d{2}):(\d{2})$/);
  if (!d || !t) return null;
  const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [hh, mm] = [Number(t[1]), Number(t[2])];
  const check = new Date(Date.UTC(y, m - 1, day));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) {
    return null;
  }
  if (hh > 23 || mm > 59) return null;
  return `${d[0]}T${t[0]}:00${AR_OFFSET}`;
}

/** Instante → fecha y hora de Argentina para los campos del formulario. */
export function toArgentinaFields(iso: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: AR_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function parseOutingForm(input: {
  date: unknown;
  time: unknown;
  capacity: unknown;
  fares: unknown;
  /** Instante actual: la fecha tiene que ser posterior. */
  now: number;
}): { ok: true; data: OutingData } | { ok: false; errors: OutingErrors } {
  const errors: OutingErrors = {};
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const date = str(input.date);
  const time = str(input.time);
  if (!date) errors.date = "Elegí la fecha.";
  if (!time) errors.time = "Elegí la hora.";
  const startsAt = date && time ? toArgentinaInstant(date, time) : null;
  if (date && time && !startsAt) errors.date = "Fecha u hora inválida.";
  else if (startsAt && new Date(startsAt).getTime() <= input.now) {
    errors.date = "Esa fecha ya pasó: elegí una fecha futura.";
  }

  const capacityText = str(input.capacity);
  const capacity = /^\d+$/.test(capacityText) ? Number(capacityText) : NaN;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
    errors.capacity = `Poné un cupo entre 1 y ${MAX_CAPACITY.toLocaleString("es-AR")}.`;
  }

  let rawFares: unknown;
  try {
    rawFares = JSON.parse(str(input.fares) || "[]");
  } catch {
    rawFares = null;
  }
  const fares: FareInput[] = [];
  if (!Array.isArray(rawFares)) {
    errors.fares = "Tarifas inválidas. Recargá la página y probá de nuevo.";
  } else if (rawFares.length > MAX_FARES) {
    errors.fares = `Podés cargar hasta ${MAX_FARES} tarifas.`;
  } else {
    const rows: NonNullable<OutingErrors["fareRows"]> = {};
    rawFares.forEach((raw: unknown, i) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const name = str(r.name).replace(/\s+/g, " ");
      const price = parsePrice(str(r.price));
      const id = typeof r.id === "string" && UUID_RE.test(r.id) ? r.id : undefined;
      const row: { name?: string; price?: string } = {};
      if (!name) row.name = "Poné un nombre.";
      else if ([...name].length > 60) row.name = "Máximo 60 caracteres.";
      if (price === null) row.price = "Poné un precio en pesos enteros, como 4500 o 4.500 (0 si es gratuita).";
      else if (price > MAX_FARE_PRICE) row.price = "Precio demasiado alto.";
      if (row.name || row.price) rows[i] = row;
      else fares.push({ ...(id ? { id } : {}), name, price: price! });
    });
    if (Object.keys(rows).length) errors.fareRows = rows;
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { startsAt: startsAt!, capacity, fares } };
}
