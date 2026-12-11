// Bandeja de reservas del admin (fase 4, paso 5). Lógica pura: agrupa y ordena lo que devuelve
// la base, y dice qué hay que hacer con cada reserva. Se testea aparte.
import type { BookingStatus } from "./booking-summary";

export type AdminPayment = {
  status: string;
  amount: number;
  currency: string;
};

/** Una reserva como la lee la bandeja (sin datos sensibles: esos van en la ficha). */
export type InboxBooking = {
  id: string;
  status: BookingStatus;
  totalAmount: number;
  createdAt: string;
  contactName: string;
  people: number;
  outing: { id: string; startsAt: string; status: string; title: string };
  payments: AdminPayment[];
};

export type InboxGroup = "review" | "free" | "unpaid" | "confirmed" | "other";

export type InboxItem = InboxBooking & {
  group: InboxGroup;
  /** Qué tiene que hacer el admin (solo en "review"). */
  todo: string | null;
};

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  rejected: "Rechazada",
  cancelled: "Cancelada",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  pending: "Iniciado, sin terminar",
  approved: "Aprobado",
  authorized: "Autorizado",
  in_process: "En revisión",
  in_mediation: "En reclamo",
  rejected: "Rechazado",
  cancelled: "Cancelado",
  refunded: "Devuelto",
  charged_back: "Contracargo",
};

/** Largo máximo de las notas internas (igual que la base). */
export const NOTES_MAX = 2000;

const REFUND ="Devolvé el dinero desde Mercado Pago.";

/**
 * Qué tiene que hacer el admin con una reserva (plata en juego o salida cancelada), o null si
 * no hay nada pendiente.
 */
export function bookingTodo(b: Pick<InboxBooking, "status" | "totalAmount" | "outing" | "payments">): string | null {
  const approved = b.payments.filter((p) => p.status === "approved");
  if (b.payments.some((p) => p.status === "in_mediation" || p.status === "charged_back")) {
    return "Mercado Pago abrió un reclamo o un contracargo: revisalo en Mercado Pago.";
  }

  // Cancelar una salida no cancela sus reservas: quedan acá hasta que el admin las cancele.
  const active = b.status === "pending" || b.status === "confirmed";
  if (active && (b.outing.status === "cancelled" || b.outing.status === "draft")) {
    return approved.length
      ? `La salida está cancelada. Cancelá la reserva y devolvé el dinero desde Mercado Pago.`
      : "La salida está cancelada. Cancelá la reserva y avisale a quien reservó.";
  }
  if (approved.length === 0) return null;

  if (b.status === "pending") {
    if (approved.some((p) => p.currency !== "ARS" || p.amount !== b.totalAmount)) {
      return "Pagó un monto distinto del total: revisá el pago antes de aprobarla.";
    }
    return "Pagó, pero no había lugar. Aprobala si se libera un lugar, o cancelala y devolvé el dinero.";
  }
  if (b.status === "rejected" || b.status === "cancelled") {
    return `Pagó y la reserva está ${b.status === "rejected" ? "rechazada" : "cancelada"}. ${REFUND}`;
  }
  if (approved.length > 1) return `Pagó ${approved.length} veces. Devolvé los pagos de más desde Mercado Pago.`;
  return null;
}

export function classify(b: InboxBooking, now: Date): InboxItem {
  const todo = bookingTodo(b);
  if (todo) return { ...b, group: "review", todo };

  const upcoming = new Date(b.outing.startsAt).getTime() > now.getTime();
  let group: InboxGroup = "other";
  if (upcoming && b.status === "pending") group = b.totalAmount === 0 ? "free" : "unpaid";
  else if (upcoming && b.status === "confirmed") group = "confirmed";
  return { ...b, group, todo: null };
}

const byCreated = (a: InboxBooking, b: InboxBooking) => a.createdAt.localeCompare(b.createdAt);
const byOuting = (a: InboxBooking, b: InboxBooking) =>
  a.outing.startsAt.localeCompare(b.outing.startsAt) || byCreated(a, b);

/**
 * Bandeja: primero lo que hay que resolver (plata en juego o salida cancelada), después las sin cargo para aprobar (por
 * llegada), las pendientes de pago y las confirmadas (por fecha de la salida). Las de salidas
 * pasadas, rechazadas o canceladas sin nada pendiente no se listan.
 */
export function buildInbox(bookings: InboxBooking[], now: Date) {
  const items = bookings.map((b) => classify(b, now));
  const pick = (g: InboxGroup) => items.filter((i) => i.group === g);
  return {
    review: pick("review").sort(byCreated),
    free: pick("free").sort(byCreated),
    unpaid: pick("unpaid").sort(byOuting),
    confirmed: pick("confirmed").sort(byOuting),
  };
}

export type Inbox = ReturnType<typeof buildInbox>;
