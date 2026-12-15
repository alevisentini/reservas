// Pedido de pago (preferencia de Checkout Pro) de una reserva. Sin red: solo arma el cuerpo.
// Reglas en ESPECIFICACION.md, sección 6.

/** El link de pago vence a los 30 minutos; después se genera otro desde la reserva. */
export const PAYMENT_LINK_MINUTES = 30;

/**
 * Sin efectivo (Rapipago, Pago Fácil) ni cajeros: tardan días en acreditarse y el lugar se
 * puede llenar mientras tanto. Decisión del Chimi (fase 4).
 */
export const EXCLUDED_PAYMENT_TYPES = ["ticket", "atm"] as const;

export type PreferenceInput = {
  bookingId: string;
  /** Título de la propuesta y fecha ya formateada, sin barras ("sáb 20 mar · 21:00"). */
  title: string;
  dateLabel: string;
  totalAmount: number;
  /** Origen del sitio, sin barra final: "https://chimitur.vercel.app". */
  siteUrl: string;
  now: Date;
};

/** "2026-12-11T10:30:00.000-03:00": fecha en hora de Argentina, como la documenta Mercado Pago. */
export function toArgentinaIso(date: Date): string {
  const shifted = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  return shifted.toISOString().replace("Z", "-03:00");
}

export function buildPreference(input: PreferenceInput) {
  const { bookingId, siteUrl, now } = input;
  // /volver registra el pago y lleva a la página de la reserva.
  const back = `${siteUrl}/reserva/${bookingId}/volver`;
  // Mercado Pago solo vuelve solo y avisa a direcciones públicas (https). En la PC no hay
  // aviso: el pago se registra cuando la persona vuelve (con el botón de Mercado Pago).
  const isPublic = siteUrl.startsWith("https://");
  const title = `${input.title} · ${input.dateLabel}`.slice(0, 250);

  return {
    items: [
      {
        id: bookingId,
        title,
        quantity: 1,
        unit_price: input.totalAmount,
        currency_id: "ARS",
      },
    ],
    external_reference: bookingId,
    back_urls: { success: back, failure: back, pending: back },
    ...(isPublic
      ? { auto_return: "approved", notification_url: `${siteUrl}/api/mercadopago/webhook` }
      : {}),
    // Solo aprobado o rechazado: sin pagos que quedan días "en proceso".
    binary_mode: true,
    payment_methods: {
      excluded_payment_types: EXCLUDED_PAYMENT_TYPES.map((id) => ({ id })),
    },
    statement_descriptor: "CHIMITUR",
    expires: true,
    expiration_date_from: toArgentinaIso(now),
    expiration_date_to: toArgentinaIso(new Date(now.getTime() + PAYMENT_LINK_MINUTES * 60 * 1000)),
  };
}

export type Preference = ReturnType<typeof buildPreference>;

/** Valida SITE_URL: un origen http(s) sin ruta. null si no sirve. */
export function normalizeSiteUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}
