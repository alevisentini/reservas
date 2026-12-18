// Resumen de una reserva para quien la hizo (página /reserva/[id]). Viene de booking_summary().

export type BookingStatus = "pending" | "confirmed" | "rejected" | "cancelled";

/** Motivo por el que una reserva no se puede pagar ahora (payment_block en la base). */
export type PayBlock =
  | "not_pending"
  | "free"
  | "paid"
  | "in_review"
  | "closed"
  | "outing_unavailable"
  | "started"
  | "no_place";

export type BookingSummary = {
  bookingId: string;
  status: BookingStatus;
  totalAmount: number;
  contactName: string;
  /** El pago que define cómo sigue (uno aprobado si hay; si no, el último). */
  payment: { status: string; statusDetail: string } | null;
  /** null = se puede pagar ahora. */
  payBlock: PayBlock | null;
  rejectionReason: string | null;
  /** Política de cancelación que aceptó al reservar ("" en reservas anteriores a la política). */
  cancellationPolicy: string;
  outing: {
    id: string;
    startsAt: string;
    cancelled: boolean;
    /** Motivo que escribió el admin al cancelar la salida ("" si no escribió o no está cancelada). */
    cancellationReason: string;
    proposalId: string;
    title: string;
    meetingPoint: string;
  };
  participants: { fullName: string; fareName: string }[];
};

const STATUSES: readonly string[] = ["pending", "confirmed", "rejected", "cancelled"];
const PAY_BLOCKS: readonly string[] = [
  "not_pending",
  "free",
  "paid",
  "in_review",
  "closed",
  "outing_unavailable",
  "started",
  "no_place",
];

const str = (v: unknown) => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Convierte lo que devuelve la base. null si no hay reserva (o el código no coincide) o si vino roto. */
export function parseBookingSummary(raw: unknown): BookingSummary | null {
  if (!isObject(raw) || !isObject(raw.outing) || !Array.isArray(raw.participants)) return null;
  const status = str(raw.status);
  if (!STATUSES.includes(status) || typeof raw.total_amount !== "number") return null;
  const o = raw.outing;
  // Un bloqueo desconocido no habilita el pago: se trata como "no se puede".
  const block = raw.pay_block === null || raw.pay_block === undefined ? null : str(raw.pay_block);
  return {
    bookingId: str(raw.booking_id),
    status: status as BookingStatus,
    totalAmount: raw.total_amount,
    contactName: str(raw.contact_name),
    payment: isObject(raw.payment)
      ? { status: str(raw.payment.status), statusDetail: str(raw.payment.status_detail) }
      : null,
    payBlock: block === null ? null : PAY_BLOCKS.includes(block) ? (block as PayBlock) : "not_pending",
    rejectionReason: str(raw.rejection_reason) || null,
    cancellationPolicy: str(raw.cancellation_policy),
    outing: {
      id: str(o.id),
      startsAt: str(o.starts_at),
      cancelled: o.status === "cancelled",
      cancellationReason: o.status === "cancelled" ? str(o.cancellation_reason).trim() : "",
      proposalId: str(o.proposal_id),
      title: str(o.title),
      meetingPoint: str(o.meeting_point),
    },
    participants: raw.participants
      .filter(isObject)
      .map((p) => ({ fullName: str(p.full_name), fareName: str(p.fare_name) })),
  };
}

export type StatusTone = "wait" | "ok" | "bad";

// Los mismos que bloquean un pago nuevo en payment_block. "pending" (pago iniciado y no
// terminado) no bloquea: se puede volver a intentar.
const IN_REVIEW = ["in_process", "authorized", "in_mediation"];
const FAILED = ["rejected", "cancelled"];

/** Estado para mostrar: etiqueta, tono y qué sigue. */
export function bookingStatusView(s: Pick<BookingSummary, "status" | "totalAmount" | "payment">): {
  label: string;
  tone: StatusTone;
  next: string;
} {
  switch (s.status) {
    case "confirmed":
      return { label: "Confirmada", tone: "ok", next: "Tu lugar está confirmado. ¡Nos vemos en la salida!" };
    case "rejected":
      return { label: "Rechazada", tone: "bad", next: "No pudimos confirmar esta reserva." };
    case "cancelled":
      return { label: "Cancelada", tone: "bad", next: "Esta reserva está cancelada." };
    case "pending": {
      if (s.totalAmount === 0) {
        return {
          label: "Pendiente",
          tone: "wait",
          next: "Esta reserva no se paga. Tu lugar queda confirmado cuando el Chimi apruebe tu inscripción.",
        };
      }
      const payment = s.payment?.status;
      if (payment === "approved") {
        // Pagada pero no confirmada: sin lugar, salida cancelada u otro monto. La resuelve el Chimi.
        return {
          label: "Pago recibido",
          tone: "wait",
          next: "Recibimos tu pago, pero el Chimi tiene que revisar tu reserva antes de confirmarla. Se va a comunicar con vos.",
        };
      }
      if (payment && IN_REVIEW.includes(payment)) {
        return {
          label: "Pago en revisión",
          tone: "wait",
          next: "Mercado Pago está revisando tu pago. Cuando se acredite, tu lugar queda confirmado.",
        };
      }
      if (payment && FAILED.includes(payment)) {
        return {
          label: "Pago rechazado",
          tone: "bad",
          next: "Mercado Pago no aprobó el pago. Podés intentar de nuevo, con otro medio si hace falta.",
        };
      }
      return {
        label: "Pendiente de pago",
        tone: "wait",
        next: "Pagá con Mercado Pago para confirmar tu lugar. Queda confirmado cuando se acredite el pago.",
      };
    }
  }
}

/** Por qué no aparece el botón de pago, cuando hay que explicarlo. null si no hace falta. */
export function payBlockMessage(block: PayBlock | null): string | null {
  switch (block) {
    case "no_place":
      return "Ya no quedan lugares para todos los de esta reserva, así que no se puede pagar. Escribile al Chimi.";
    case "started":
      return "La salida ya empezó: esta reserva ya no se puede pagar.";
    case "outing_unavailable":
      return "Esta salida ya no está disponible, así que no se puede pagar.";
    case "closed":
      return "Por ahora no se pueden hacer pagos. Probá de nuevo más tarde.";
    default:
      return null;
  }
}
