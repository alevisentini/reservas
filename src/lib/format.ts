// Formatos argentinos: fechas día/mes en hora de Argentina (UTC−3), importes en pesos.

const AR_TZ = "America/Argentina/Buenos_Aires";

const outingDateParts = new Intl.DateTimeFormat("es-AR", {
  timeZone: AR_TZ,
  weekday: "short",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dayMonthParts = new Intl.DateTimeFormat("es-AR", {
  timeZone: AR_TZ,
  day: "numeric",
  month: "short",
});

const pesos = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });

/** "$4.500". Un precio de $0 nunca se muestra como "$0": se muestra "Gratuita". */
export function formatPrice(pesosAmount: number): string {
  if (pesosAmount === 0) return "Gratuita";
  return `$${pesos.format(pesosAmount)}`;
}

/** "sáb 20/3 · 21:00" */
export function formatOutingDate(iso: string): string {
  const parts = Object.fromEntries(
    outingDateParts.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  const weekday = String(parts.weekday).replace(".", "");
  return `${weekday} ${parts.day}/${parts.month} · ${parts.hour}:${parts.minute}`;
}

/** Día y mes corto para el óvalo de fecha de las tarjetas: { day: "20", month: "mar" }. */
export function formatDayMonth(iso: string): { day: string; month: string } {
  const parts = Object.fromEntries(
    dayMonthParts.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return { day: String(parts.day), month: String(parts.month).replace(".", "") };
}
