// Resumen de una reserva para quien la hizo (página /reserva/[id]). Viene de booking_summary().

export type BookingStatus = "pending" | "confirmed" | "rejected" | "cancelled";

export type BookingSummary = {
  bookingId: string;
  status: BookingStatus;
  totalAmount: number;
  contactName: string;
  receiptUploaded: boolean;
  rejectionReason: string | null;
  outing: {
    id: string;
    startsAt: string;
    cancelled: boolean;
    proposalId: string;
    title: string;
    meetingPoint: string;
  };
  participants: { fullName: string; fareName: string }[];
};

const STATUSES: readonly string[] = ["pending", "confirmed", "rejected", "cancelled"];

const str = (v: unknown) => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Convierte lo que devuelve la base. null si no hay reserva (o el código no coincide) o si vino roto. */
export function parseBookingSummary(raw: unknown): BookingSummary | null {
  if (!isObject(raw) || !isObject(raw.outing) || !Array.isArray(raw.participants)) return null;
  const status = str(raw.status);
  if (!STATUSES.includes(status) || typeof raw.total_amount !== "number") return null;
  const o = raw.outing;
  return {
    bookingId: str(raw.booking_id),
    status: status as BookingStatus,
    totalAmount: raw.total_amount,
    contactName: str(raw.contact_name),
    receiptUploaded: raw.receipt_uploaded === true,
    rejectionReason: str(raw.rejection_reason) || null,
    outing: {
      id: str(o.id),
      startsAt: str(o.starts_at),
      cancelled: o.status === "cancelled",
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

/** Estado para mostrar: etiqueta, tono y qué sigue. */
export function bookingStatusView(s: Pick<BookingSummary, "status" | "totalAmount" | "receiptUploaded">): {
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
    case "pending":
      if (s.totalAmount === 0) {
        return {
          label: "Pendiente",
          tone: "wait",
          next: "Esta reserva no se paga. Tu lugar queda confirmado cuando el Chimi apruebe tu inscripción.",
        };
      }
      if (s.receiptUploaded) {
        return {
          label: "Comprobante en revisión",
          tone: "wait",
          next: "Recibimos tu comprobante. Te confirmamos por WhatsApp.",
        };
      }
      return {
        label: "Pendiente de pago",
        tone: "wait",
        next: "Tu lugar queda confirmado cuando verifiquemos tu transferencia.",
      };
  }
}
