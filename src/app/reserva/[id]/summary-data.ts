import "server-only";
import { cookies } from "next/headers";
import { BOOKING_COOKIE } from "@/lib/booking-cookie";
import { parseBookingSummary, type BookingSummary } from "@/lib/booking-summary";
import { isUuid } from "@/lib/proposal-detail";
import { createPublicClient } from "@/lib/supabase/public";

export type SummaryResult = { status: "ok"; summary: BookingSummary } | { status: "missing" } | { status: "error" };

/**
 * Resumen de la reserva para quien la hizo: el código secreto viaja en la cookie de esta página
 * (ver booking-cookie.ts) y la base lo compara con su hash. Sin cookie, o con un código que no
 * coincide, la reserva "no existe" para este navegador.
 */
export async function loadBookingSummary(bookingId: string): Promise<SummaryResult> {
  const token = (await cookies()).get(BOOKING_COOKIE)?.value;
  if (!isUuid(bookingId) || !token) return { status: "missing" };

  const { data, error } = await createPublicClient().rpc("booking_summary", {
    p_booking_id: bookingId,
    p_token: token,
  });
  if (error) {
    console.error("booking_summary falló", error.code, error.message);
    return { status: "error" };
  }
  const summary = parseBookingSummary(data);
  return summary ? { status: "ok", summary } : { status: "missing" };
}

/** WhatsApp del Chimi (Ajustes), para el botón de aviso. Vacío si no está cargado o si falla. */
export async function loadContactWhatsapp(): Promise<string> {
  const { data } = await createPublicClient().from("app_config").select("whatsapp").eq("id", 1).maybeSingle();
  return typeof data?.whatsapp === "string" ? data.whatsapp : "";
}
