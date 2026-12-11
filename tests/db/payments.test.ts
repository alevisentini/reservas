import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, installPaymentSyncKey, serviceClient, userClient } from "./helpers";

// Fase 4: record_payment registra lo que la app consultó a Mercado Pago y, si el pago
// quedó aprobado, confirma la reserva con el mismo control de cupo que el admin.
const service = serviceClient();
const anon = anonClient();

let key: string;
let admin: SupabaseClient;
let proposalId: string;
let dniSeq = 40_000_000;
let paymentSeq = Date.now() * 10;
const nextPaymentId = () => String(paymentSeq++);

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function makeOuting(capacity = 10, status = "published") {
  const outing = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-09-01T10:00:00-03:00",
    capacity,
    status,
  });
  const fare = await insertOne<{ id: string }>("fares", {
    outing_id: outing.id,
    name: "Adulto",
    price: 7000,
    position: 0,
  });
  return { id: outing.id, fare: fare.id };
}

async function makeBooking(outing: { id: string; fare: string }, people = 1, status = "pending") {
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outing.id,
    contact_name: "Contacto",
    contact_phone: "3425000000",
    status,
    total_amount: 7000 * people,
    access_token_hash: "test",
    ...(status === "rejected" ? { rejection_reason: "Motivo" } : {}),
  });
  for (let i = 0; i < people; i++) {
    await insertOne("participants", {
      booking_id: booking.id,
      full_name: `P${i}`,
      dni: String(dniSeq++),
      fare_id: outing.fare,
      birth_date: "1990-01-01",
    });
  }
  return booking.id;
}

type Payment = {
  id?: string;
  booking?: string;
  status?: string;
  amount?: number;
  currency?: string;
  key?: string | null;
};

function record(p: Payment, client: SupabaseClient = anon) {
  return client.rpc("record_payment", {
    p_key: p.key === undefined ? key : p.key,
    p_mp_payment_id: p.id ?? nextPaymentId(),
    p_booking_id: p.booking ?? crypto.randomUUID(),
    p_status: p.status ?? "approved",
    p_status_detail: p.status === "rejected" ? "cc_rejected_insufficient_amount" : "accredited",
    p_amount: p.amount ?? 7000,
    p_currency: p.currency ?? "ARS",
    p_payment_method: "visa",
    p_approved_at: (p.status ?? "approved") === "approved" ? new Date().toISOString() : null,
  });
}

async function result(p: Payment) {
  const { data, error } = await record(p);
  if (error) throw error;
  return (data as { result: string }).result;
}

async function statusOf(id: string) {
  const { data } = await service.from("bookings").select("status, confirmed_by").eq("id", id).single();
  return data as { status: string; confirmed_by: string | null };
}

async function paymentsOf(id: string) {
  const { data } = await service.from("payments").select("*").eq("booking_id", id);
  return data as { mp_payment_id: string; status: string; amount: number }[];
}

beforeAll(async () => {
  key = await installPaymentSyncKey();
  ({ client: admin } = await userClient({ admin: true }));
  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Pagos" })).id;
});

describe("record_payment", () => {
  it("sin la clave correcta no registra nada", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);

    for (const wrong of [null, "", "otra", key.slice(0, -1) + "0", key.toUpperCase()]) {
      if (wrong === key) continue;
      const { error } = await record({ booking, key: wrong });
      expect(error?.code).toBe("42501");
    }
    expect(await paymentsOf(booking)).toHaveLength(0);
    expect((await statusOf(booking)).status).toBe("pending");
  });

  it("un pago aprobado por el total confirma la reserva, sin usuario", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    const id = nextPaymentId();

    expect(await result({ id, booking })).toBe("confirmed");
    expect(await statusOf(booking)).toEqual({ status: "confirmed", confirmed_by: null });
    const payments = await paymentsOf(booking);
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ mp_payment_id: id, status: "approved" });
  });

  it("el mismo aviso repetido no duplica el pago", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    const id = nextPaymentId();

    expect(await result({ id, booking })).toBe("confirmed");
    expect(await result({ id, booking })).toBe("already_confirmed");
    expect(await paymentsOf(booking)).toHaveLength(1);
  });

  it("un pago en proceso queda registrado y confirma cuando se aprueba", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    const id = nextPaymentId();

    expect(await result({ id, booking, status: "in_process" })).toBe("recorded");
    expect((await statusOf(booking)).status).toBe("pending");

    expect(await result({ id, booking, status: "approved" })).toBe("confirmed");
    const payments = await paymentsOf(booking);
    expect(payments).toHaveLength(1);
    expect(payments[0].status).toBe("approved");
  });

  it("un pago rechazado deja la reserva pendiente y se puede pagar de nuevo", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);

    expect(await result({ booking, status: "rejected" })).toBe("recorded");
    expect((await statusOf(booking)).status).toBe("pending");
    expect(await result({ booking })).toBe("confirmed");
    expect(await paymentsOf(booking)).toHaveLength(2);
  });

  it("otro monto u otra moneda no confirman", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);

    expect(await result({ booking, amount: 6999 })).toBe("mismatch");
    expect(await result({ booking, amount: 7000.5 })).toBe("mismatch");
    expect(await result({ booking, currency: "USD" })).toBe("mismatch");
    expect((await statusOf(booking)).status).toBe("pending");
    expect(await paymentsOf(booking)).toHaveLength(3);
  });

  it("pagada sin lugar: queda pendiente con el pago registrado", async () => {
    const outing = await makeOuting(2);
    await makeBooking(outing, 2, "confirmed");
    const booking = await makeBooking(outing);

    expect(await result({ booking })).toBe("no_place");
    expect((await statusOf(booking)).status).toBe("pending");
    expect(await paymentsOf(booking)).toHaveLength(1);
  });

  it("salida cancelada: no confirma", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    await service.from("outings").update({ status: "cancelled" }).eq("id", outing.id);

    expect(await result({ booking })).toBe("not_confirmable");
    expect((await statusOf(booking)).status).toBe("pending");
  });

  it("reserva rechazada o cancelada: registra el pago y no la toca", async () => {
    const outing = await makeOuting();
    for (const status of ["rejected", "cancelled"]) {
      const booking = await makeBooking(outing, 1, status);
      expect(await result({ booking })).toBe("not_pending");
      expect((await statusOf(booking)).status).toBe(status);
      expect(await paymentsOf(booking)).toHaveLength(1);
    }
  });

  it("segundo pago aprobado de una reserva ya confirmada", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    expect(await result({ booking })).toBe("confirmed");
    expect(await result({ booking })).toBe("already_confirmed");
    expect(await paymentsOf(booking)).toHaveLength(2);
  });

  it("referencia que no es una reserva: no guarda nada", async () => {
    const id = nextPaymentId();
    expect(await result({ id, booking: crypto.randomUUID() })).toBe("unknown_booking");
    const { data } = await service.from("payments").select("id").eq("mp_payment_id", id);
    expect(data).toHaveLength(0);
  });

  it("un pago no se puede mover a otra reserva", async () => {
    const outing = await makeOuting();
    const first = await makeBooking(outing);
    const second = await makeBooking(outing);
    const id = nextPaymentId();

    expect(await result({ id, booking: first, status: "in_process" })).toBe("recorded");
    const { error } = await record({ id, booking: second });
    expect(error).not.toBeNull();
    expect(await paymentsOf(second)).toHaveLength(0);
    expect((await statusOf(second)).status).toBe("pending");
  });

  it("dos pagos simultáneos por el último lugar: uno confirma y el otro queda sin lugar", async () => {
    for (let round = 0; round < 5; round++) {
      const outing = await makeOuting(1);
      const a = await makeBooking(outing);
      const b = await makeBooking(outing);

      const results = (await Promise.all([result({ booking: a }), result({ booking: b })])).sort();
      expect(results).toEqual(["confirmed", "no_place"]);
    }
  });
});

describe("permisos de pagos", () => {
  it("el público no lee pagos ni cambia la clave", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    await result({ booking });

    const read = await anon.from("payments").select("id").eq("booking_id", booking);
    expect(read.data ?? []).toHaveLength(0);

    const setKey = await anon.rpc("set_payment_sync_key", { p_key_hash: "a".repeat(64) });
    expect(setKey.error).not.toBeNull();
    const setKeyAdmin = await admin.rpc("set_payment_sync_key", { p_key_hash: "a".repeat(64) });
    expect(setKeyAdmin.error).not.toBeNull();

    // La clave sigue siendo la de los tests.
    expect(await result({ booking: await makeBooking(outing) })).toBe("confirmed");
  });

  it("el admin lee los pagos pero no los escribe", async () => {
    const outing = await makeOuting();
    const booking = await makeBooking(outing);
    await result({ booking });

    const { data } = await admin.from("payments").select("id, status").eq("booking_id", booking);
    expect(data).toHaveLength(1);

    const insert = await admin.from("payments").insert({
      booking_id: booking,
      mp_payment_id: nextPaymentId(),
      status: "approved",
      amount: 7000,
      currency: "ARS",
    });
    expect(insert.error).not.toBeNull();

    const update = await admin.from("payments").update({ amount: 1 }).eq("booking_id", booking).select();
    expect(update.data ?? []).toHaveLength(0);
  });

  it("la tabla de la clave no está expuesta en la API", async () => {
    for (const client of [anon, admin]) {
      const { data, error } = await client.schema("private").from("payment_sync_key").select("*");
      expect(data).toBeNull();
      expect(error).not.toBeNull();
    }
  });
});
