"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BOOKING_COOKIE, BOOKING_COOKIE_DAYS, bookingPath } from "@/lib/booking-cookie";
import { draftFromUnknown, parseBooking, type BookingErrors } from "@/lib/booking-form";
import { createPublicClient } from "@/lib/supabase/public";
import { loadBookableOuting } from "./booking-data";

export type BookingState = { errors: BookingErrors; formError?: string } | null;

/**
 * Crea la reserva. Valida acá (errores por campo) y create_booking vuelve a validar en la base.
 * El código secreto queda en la cookie de la reserva (ver booking-cookie.ts), no en la URL.
 */
export async function createBooking(
  outingId: string,
  _prev: BookingState,
  formData: FormData,
): Promise<BookingState> {
  let payload: unknown = null;
  try {
    payload = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    // queda null: draftFromUnknown lo convierte en un borrador vacío
  }
  const draft = draftFromUnknown(payload);

  // Contexto real de la salida (tarifas, lugares, fecha), nunca el que manda el navegador.
  const page = await loadBookableOuting(outingId);
  if (page.status === "error") {
    return { errors: {}, formError: "No pudimos enviar la reserva. Probá de nuevo en un ratito." };
  }
  if (page.status !== "ok") {
    return {
      errors: {},
      formError:
        page.status === "unavailable" && page.reason === "full"
          ? "Se completó el cupo de esta salida mientras completabas el formulario."
          : "Esta salida ya no acepta reservas. Recargá la página.",
    };
  }
  const { outing } = page;

  const parsed = parseBooking(draft, {
    fares: outing.fares,
    outingDate: outing.outingDate,
    today: outing.today,
    maxParticipants: outing.maxParticipants,
  });
  if (!parsed.ok) {
    return { errors: parsed.errors, formError: "Revisá los datos marcados en rojo." };
  }
  const d = parsed.data;

  const { data, error } = await createPublicClient().rpc("create_booking", {
    p_outing_id: outing.outingId,
    p_contact_name: d.contactName,
    p_contact_phone: d.contactPhone,
    p_contact_email: d.contactEmail,
    p_participants: d.participants,
    p_guardian_dni: d.guardianDni,
  });
  if (error) {
    // 22023: validación de la base, con un mensaje pensado para mostrarse tal cual.
    if (error.code === "22023") return { errors: {}, formError: error.message };
    console.error("create_booking falló", error.code);
    return { errors: {}, formError: "No pudimos enviar la reserva. Probá de nuevo en un ratito." };
  }

  const result = data as { booking_id: string; access_token: string };
  (await cookies()).set(BOOKING_COOKIE, result.access_token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: bookingPath(result.booking_id),
    maxAge: BOOKING_COOKIE_DAYS * 24 * 60 * 60,
  });
  redirect(bookingPath(result.booking_id));
}
