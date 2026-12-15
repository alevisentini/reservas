// Iniciar el pago de una reserva: revisa que se pueda y crea la preferencia de Mercado Pago.
// Sin dependencias del servidor: las recibe, así se puede testear sin red ni cookies.
import { payBlockMessage, type BookingSummary } from "./booking-summary";
import { formatOutingDateText } from "./format";
import { buildPreference, type Preference } from "./payment-preference";

export type StartPaymentResult = { ok: true; url: string } | { ok: false; error: string; log?: string };

export const PAY_ERRORS = {
  missing: "No encontramos esta reserva. Recargá la página.",
  notPayable: "Esta reserva ya no se puede pagar. Recargá la página para ver cómo sigue.",
  notConfigured: "Todavía no se puede pagar online. Escribile al Chimi.",
  mercadoPago: "No pudimos conectarnos con Mercado Pago. Probá de nuevo en un ratito.",
} as const;

export async function startPayment(deps: {
  summary: BookingSummary | null;
  siteUrl: string | null;
  canCreate: boolean;
  createPreference: (preference: Preference) => Promise<{ initPoint: string }>;
  now: Date;
}): Promise<StartPaymentResult> {
  const { summary } = deps;
  if (!summary) return { ok: false, error: PAY_ERRORS.missing };
  // La base decide (payment_block): estado, total, interruptor, salida, fecha y lugares.
  if (summary.payBlock !== null) {
    return { ok: false, error: payBlockMessage(summary.payBlock) ?? PAY_ERRORS.notPayable };
  }
  if (!deps.canCreate || !deps.siteUrl) {
    return { ok: false, error: PAY_ERRORS.notConfigured, log: "Falta MP_ACCESS_TOKEN o SITE_URL" };
  }

  const preference = buildPreference({
    bookingId: summary.bookingId,
    title: summary.outing.title,
    dateLabel: formatOutingDateText(summary.outing.startsAt),
    totalAmount: summary.totalAmount,
    siteUrl: deps.siteUrl,
    now: deps.now,
  });
  try {
    const { initPoint } = await deps.createPreference(preference);
    return { ok: true, url: initPoint };
  } catch (e) {
    return { ok: false, error: PAY_ERRORS.mercadoPago, log: e instanceof Error ? e.message : "error" };
  }
}
