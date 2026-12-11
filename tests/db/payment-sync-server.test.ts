import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { syncPaymentFromMp } from "../../src/lib/payments-server";
import { installPaymentSyncKey, localEnv, serviceClient } from "./helpers";

// Fase 4, paso 4: el camino completo del servidor contra la base local. Mercado Pago se simula
// (solo sus llamadas); record_payment, la clave de pagos y el trigger de cupo son los reales.
const service = serviceClient();
const realFetch = globalThis.fetch;
const ENV_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "MP_ACCESS_TOKEN", "PAYMENT_SYNC_KEY"];
const envBefore = Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));

let proposalId: string;
let dniSeq = 50_000_000;
let paymentSeq = Date.now() % 1_000_000_000;
/** Pagos que "existen" en el Mercado Pago simulado, por número. */
const mpPayments = new Map<string, Record<string, unknown>>();
const mpCalls: string[] = [];

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function makeBooking(capacity = 10) {
  const outing = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-10-01T10:00:00-03:00",
    capacity,
    status: "published",
  });
  const fare = await insertOne<{ id: string }>("fares", { outing_id: outing.id, name: "Adulto", price: 7000 });
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outing.id,
    contact_name: "Contacto",
    contact_phone: "3425000000",
    total_amount: 7000,
    access_token_hash: "test",
  });
  await insertOne("participants", {
    booking_id: booking.id,
    full_name: "Ana",
    dni: String(dniSeq++),
    fare_id: fare.id,
    birth_date: "1990-01-01",
  });
  return booking.id;
}

/** Crea un pago en el Mercado Pago simulado y devuelve su número. */
function mpPayment(bookingId: string, extra: Record<string, unknown> = {}) {
  const id = paymentSeq++;
  mpPayments.set(String(id), {
    id,
    status: "approved",
    status_detail: "accredited",
    transaction_amount: 7000,
    currency_id: "ARS",
    payment_method_id: "account_money",
    date_approved: "2026-12-11T10:05:00.000-03:00",
    external_reference: bookingId,
    ...extra,
  });
  return String(id);
}

const bookingStatus = async (id: string) =>
  (await service.from("bookings").select("status").eq("id", id).single()).data?.status;

beforeAll(async () => {
  const { url, anonKey } = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  process.env.MP_ACCESS_TOKEN = "TEST-simulado";
  process.env.PAYMENT_SYNC_KEY = await installPaymentSyncKey();

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const m = url.match(/^https:\/\/api\.mercadopago\.com\/v1\/payments\/(\d+)$/);
    if (!m) return realFetch(input, init);
    mpCalls.push(m[1]);
    const auth = new Headers(init?.headers).get("Authorization");
    if (auth !== "Bearer TEST-simulado") return new Response("{}", { status: 401 });
    const payment = mpPayments.get(m[1]);
    return payment
      ? new Response(JSON.stringify(payment), { status: 200 })
      : new Response(JSON.stringify({ message: "not found" }), { status: 404 });
  });

  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Pagos desde el servidor" })).id;
});

afterAll(() => {
  vi.unstubAllGlobals();
  for (const [name, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("syncPaymentFromMp", () => {
  it("un pago aprobado confirma la reserva y queda registrado con los datos de Mercado Pago", async () => {
    const booking = await makeBooking();
    const id = mpPayment(booking);

    expect(await syncPaymentFromMp(id)).toEqual({ ok: true, result: "confirmed", bookingId: booking });
    expect(await bookingStatus(booking)).toBe("confirmed");
    const { data } = await service.from("payments").select("*").eq("mp_payment_id", id).single();
    expect(data).toMatchObject({
      booking_id: booking,
      status: "approved",
      status_detail: "accredited",
      amount: 7000,
      currency: "ARS",
      payment_method: "account_money",
    });
    expect(data.approved_at).not.toBeNull();

    // El aviso repetido no cambia nada.
    expect(await syncPaymentFromMp(id)).toMatchObject({ ok: true, result: "already_confirmed" });
  });

  it("a la vuelta, un pago de otra reserva no se registra", async () => {
    const mine = await makeBooking();
    const other = await makeBooking();
    const id = mpPayment(other);

    expect(await syncPaymentFromMp(id, mine)).toEqual({ ok: false, reason: "other_booking" });
    expect(await bookingStatus(other)).toBe("pending");
    const { data } = await service.from("payments").select("id").eq("mp_payment_id", id);
    expect(data).toHaveLength(0);
  });

  it("pago rechazado: queda registrado y la reserva sigue pendiente", async () => {
    const booking = await makeBooking();
    const id = mpPayment(booking, { status: "rejected", status_detail: "cc_rejected_other_reason", date_approved: null });
    expect(await syncPaymentFromMp(id, booking)).toMatchObject({ ok: true, result: "recorded" });
    expect(await bookingStatus(booking)).toBe("pending");
  });

  it("sin lugar: queda pagada sin confirmar", async () => {
    const booking = await makeBooking(1);
    const { data: b } = await service.from("bookings").select("outing_id").eq("id", booking).single();
    const { data: fare } = await service.from("fares").select("id").eq("outing_id", b!.outing_id).single();
    const full = await insertOne<{ id: string }>("bookings", {
      outing_id: b!.outing_id,
      contact_name: "Otro",
      contact_phone: "3425000000",
      status: "confirmed",
      total_amount: 7000,
      access_token_hash: "test",
    });
    await insertOne("participants", {
      booking_id: full.id,
      full_name: "Beto",
      dni: String(dniSeq++),
      fare_id: fare!.id,
      birth_date: "1990-01-01",
    });

    expect(await syncPaymentFromMp(mpPayment(booking))).toMatchObject({ ok: true, result: "no_place" });
    expect(await bookingStatus(booking)).toBe("pending");
  });

  it("un pago que no existe en Mercado Pago no registra nada", async () => {
    expect(await syncPaymentFromMp("1")).toEqual({ ok: false, reason: "not_found" });
  });

  it("con otra clave de pagos, la base lo rechaza y no confirma", async () => {
    const booking = await makeBooking();
    const id = mpPayment(booking);
    const key = process.env.PAYMENT_SYNC_KEY;
    process.env.PAYMENT_SYNC_KEY = "f".repeat(64);
    try {
      await expect(syncPaymentFromMp(id)).rejects.toThrow(/record_payment falló \(42501\)/);
    } finally {
      process.env.PAYMENT_SYNC_KEY = key;
    }
    expect(await bookingStatus(booking)).toBe("pending");
  });

  it("sin configuración no consulta a Mercado Pago", async () => {
    const calls = mpCalls.length;
    const key = process.env.PAYMENT_SYNC_KEY;
    delete process.env.PAYMENT_SYNC_KEY;
    try {
      await expect(syncPaymentFromMp("123")).rejects.toThrow(/PAYMENT_SYNC_KEY/);
    } finally {
      process.env.PAYMENT_SYNC_KEY = key;
    }
    expect(mpCalls.length).toBe(calls);
  });
});
