// Registrar un pago de Mercado Pago en la base (fase 4, paso 4). Lógica pura: recibe sus
// dependencias (consultar el pago, llamar a record_payment), así se testea sin red ni base.
import { createHmac, timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PAYMENT_ID = /^[0-9]{1,20}$/;

/** Los estados que acepta la tabla payments. */
const MP_STATUSES = [
  "pending",
  "approved",
  "authorized",
  "in_process",
  "in_mediation",
  "rejected",
  "cancelled",
  "refunded",
  "charged_back",
];

/** Lo que se guarda de un pago, tal como lo devolvió la API de Mercado Pago. */
export type MpPayment = {
  id: string;
  bookingId: string;
  status: string;
  statusDetail: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  approvedAt: string | null;
};

/** Convierte la respuesta de GET /v1/payments/{id}. null si no es un pago de una reserva. */
export function parseMpPayment(raw: unknown): MpPayment | null {
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const id = typeof p.id === "number" || typeof p.id === "string" ? String(p.id) : "";
  const ref = typeof p.external_reference === "string" ? p.external_reference.toLowerCase() : "";
  if (!PAYMENT_ID.test(id) || !UUID.test(ref)) return null;
  if (typeof p.status !== "string" || !MP_STATUSES.includes(p.status)) return null;
  if (typeof p.transaction_amount !== "number" || !Number.isFinite(p.transaction_amount)) return null;
  if (typeof p.currency_id !== "string" || !/^[A-Z]{3}$/.test(p.currency_id)) return null;
  return {
    id,
    bookingId: ref,
    status: p.status,
    statusDetail: typeof p.status_detail === "string" ? p.status_detail.slice(0, 100) : "",
    amount: p.transaction_amount,
    currency: p.currency_id,
    paymentMethod: typeof p.payment_method_id === "string" ? p.payment_method_id.slice(0, 50) : "",
    approvedAt: typeof p.date_approved === "string" && p.date_approved ? p.date_approved : null,
  };
}

export type SyncResult =
  | { ok: true; result: string; bookingId: string }
  | { ok: false; reason: "invalid_id" | "not_found" | "not_a_booking" | "other_booking" };

/**
 * Consulta el pago a Mercado Pago y lo registra con record_payment. Si se pasa `bookingId`
 * (vuelta de la persona a su reserva), solo registra pagos de esa reserva.
 * Los errores de red o de la base se propagan: el aviso de Mercado Pago se reintenta.
 */
export async function syncPayment(
  paymentId: string,
  deps: {
    getPayment: (id: string) => Promise<unknown | null>;
    record: (payment: MpPayment) => Promise<string>;
    bookingId?: string;
  },
): Promise<SyncResult> {
  if (!PAYMENT_ID.test(paymentId)) return { ok: false, reason: "invalid_id" };
  const raw = await deps.getPayment(paymentId);
  if (raw === null) return { ok: false, reason: "not_found" };
  const payment = parseMpPayment(raw);
  if (!payment || payment.id !== paymentId) return { ok: false, reason: "not_a_booking" };
  if (deps.bookingId && payment.bookingId !== deps.bookingId.toLowerCase()) {
    return { ok: false, reason: "other_booking" };
  }
  return { ok: true, result: await deps.record(payment), bookingId: payment.bookingId };
}

// ---------------------------------------------------------------------------
// Aviso de Mercado Pago (webhook)
// ---------------------------------------------------------------------------

/**
 * Verifica la firma del aviso (cabecera x-signature: "ts=…,v1=…"). Mercado Pago firma con
 * HMAC-SHA256 y la clave secreta del webhook el texto
 * "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" (sin las partes que no vienen).
 */
export function verifyWebhookSignature(opts: {
  secret: string;
  signature: string | null;
  requestId: string | null;
  dataId: string | null;
}): boolean {
  const { secret, signature, requestId, dataId } = opts;
  if (!secret || !signature) return false;
  const parts = Object.fromEntries(
    signature.split(",").map((part) => {
      const [k, ...v] = part.split("=");
      return [k.trim(), v.join("=").trim()];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;

  let manifest = "";
  if (dataId) manifest += `id:${dataId.toLowerCase()};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${ts};`;

  const expected = createHmac("sha256", secret).update(manifest).digest();
  const received = Buffer.from(v1, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export type WebhookOutcome = { status: 200 | 401 | 500; body: string };

/**
 * Atiende un aviso de Mercado Pago. Solo los avisos de pagos, con firma válida, disparan la
 * consulta del pago. Responde 200 a lo que no hay que reintentar y 500 si falló la consulta o la
 * base (Mercado Pago vuelve a avisar).
 *
 * Los avisos que no son de pagos (órdenes, o el formato viejo "?topic=…&id=…", que no viene
 * firmado igual) se contestan 200 antes de mirar la firma: no cambian nada y, con un 401,
 * Mercado Pago los reintenta durante horas.
 */
export async function handleWebhook(
  req: { url: string; headers: { get(name: string): string | null }; body: unknown },
  deps: {
    secret: string | null;
    sync: (paymentId: string) => Promise<SyncResult>;
    log: (message: string) => void;
  },
): Promise<WebhookOutcome> {
  const url = new URL(req.url);
  const body = typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {};
  const bodyData = typeof body.data === "object" && body.data !== null ? (body.data as Record<string, unknown>) : {};
  const type = url.searchParams.get("type") ?? (typeof body.type === "string" ? body.type : null);
  const dataId =
    url.searchParams.get("data.id") ??
    (typeof bodyData.id === "string" || typeof bodyData.id === "number" ? String(bodyData.id) : null);

  // Otros avisos (órdenes, formato viejo…) no cambian nada acá.
  if (type !== "payment" || !dataId) return { status: 200, body: "ignored" };

  if (!deps.secret) {
    deps.log("Aviso de Mercado Pago sin MP_WEBHOOK_SECRET configurado");
    return { status: 500, body: "not configured" };
  }
  const signature = req.headers.get("x-signature");
  const valid = verifyWebhookSignature({
    secret: deps.secret,
    signature,
    requestId: req.headers.get("x-request-id"),
    dataId,
  });
  if (!valid) {
    // Sin datos de la firma ni de la clave: solo lo necesario para diagnosticar.
    const id = PAYMENT_ID.test(dataId) ? dataId : "(no numérico)";
    deps.log(`Aviso de pago ${id} rechazado: ${signature ? "firma inválida" : "sin firma"} (¿MP_WEBHOOK_SECRET?)`);
    return { status: 401, body: "invalid signature" };
  }

  try {
    const result = await deps.sync(dataId);
    // Recién creado, la API a veces todavía no lo devuelve (404): que Mercado Pago reintente.
    if (!result.ok && result.reason === "not_found") return { status: 500, body: "retry" };
    return { status: 200, body: result.ok ? result.result : result.reason };
  } catch (e) {
    deps.log(`No se pudo registrar el pago ${dataId}: ${e instanceof Error ? e.message : "error"}`);
    return { status: 500, body: "retry" };
  }
}
