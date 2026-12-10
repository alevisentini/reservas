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

/** "sáb 20/3 · 21:00" */
export function formatOutingDate(iso: string): string {
  const parts = Object.fromEntries(
    outingDateParts.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  const weekday = String(parts.weekday).replace(".", "");
  return `${weekday} ${parts.day}/${parts.month} · ${parts.hour}:${parts.minute}`;
}
