"use server";

import { cookies } from "next/headers";
import { after } from "next/server";
import { BOOKING_COOKIE, BOOKING_COOKIE_DAYS, bookingPath } from "@/lib/booking-cookie";
import { PUBLIC_ERROR_CODE } from "@/lib/booking-errors";
import { draftFromUnknown, parseBooking, type BookingErrors } from "@/lib/booking-form";
import { sendConfirmationEmail } from "@/lib/confirmation-email-server";
import { createPublicClient } from "@/lib/supabase/public";
import { loadBookableOuting } from "./booking-data";

/** bookingId: la reserva se creó; el formulario navega a su página. */
export type BookingState = { errors: BookingErrors; formError?: string; bookingId?: string } | null;

/**
 * Crea la reserva. Valida acá (errores por campo) y create_booking vuelve a validar en la base.
 * El código secreto queda en la cookie de la reserva (ver booking-cookie.ts), no en la URL.
 * No redirige: devuelve el id y el formulario navega, así sabe que ya se envió (si se vuelve
 * atrás, no se muestra el formulario lleno para mandarlo otra vez).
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
    // Una tarifa que ya no existe: el admin cambió las tarifas con el formulario abierto.
    if (Object.keys(parsed.errors).some((k) => k.endsWith(".fareId"))) {
      return {
        errors: {},
        formError: "Cambiaron las tarifas de esta salida. Recargá la página para ver las actuales.",
      };
    }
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
    p_consent: draft.consent,
  });
  if (error) {
    // Código propio de create_booking: mensaje escrito para mostrarse tal cual.
    if (error.code === PUBLIC_ERROR_CODE) return { errors: {}, formError: error.message };
    console.error("create_booking falló", error.code);
    return { errors: {}, formError: "No pudimos enviar la reserva. Probá de nuevo en un ratito." };
  }

  const result = data as { booking_id: string; access_token: string; status?: string };
  (await cookies()).set(BOOKING_COOKIE, result.access_token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: bookingPath(result.booking_id),
    maxAge: BOOKING_COOKIE_DAYS * 24 * 60 * 60,
  });
  // Sin cargo y confirmada sola: el mail de confirmación sale después de responder, para no
  // demorar la página. Nunca lanza; si falla, la ficha del admin lo muestra con Reenviar.
  if (result.status === "confirmed") {
    after(() => sendConfirmationEmail(result.booking_id).then(() => undefined));
  }
  return { errors: {}, bookingId: result.booking_id };
}
