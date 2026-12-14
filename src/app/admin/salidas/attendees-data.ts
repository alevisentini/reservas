import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAttendees, type AttendeeBooking, type AttendeeRow } from "@/lib/attendees";
import { fetchAll } from "@/lib/fetch-all";
import { toArgentinaFields } from "@/lib/outing-form";
import type { OutingStatus } from "@/lib/outings";

export type AttendeeList = {
  outing: { id: string; title: string; startsAt: string; day: string; status: OutingStatus; capacity: number };
  rows: AttendeeRow[];
  bookings: number;
  pending: number;
};

type OutingRow = {
  id: string;
  starts_at: string;
  status: OutingStatus;
  capacity: number;
  proposal: { title: string } | null;
};

type BookingRow = {
  id: string;
  contact_name: string;
  contact_phone: string;
  guardian_dni: string | null;
  participants: {
    full_name: string;
    dni: string;
    birth_date: string;
    notes: string | null;
    position: number;
    fare: { name: string } | null;
  }[];
};

/**
 * Participantes de las reservas confirmadas de una salida, con DNI, aclaraciones y contacto (solo
 * admin: las políticas RLS no dejan leerlos a nadie más). "missing" si la salida no existe, null si falla.
 */
export async function loadAttendees(supabase: SupabaseClient, outingId: string): Promise<AttendeeList | "missing" | null> {
  const [outingRes, bookingsRes, pendingRes] = await Promise.all([
    supabase
      .from("outings")
      .select("id, starts_at, status, capacity, proposal:proposals(title)")
      .eq("id", outingId)
      .maybeSingle<OutingRow>(),
    fetchAll<BookingRow>((from, to) =>
      supabase
        .from("bookings")
        .select(
          "id, contact_name, contact_phone, guardian_dni, " +
            "participants(full_name, dni, birth_date, notes, position, fare:fares(name))",
        )
        .eq("outing_id", outingId)
        .eq("status", "confirmed")
        .order("created_at")
        .order("id")
        .range(from, to)
        .returns<BookingRow[]>(),
    ),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("outing_id", outingId)
      .eq("status", "pending"),
  ]);
  if (outingRes.error || bookingsRes.error || pendingRes.error) return null;
  if (!outingRes.data) return "missing";

  const o = outingRes.data;
  const day = toArgentinaFields(o.starts_at).date;
  const bookings: AttendeeBooking[] = bookingsRes.data.map((b) => ({
    id: b.id,
    contactName: b.contact_name,
    contactPhone: b.contact_phone,
    guardianDni: b.guardian_dni,
    participants: b.participants.map((p) => ({
      fullName: p.full_name,
      dni: p.dni,
      birthDate: p.birth_date,
      notes: p.notes ?? "",
      fare: p.fare?.name ?? "Tarifa",
      position: p.position,
    })),
  }));

  return {
    outing: {
      id: o.id,
      title: o.proposal?.title ?? "Propuesta",
      startsAt: o.starts_at,
      day,
      status: o.status,
      capacity: o.capacity,
    },
    rows: buildAttendees(bookings, day),
    bookings: bookings.length,
    pending: pendingRes.count ?? 0,
  };
}
