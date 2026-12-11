import { NextResponse, type NextRequest } from "next/server";
import { bookingPath } from "@/lib/booking-cookie";
import { PAYMENT_ID } from "@/lib/payment-sync";
import { syncPaymentFromMp } from "@/lib/payments-server";
import { isUuid } from "@/lib/proposal-detail";
import { loadBookingSummary } from "../summary-data";

/**
 * Vuelta desde Mercado Pago (back_urls). Si quien vuelve tiene la cookie de esta reserva, consulta
 * el pago a Mercado Pago y lo registra (en la PC no hay aviso: es la única forma de enterarse; en
 * producción adelanta al aviso). Después redirige a la página de la reserva sin los parámetros,
 * así recargar no vuelve a consultar.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/reserva/[id]/volver">) {
  const { id: rawId } = await ctx.params;
  const id = rawId.toLowerCase();
  if (!isUuid(id)) return NextResponse.redirect(new URL("/", request.url), 303);
  const page = NextResponse.redirect(new URL(bookingPath(id), request.url), 303);

  // Mercado Pago agrega payment_id (y collection_id, el mismo número) a la dirección de vuelta.
  const params = request.nextUrl.searchParams;
  const paymentId = params.get("payment_id") ?? params.get("collection_id");
  if (!paymentId || !PAYMENT_ID.test(paymentId)) return page;

  // Solo para quien tiene el código de esta reserva (la cookie llega también a /volver).
  const loaded = await loadBookingSummary(id);
  if (loaded.status !== "ok") return page;

  try {
    // Solo registra el pago si Mercado Pago dice que es de esta reserva.
    await syncPaymentFromMp(paymentId, id);
  } catch (e) {
    // La página muestra el estado que haya; el aviso de Mercado Pago lo registra después.
    console.error(`No se pudo registrar el pago ${paymentId} al volver:`, e instanceof Error ? e.message : e);
  }
  return page;
}
