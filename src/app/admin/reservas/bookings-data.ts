import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InboxBooking } from "@/lib/admin-bookings";
import type { BookingStatus } from "@/lib/booking-summary";
import { fetchAll } from "@/lib/fetch-all";

type InboxRow = {
  id: string;
  status: BookingStatus;
  total_amount: number;
  created_at: string;
  contact_name: string;
  outing: { id: string; starts_at: string; status: string; proposal: { title: string } | null } | null;
  participants: { count: number }[];
  payments: { status: string; amount: number | string; currency: string; created_at: string }[];
};

const toPayment = (p: InboxRow["payments"][number]) => ({
  status: p.status,
  amount: Number(p.amount),
  currency: p.currency,
});

const INBOX_SELECT =
  "id, status, total_amount, created_at, contact_name, " +
  "outing:outings(id, starts_at, status, proposal:proposals(title)), " +
  "participants(count), payments(status, amount, currency, created_at)";

/** Todas las reservas con lo justo para la bandeja (sin DNI, teléfonos ni aclaraciones). Null si falla. */
export async function loadInboxBookings(supabase: SupabaseClient): Promise<InboxBooking[] | null> {
  const { data, error } = await fetchAll<InboxRow>((from, to) =>
    supabase
      .from("bookings")
      .select(INBOX_SELECT)
      .order("created_at")
      .order("id")
      .range(from, to)
      .returns<InboxRow[]>(),
  );
  if (error) return null;
  return data.map(toInboxBooking);
}

/**
 * Reservas cuyo id empieza con `code` (8 caracteres hexadecimales en minúsculas, ver
 * parseBookingCode): el rango de ids entre code-0000… y code-ffff…. Null si falla.
 */
export async function loadBookingsByCode(supabase: SupabaseClient, code: string): Promise<InboxBooking[] | null> {
  if (!/^[0-9a-f]{8}$/.test(code)) return [];
  const { data, error } = await supabase
    .from("bookings")
    .select(INBOX_SELECT)
    .gte("id", `${code}-0000-0000-0000-000000000000`)
    .lte("id", `${code}-ffff-ffff-ffff-ffffffffffff`)
    .order("created_at")
    .limit(50)
    .returns<InboxRow[]>();
  if (error) return null;
  return data.map(toInboxBooking);
}

function toInboxBooking(r: InboxRow): InboxBooking {
  return {
    id: r.id,
    status: r.status,
    totalAmount: r.total_amount,
    createdAt: r.created_at,
    contactName: r.contact_name,
    people: r.participants[0]?.count ?? 0,
    outing: {
      id: r.outing?.id ?? "",
      startsAt: r.outing?.starts_at ?? r.created_at,
      status: r.outing?.status ?? "cancelled",
      title: r.outing?.proposal?.title ?? "Propuesta",
    },
    // En orden de llegada: la bandeja muestra el último (PostgREST no ordena los embebidos).
    payments: [...r.payments].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toPayment),
  };
}

export type BookingDetail = InboxBooking & {
  contactPhone: string;
  contactEmail: string | null;
  guardianDni: string | null;
  rejectionReason: string | null;
  adminNotes: string | null;
  confirmedAt: string | null;
  /** Cómo se confirmó: el pago, el admin o sola al reservar (sin cargo). null si no está confirmada. */
  confirmedHow: "payment" | "admin" | "auto" | null;
  participants: {
    id: string;
    fullName: string;
    dni: string;
    birthDate: string;
    notes: string | null;
    fare: string;
    price: number;
  }[];
  paymentList: {
    mpPaymentId: string;
    status: string;
    statusDetail: string | null;
    amount: number;
    currency: string;
    method: string | null;
    approvedAt: string | null;
    createdAt: string;
  }[];
  /** Mail de confirmación: null si todavía no se intentó mandar. */
  confirmationEmail: { status: "sending" | "sent" | "failed"; sentAt: string | null; updatedAt: string } | null;
  /** Aviso de cancelación de la salida: null si todavía no se intentó mandar. */
  cancellationEmail: { status: "sending" | "sent" | "failed"; sentAt: string | null; updatedAt: string } | null;
};

type DetailRow = Omit<InboxRow, "participants" | "payments"> & {
  contact_phone: string;
  contact_email: string | null;
  guardian_dni: string | null;
  rejection_reason: string | null;
  admin_notes: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  participants: {
    id: string;
    full_name: string;
    dni: string;
    birth_date: string;
    notes: string | null;
    position: number;
    fare: { name: string; price: number } | null;
  }[];
  payments: {
    mp_payment_id: string;
    status: string;
    status_detail: string | null;
    amount: number | string;
    currency: string;
    payment_method: string | null;
    approved_at: string | null;
    created_at: string;
  }[];
  // Uno a uno (la clave es booking_id): PostgREST lo devuelve como objeto o null.
  confirmation_email: { status: "sending" | "sent" | "failed"; sent_at: string | null; updated_at: string } | null;
  cancellation_email: { status: "sending" | "sent" | "failed"; sent_at: string | null; updated_at: string } | null;
};

/** Ficha completa de una reserva, con datos sensibles (solo admin). "missing" si no existe, null si falla. */
export async function loadBookingDetail(
  supabase: SupabaseClient,
  id: string,
): Promise<BookingDetail | "missing" | null> {
  const { data, error } = await supabase
    .from("bookings")
    .select(
      "id, status, total_amount, created_at, contact_name, contact_phone, contact_email, guardian_dni, " +
        "rejection_reason, admin_notes, confirmed_at, confirmed_by, " +
        "outing:outings(id, starts_at, status, proposal:proposals(title)), " +
        "participants(id, full_name, dni, birth_date, notes, position, fare:fares(name, price)), " +
        "payments(mp_payment_id, status, status_detail, amount, currency, payment_method, approved_at, created_at), " +
        "confirmation_email:confirmation_emails(status, sent_at, updated_at), " +
        "cancellation_email:cancellation_emails(status, sent_at, updated_at)",
    )
    .eq("id", id)
    .maybeSingle<DetailRow>();
  if (error) return null;
  if (!data) return "missing";

  const participants = [...data.participants]
    .sort((a, b) => a.position - b.position)
    .map((p) => ({
      id: p.id,
      fullName: p.full_name,
      dni: p.dni,
      birthDate: p.birth_date,
      notes: p.notes,
      fare: p.fare?.name ?? "Tarifa",
      price: Number(p.fare?.price ?? 0),
    }));
  const paymentList = [...data.payments]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((p) => ({
      mpPaymentId: p.mp_payment_id,
      status: p.status,
      statusDetail: p.status_detail,
      amount: Number(p.amount),
      currency: p.currency,
      method: p.payment_method,
      approvedAt: p.approved_at,
      createdAt: p.created_at,
    }));

  return {
    id: data.id,
    status: data.status,
    totalAmount: data.total_amount,
    createdAt: data.created_at,
    contactName: data.contact_name,
    people: participants.length,
    outing: {
      id: data.outing?.id ?? "",
      startsAt: data.outing?.starts_at ?? data.created_at,
      status: data.outing?.status ?? "cancelled",
      title: data.outing?.proposal?.title ?? "Propuesta",
    },
    payments: paymentList.map((p) => ({ status: p.status, amount: p.amount, currency: p.currency })),
    contactPhone: data.contact_phone,
    contactEmail: data.contact_email,
    guardianDni: data.guardian_dni,
    rejectionReason: data.rejection_reason,
    adminNotes: data.admin_notes,
    confirmedAt: data.confirmed_at,
    confirmedHow:
      data.status !== "confirmed" ? null : data.confirmed_by ? "admin" : data.total_amount === 0 ? "auto" : "payment",
    participants,
    paymentList,
    confirmationEmail: data.confirmation_email
      ? {
          status: data.confirmation_email.status,
          sentAt: data.confirmation_email.sent_at,
          updatedAt: data.confirmation_email.updated_at,
        }
      : null,
    cancellationEmail: data.cancellation_email
      ? {
          status: data.cancellation_email.status,
          sentAt: data.cancellation_email.sent_at,
          updatedAt: data.cancellation_email.updated_at,
        }
      : null,
  };
}
