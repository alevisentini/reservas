import { handleWebhook } from "@/lib/payment-sync";
import { syncPaymentFromMp } from "@/lib/payments-server";

/**
 * Aviso de Mercado Pago (webhook) cuando se crea o cambia un pago. Verifica la firma con
 * MP_WEBHOOK_SECRET, consulta el pago a la API de Mercado Pago y lo registra. Nunca usa el
 * estado ni el monto que vienen en el aviso. Responde 500 para que Mercado Pago reintente.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const outcome = await handleWebhook(
    { url: request.url, headers: request.headers, body },
    {
      secret: process.env.MP_WEBHOOK_SECRET?.trim() || null,
      sync: (paymentId) => syncPaymentFromMp(paymentId),
      log: (message) => console.error(message),
    },
  );
  return new Response(outcome.body, { status: outcome.status, headers: { "Content-Type": "text/plain" } });
}
