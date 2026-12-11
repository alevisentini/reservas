"use server";

import { redirect } from "next/navigation";
import { createPreference, mpConfig } from "@/lib/mercadopago";
import { normalizeSiteUrl } from "@/lib/payment-preference";
import { isUuid } from "@/lib/proposal-detail";
import { startPayment } from "@/lib/start-payment";
import { loadBookingSummary } from "./summary-data";

export type PayState = { error: string } | null;

/**
 * "Pagar con Mercado Pago": vuelve a leer la reserva con el código de la cookie (la base dice si
 * se puede pagar), crea el pedido de pago con el total de la base y manda a la persona a pagar.
 */
export async function payBooking(bookingId: string): Promise<PayState> {
  if (!isUuid(bookingId)) return { error: "No encontramos esta reserva. Recargá la página." };

  const loaded = await loadBookingSummary(bookingId);
  if (loaded.status === "error") {
    return { error: "No pudimos cargar tu reserva. Probá de nuevo en un ratito." };
  }
  const mp = mpConfig();
  const result = await startPayment({
    summary: loaded.status === "ok" ? loaded.summary : null,
    siteUrl: normalizeSiteUrl(process.env.SITE_URL),
    canCreate: mp !== null,
    createPreference: (preference) => createPreference(preference, mp!),
    now: new Date(),
  });

  if (!result.ok) {
    if (result.log) console.error("No se pudo iniciar el pago:", result.log);
    return { error: result.error };
  }
  redirect(result.url);
}
