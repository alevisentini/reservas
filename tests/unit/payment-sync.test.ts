import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  handleWebhook,
  parseMpPayment,
  syncPayment,
  verifyWebhookSignature,
  type SyncResult,
} from "../../src/lib/payment-sync";

const BOOKING = "3f2a1c4e-0000-4000-8000-000000000001";
const SECRET = "secreto-del-webhook";

/** Respuesta de GET /v1/payments/{id} (solo los campos que usamos, y alguno más). */
const mpPayment = (extra: Record<string, unknown> = {}) => ({
  id: 1234567890,
  status: "approved",
  status_detail: "accredited",
  transaction_amount: 14000,
  currency_id: "ARS",
  payment_method_id: "visa",
  date_approved: "2026-12-11T10:05:00.000-03:00",
  external_reference: BOOKING,
  payer: { email: "alguien@example.com" },
  ...extra,
});

describe("parseMpPayment", () => {
  it("se queda con lo que se guarda", () => {
    expect(parseMpPayment(mpPayment())).toEqual({
      id: "1234567890",
      bookingId: BOOKING,
      status: "approved",
      statusDetail: "accredited",
      amount: 14000,
      currency: "ARS",
      paymentMethod: "visa",
      approvedAt: "2026-12-11T10:05:00.000-03:00",
    });
  });

  it("sin aprobar: sin fecha de aprobación", () => {
    expect(parseMpPayment(mpPayment({ status: "rejected", date_approved: null }))?.approvedAt).toBeNull();
  });

  it("referencia en mayúsculas: la pasa a minúsculas", () => {
    expect(parseMpPayment(mpPayment({ external_reference: BOOKING.toUpperCase() }))?.bookingId).toBe(BOOKING);
  });

  it("null si no es un pago de una reserva o vino roto", () => {
    for (const extra of [
      { external_reference: null },
      { external_reference: "otra-cosa" },
      { id: "abc" },
      { status: "inventado" },
      { transaction_amount: "14000" },
      { transaction_amount: Number.NaN },
      { currency_id: "pesos" },
    ]) {
      expect(parseMpPayment(mpPayment(extra))).toBeNull();
    }
    expect(parseMpPayment(null)).toBeNull();
  });
});

describe("syncPayment", () => {
  const deps = (raw: unknown, extra: { bookingId?: string } = {}) => ({
    getPayment: vi.fn(async () => raw),
    record: vi.fn(async () => "confirmed"),
    ...extra,
  });

  it("consulta el pago y lo registra con los datos de Mercado Pago", async () => {
    const d = deps(mpPayment());
    expect(await syncPayment("1234567890", d)).toEqual({ ok: true, result: "confirmed", bookingId: BOOKING });
    expect(d.getPayment).toHaveBeenCalledWith("1234567890");
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ id: "1234567890", amount: 14000 }));
  });

  it("número de pago inválido: no consulta nada", async () => {
    const d = deps(mpPayment());
    for (const id of ["", "abc", "1".repeat(21), "12;drop"]) {
      expect(await syncPayment(id, d)).toEqual({ ok: false, reason: "invalid_id" });
    }
    expect(d.getPayment).not.toHaveBeenCalled();
  });

  it("pago inexistente o que no es de una reserva: no registra", async () => {
    const missing = deps(null);
    expect(await syncPayment("1", missing)).toEqual({ ok: false, reason: "not_found" });
    const other = deps(mpPayment({ external_reference: "" }));
    expect(await syncPayment("1234567890", other)).toEqual({ ok: false, reason: "not_a_booking" });
    expect(other.record).not.toHaveBeenCalled();
  });

  it("Mercado Pago devuelve otro pago que el pedido: no registra", async () => {
    const d = deps(mpPayment({ id: 999 }));
    expect(await syncPayment("1234567890", d)).toEqual({ ok: false, reason: "not_a_booking" });
    expect(d.record).not.toHaveBeenCalled();
  });

  it("a la vuelta, solo pagos de esa reserva", async () => {
    const d = deps(mpPayment(), { bookingId: "3f2a1c4e-0000-4000-8000-000000000002" });
    expect(await syncPayment("1234567890", d)).toEqual({ ok: false, reason: "other_booking" });
    expect(d.record).not.toHaveBeenCalled();

    const same = deps(mpPayment(), { bookingId: BOOKING.toUpperCase() });
    expect((await syncPayment("1234567890", same)).ok).toBe(true);
  });
});

/** Firma como la arma Mercado Pago. */
function sign(dataId: string, requestId: string, ts = "1765458300", secret = SECRET) {
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  return `ts=${ts},v1=${createHmac("sha256", secret).update(manifest).digest("hex")}`;
}

describe("verifyWebhookSignature", () => {
  const ok = { secret: SECRET, requestId: "req-1", dataId: "1234567890" };

  it("acepta la firma correcta", () => {
    expect(verifyWebhookSignature({ ...ok, signature: sign("1234567890", "req-1") })).toBe(true);
    // Con espacios después de la coma, como la manda a veces.
    expect(verifyWebhookSignature({ ...ok, signature: sign("1234567890", "req-1").replace(",", ", ") })).toBe(true);
  });

  it("rechaza otra clave, otro pago, otro pedido u otra hora", () => {
    expect(verifyWebhookSignature({ ...ok, signature: sign("1234567890", "req-1", "1765458300", "otra") })).toBe(false);
    expect(verifyWebhookSignature({ ...ok, signature: sign("999", "req-1") })).toBe(false);
    expect(verifyWebhookSignature({ ...ok, signature: sign("1234567890", "req-2") })).toBe(false);
    const changedTs = sign("1234567890", "req-1").replace("ts=1765458300", "ts=1765458301");
    expect(verifyWebhookSignature({ ...ok, signature: changedTs })).toBe(false);
  });

  it("rechaza firmas vacías o mal formadas y una clave vacía", () => {
    for (const signature of [null, "", "ts=1", "v1=abc", "ts=1,v1=xyz", "ts=1,v1=" + "0".repeat(64)]) {
      expect(verifyWebhookSignature({ ...ok, signature })).toBe(false);
    }
    expect(verifyWebhookSignature({ ...ok, secret: "", signature: sign("1234567890", "req-1", undefined, "") })).toBe(
      false,
    );
  });

  it("sin x-request-id, la firma no lo incluye", () => {
    const ts = "1765458300";
    const v1 = createHmac("sha256", SECRET).update(`id:1234567890;ts:${ts};`).digest("hex");
    expect(verifyWebhookSignature({ ...ok, requestId: null, signature: `ts=${ts},v1=${v1}` })).toBe(true);
  });
});

describe("handleWebhook", () => {
  const request = (opts: { query?: string; body?: unknown; signature?: string | null; requestId?: string }) => {
    const headers = new Headers();
    if (opts.signature !== null) {
      headers.set("x-signature", opts.signature ?? sign("1234567890", opts.requestId ?? "req-1"));
    }
    headers.set("x-request-id", opts.requestId ?? "req-1");
    return {
      url: `https://chimitur.vercel.app/api/mercadopago/webhook${opts.query ?? "?data.id=1234567890&type=payment"}`,
      headers,
      body: opts.body ?? { type: "payment", action: "payment.updated", data: { id: "1234567890" } },
    };
  };
  const deps = (sync?: () => Promise<SyncResult>) => ({
    secret: SECRET,
    sync: vi.fn(sync ?? (async () => ({ ok: true as const, result: "confirmed", bookingId: BOOKING }))),
    log: vi.fn(),
  });

  it("aviso de pago firmado: registra el pago", async () => {
    const d = deps();
    expect(await handleWebhook(request({}), d)).toEqual({ status: 200, body: "confirmed" });
    expect(d.sync).toHaveBeenCalledWith("1234567890");
  });

  it("sin firma o con firma inválida: 401, no consulta nada y lo registra sin datos de la firma", async () => {
    for (const [signature, reason] of [
      [null, "sin firma"],
      ["ts=1,v1=" + "a".repeat(64), "firma inválida"],
    ] as const) {
      const d = deps();
      expect((await handleWebhook(request({ signature }), d)).status).toBe(401);
      expect(d.sync).not.toHaveBeenCalled();
      expect(d.log).toHaveBeenCalledWith(expect.stringContaining(`pago 1234567890 rechazado: ${reason}`));
      expect(d.log).not.toHaveBeenCalledWith(expect.stringContaining("aaaa"));
    }
  });

  it("avisos que no son de pagos: 200 sin mirar la firma (así Mercado Pago no los reintenta)", async () => {
    const unsigned = [
      // Formato viejo (IPN): ?topic=…&id=…
      request({ query: "?topic=payment&id=1234567890", body: { resource: "1234567890", topic: "payment" }, signature: null }),
      request({ query: "?topic=merchant_order&id=99", body: { topic: "merchant_order" }, signature: null }),
      request({ query: "?data.id=99&type=merchant_order", body: { type: "merchant_order" }, signature: null }),
    ];
    for (const req of unsigned) {
      const d = deps();
      expect(await handleWebhook(req, d)).toEqual({ status: 200, body: "ignored" });
      expect(d.sync).not.toHaveBeenCalled();
      expect(d.log).not.toHaveBeenCalled();
    }
  });

  it("la firma es del número de pago de la dirección: cambiarlo la invalida", async () => {
    const d = deps();
    const forged = request({ query: "?data.id=555&type=payment" }); // firmado para 1234567890
    expect((await handleWebhook(forged, d)).status).toBe(401);
    expect(d.sync).not.toHaveBeenCalled();
  });

  it("sin número en la dirección, usa el del cuerpo", async () => {
    const d = deps();
    expect((await handleWebhook(request({ query: "" }), d)).status).toBe(200);
    expect(d.sync).toHaveBeenCalledWith("1234567890");
  });

  it("otros avisos se ignoran con 200", async () => {
    const d = deps();
    const order = request({
      query: "?data.id=1234567890&type=merchant_order",
      body: { type: "merchant_order", data: { id: "1234567890" } },
    });
    expect(await handleWebhook(order, d)).toEqual({ status: 200, body: "ignored" });
    expect(d.sync).not.toHaveBeenCalled();
  });

  it("si falla la consulta o la base: 500 para que Mercado Pago reintente", async () => {
    const d = deps(async () => {
      throw new Error("Mercado Pago caído");
    });
    expect(await handleWebhook(request({}), d)).toEqual({ status: 500, body: "retry" });
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("Mercado Pago caído"));
  });

  it("un pago que la API todavía no devuelve (404): 500 para que Mercado Pago reintente", async () => {
    const d = deps(async () => ({ ok: false, reason: "not_found" }));
    expect(await handleWebhook(request({}), d)).toEqual({ status: 500, body: "retry" });
  });

  it("un pago que no es de una reserva: 200 (no se reintenta)", async () => {
    const d = deps(async () => ({ ok: false, reason: "not_a_booking" }));
    expect(await handleWebhook(request({}), d)).toEqual({ status: 200, body: "not_a_booking" });
  });

  it("sin clave secreta configurada: 500 y lo registra", async () => {
    const d = { ...deps(), secret: null };
    expect((await handleWebhook(request({}), d)).status).toBe(500);
    expect(d.sync).not.toHaveBeenCalled();
    expect(d.log).toHaveBeenCalled();
  });
});
