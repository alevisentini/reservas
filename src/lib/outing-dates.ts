// Fechas para duplicar una salida: generar "todos los sábados del mes" y validar la lista.
// Lógica pura (sin servidor): la usan el formulario y la Server Action, y se testea aparte.

import { toArgentinaFields, toArgentinaInstant } from "./outing-form";

/** Instante actual y fecha de hoy en Argentina. Usar en el servidor después de requireAdmin. */
export function argentinaNow(now: number = Date.now()): { now: number; today: string } {
  return { now, today: toArgentinaFields(new Date(now).toISOString()).date };
}

/** Igual que el límite de la función duplicate_outing en la base. */
export const MAX_DUPLICATES = 60;
/** Rango máximo entre "desde" y "hasta" al generar fechas. */
export const MAX_RANGE_DAYS = 366;

/** 0 = domingo … 6 = sábado (como Date.getUTCDay). */
export const WEEKDAY_LABELS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"] as const;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** "AAAA-MM-DD" → milisegundos UTC de ese día, o null si la fecha no existe. */
function dayValue(date: string): number | null {
  const m = date.match(DATE_RE);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const check = new Date(t);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return t;
}

/** Día de la semana de una fecha "AAAA-MM-DD" (0 = domingo), o null si no es válida. */
export function weekdayOf(date: string): number | null {
  const t = dayValue(date);
  return t === null ? null : new Date(t).getUTCDay();
}

/** Último día del mes de una fecha "AAAA-MM-DD". */
export function endOfMonth(date: string): string | null {
  const t = dayValue(date);
  if (t === null) return null;
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

/**
 * Fechas entre "desde" y "hasta" (inclusive) que caen en los días de la semana elegidos.
 * No limita la cantidad: eso lo valida parseDuplicateDates.
 */
export function generateDates(input: {
  from: string;
  to: string;
  weekdays: number[];
}): { ok: true; dates: string[] } | { ok: false; error: string } {
  const from = dayValue(input.from);
  const to = dayValue(input.to);
  if (from === null || to === null) return { ok: false, error: "Elegí desde y hasta qué fecha." };
  if (to < from) return { ok: false, error: "La fecha final es anterior a la inicial." };
  if ((to - from) / DAY_MS > MAX_RANGE_DAYS) {
    return { ok: false, error: "El rango no puede pasar de un año." };
  }
  const days = new Set(input.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  if (days.size === 0) return { ok: false, error: "Elegí al menos un día de la semana." };

  const dates: string[] = [];
  for (let t = from; t <= to; t += DAY_MS) {
    if (days.has(new Date(t).getUTCDay())) dates.push(new Date(t).toISOString().slice(0, 10));
  }
  return { ok: true, dates };
}

/**
 * Valida lo que manda el formulario de duplicar: fechas (JSON de "AAAA-MM-DD") y una hora.
 * Devuelve los instantes en hora de Argentina, ordenados. Ninguno puede haber pasado.
 */
export function parseDuplicateDates(input: {
  dates: unknown;
  time: unknown;
  now: number;
}): { ok: true; startsAt: string[] } | { ok: false; error: string } {
  const time = typeof input.time === "string" ? input.time.trim() : "";
  if (!time) return { ok: false, error: "Elegí la hora." };

  let raw: unknown;
  try {
    raw = JSON.parse(typeof input.dates === "string" ? input.dates : "");
  } catch {
    raw = null;
  }
  if (!Array.isArray(raw) || raw.some((d) => typeof d !== "string")) {
    return { ok: false, error: "Fechas inválidas. Recargá la página y probá de nuevo." };
  }
  const dates = raw as string[];
  if (dates.length === 0) return { ok: false, error: "Elegí al menos una fecha." };
  if (dates.length > MAX_DUPLICATES) {
    return { ok: false, error: `Podés crear hasta ${MAX_DUPLICATES} salidas por vez.` };
  }
  if (new Set(dates).size !== dates.length) return { ok: false, error: "Hay fechas repetidas." };

  const startsAt: string[] = [];
  for (const date of dates) {
    const instant = toArgentinaInstant(date, time);
    if (!instant) return { ok: false, error: "Fecha u hora inválida." };
    if (new Date(instant).getTime() <= input.now) {
      return { ok: false, error: "Hay fechas que ya pasaron: sacalas de la lista." };
    }
    startsAt.push(instant);
  }
  startsAt.sort();
  return { ok: true, startsAt };
}
