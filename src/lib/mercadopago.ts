import "server-only";
import { randomUUID } from "node:crypto";
import type { Preference } from "./payment-preference";

// Cliente mínimo de la API de Mercado Pago (sin SDK). Solo en el servidor: usa el Access Token.

export const MP_API = "https://api.mercadopago.com";

export type MpConfig = { accessToken: string };

/** Credenciales del servidor. null si falta el Access Token (todavía no hay cuenta configurada). */
export function mpConfig(): MpConfig | null {
  const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
  return accessToken ? { accessToken } : null;
}

export class MercadoPagoError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "MercadoPagoError";
  }
}

/**
 * Consulta un pago a la API de Mercado Pago. Es la única fuente del estado y del monto: nunca se
 * usa lo que llega en el aviso ni en la URL de vuelta. null si el pago no existe (404).
 */
export async function getPayment(
  paymentId: string,
  config: MpConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown | null> {
  if (!/^[0-9]{1,20}$/.test(paymentId)) return null;
  const res = await fetchImpl(`${MP_API}/v1/payments/${paymentId}`, {
    headers: { Authorization: `Bearer ${config.accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new MercadoPagoError("Mercado Pago no devolvió el pago", res.status);
  return res.json();
}

/** Crea la preferencia de Checkout Pro y devuelve la dirección de pago. */
export async function createPreference(
  preference: Preference,
  config: MpConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ initPoint: string }> {
  const res = await fetchImpl(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify(preference),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    // El cuerpo de error de Mercado Pago no tiene datos de personas, pero no hace falta loguearlo.
    throw new MercadoPagoError("Mercado Pago rechazó la preferencia", res.status);
  }
  const data: unknown = await res.json();
  const initPoint =
    typeof data === "object" && data !== null && "init_point" in data ? data.init_point : undefined;
  if (typeof initPoint !== "string" || !/^https:\/\/[a-z0-9.-]*mercadopago\.com(\.ar)?\//.test(initPoint)) {
    throw new MercadoPagoError("Mercado Pago no devolvió una dirección de pago válida");
  }
  return { initPoint };
}
