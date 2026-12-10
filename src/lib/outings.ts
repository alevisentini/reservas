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
 */
export function statusActions(status: OutingStatus, isPast: boolean): StatusAction[] {
  const actions: StatusAction[] = [];
  if (status === "draft" && !isPast) actions.push({ to: "published", label: "Publicar" });
  if (status === "published") actions.push({ to: "closed", label: "Cerrar" });
  if (status === "closed" && !isPast) actions.push({ to: "published", label: "Reabrir" });
  if (status !== "cancelled") actions.push({ to: "cancelled", label: "Cancelar" });
  return actions;
}

export function canTransition(from: OutingStatus, to: OutingStatus, isPast: boolean): boolean {
  return statusActions(from, isPast).some((a) => a.to === to);
}

export function isOutingStatus(value: unknown): value is OutingStatus {
  return typeof value === "string" && (OUTING_STATUSES as readonly string[]).includes(value);
}
