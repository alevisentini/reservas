// Estados de una salida y qué cambios de estado puede hacer el admin desde la lista.
// Lógica pura (sin servidor): la usan la pantalla y la Server Action, y se testea aparte.

export const OUTING_STATUSES = ["draft", "published", "closed", "cancelled"] as const;
export type OutingStatus = (typeof OUTING_STATUSES)[number];

export const OUTING_STATUS_LABEL: Record<OutingStatus, string> = {
  draft: "Borrador",
  published: "Publicada",
  closed: "Cerrada",
  cancelled: "Cancelada",
};

export type StatusAction = { to: OutingStatus; label: string };

/**
 * Acciones disponibles según el estado actual.
 * - Borrador → Publicar. Publicada → Cerrar (no toma reservas nuevas). Cerrada → Reabrir.
 * - Cancelar desde cualquier estado salvo cancelada. Cancelada es final: para reprogramar, se duplica.
 * - Una salida que ya pasó no se publica ni se reabre.
 * - Sin tarifas no se publica ni se reabre: nadie podría reservar.
 */
export function statusActions(
  status: OutingStatus,
  isPast: boolean,
  hasFares: boolean,
): StatusAction[] {
  const canPublish = !isPast && hasFares;
  const actions: StatusAction[] = [];
  if (status === "draft" && canPublish) actions.push({ to: "published", label: "Publicar" });
  if (status === "published") actions.push({ to: "closed", label: "Cerrar" });
  if (status === "closed" && canPublish) actions.push({ to: "published", label: "Reabrir" });
  if (status !== "cancelled") actions.push({ to: "cancelled", label: "Cancelar" });
  return actions;
}

export function canTransition(
  from: OutingStatus,
  to: OutingStatus,
  isPast: boolean,
  hasFares: boolean,
): boolean {
  return statusActions(from, isPast, hasFares).some((a) => a.to === to);
}

/** ¿La salida ya empezó? Usar en el servidor después de requireAdmin (que ya llamó a io()). */
export function hasStarted(startsAt: string, now: number = Date.now()): boolean {
  return new Date(startsAt).getTime() < now;
}

export function isOutingStatus(value: unknown): value is OutingStatus {
  return typeof value === "string" && (OUTING_STATUSES as readonly string[]).includes(value);
}
