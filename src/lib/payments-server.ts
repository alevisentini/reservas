import "server-only";
import { sendConfirmationEmail } from "./confirmation-email-server";
import { getPayment, mpConfig } from "./mercadopago";
import { syncPayment, type MpPayment, type SyncResult } from "./payment-sync";
import { createPublicClient } from "./supabase/public";

/**
 * Consulta un pago a Mercado Pago y lo registra en la base (record_payment, con la clave de
 * pagos del servidor). Si se pasa `bookingId`, solo registra pagos de esa reserva.
 * Lanza un error si falta configuración o si fallan Mercado Pago o la base.
 */
export async function syncPaymentFromMp(paymentId: string, bookingId?: string): Promise<SyncResult> {
  const mp = mpConfig();
  const key = process.env.PAYMENT_SYNC_KEY?.trim();
  if (!mp || !key) throw new Error("Falta MP_ACCESS_TOKEN o PAYMENT_SYNC_KEY");

  const record = async (p: MpPayment) => {
    const { data, error } = await createPublicClient().rpc("record_payment", {
      p_key: key,
      p_mp_payment_id: p.id,
      p_booking_id: p.bookingId,
      p_status: p.status,
      p_status_detail: p.statusDetail,
      p_amount: p.amount,
      p_currency: p.currency,
      p_payment_method: p.paymentMethod,
      p_approved_at: p.approvedAt,
    });
    if (error) throw new Error(`record_payment falló (${error.code})`);
    const result = (data as { result?: unknown } | null)?.result;
    return typeof result === "string" ? result : "unknown";
  };

  const outcome = await syncPayment(paymentId, {
    getPayment: (id) => getPayment(id, mp),
    record,
    bookingId,
  });
  if (outcome.ok && outcome.result !== "confirmed" && outcome.result !== "recorded" && outcome.result !== "already_confirmed") {
    // Pagado y no confirmado (sin lugar, salida cancelada, otro monto…): lo resuelve el Chimi.
    console.warn(`Pago ${paymentId} de la reserva ${outcome.bookingId}: ${outcome.result}`);
  }
  if (outcome.ok && (outcome.result === "confirmed" || outcome.result === "already_confirmed")) {
    // También con "already_confirmed": si el primer intento no llegó a mandarlo, este lo manda.
    // La base lo manda una sola vez, y nunca lanza: un mail que falla no reintenta el pago.
    await sendConfirmationEmail(outcome.bookingId);
  }
  return outcome;
}
