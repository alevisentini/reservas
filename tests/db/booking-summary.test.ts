import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CANCELLATION_POLICY } from "../../src/lib/proposals";
import { anonClient, serviceClient } from "./helpers";

// Fase 3: booking_summary, la página "reserva recibida" de quien reservó.
const service = serviceClient();
const anon = anonClient();

const STARTS_AT = "2027-07-20T10:00:00-03:00";
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("hex");

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

let proposalId: string;
let outingId: string;
let adultFare: string;
let minorFare: string;
let dniSeq = 25_000_000;

/** Reserva cargada con la service_role con un código conocido. */
async function makeBooking(extra: Record<string, unknown> = {}) {
  const token = newToken();
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outingId,
    contact_name: "Ana Pérez",
    contact_phone: "3425123456",
    contact_email: "ana@example.com",
    status: "pending",
    total_amount: 7000,
    guardian_dni: "30111222",
    access_token_hash: hashOf(token),
    admin_notes: "nota interna",
    ...extra,
  });
  // Cargados al revés del orden de las tarifas: el resumen los ordena por tarifa.
  for (const [name, fare] of [
    ["Lola Pérez", minorFare],
    ["Ana Pérez", adultFare],
  ] as const) {
    await insertOne("participants", {
      booking_id: booking.id,
      full_name: name,
      dni: String(dniSeq++),
      fare_id: fare,
      birth_date: name === "Lola Pérez" ? "2018-05-05" : "1985-03-10",
      notes: "celíaca",
    });
  }
  return { id: booking.id, token };
}

const summary = (id: string, token: string | null) =>
  anon.rpc("booking_summary", { p_booking_id: id, p_token: token });

beforeAll(async () => {
  proposalId = (
    await insertOne<{ id: string }>("proposals", { title: "Resumen de reserva", meeting_point: "Puente Colgante" })
  ).id;
  outingId = (
    await insertOne<{ id: string }>("outings", {
      proposal_id: proposalId,
      starts_at: STARTS_AT,
      capacity: 20,
      status: "published",
    })
  ).id;
  adultFare = (
    await insertOne<{ id: string }>("fares", { outing_id: outingId, name: "Adulto", price: 7000, position: 0 })
  ).id;
  minorFare = (
    await insertOne<{ id: string }>("fares", { outing_id: outingId, name: "Menor", price: 0, position: 1 })
  ).id;
});

describe("booking_summary", () => {
  it("con el código correcto devuelve el resumen, sin datos sensibles", async () => {
    const b = await makeBooking();
    const { data, error } = await summary(b.id, b.token);
    expect(error).toBeNull();
    expect(data).toEqual({
      booking_id: b.id,
      status: "pending",
      total_amount: 7000,
      created_at: expect.any(String),
      contact_name: "Ana Pérez",
      payment: null,
      pay_block: expect.toBeOneOf([null, "closed"]), // según el interruptor de reservas
      rejection_reason: null,
      cancellation_policy: DEFAULT_CANCELLATION_POLICY,
      outing: {
        id: outingId,
        starts_at: expect.any(String),
        status: "published",
        cancellation_reason: null,
        proposal_id: proposalId,
        title: "Resumen de reserva",
        meeting_point: "Puente Colgante",
      },
      participants: [
        { full_name: "Ana Pérez", fare_name: "Adulto" },
        { full_name: "Lola Pérez", fare_name: "Menor" },
      ],
    });
    // Nada de DNI, nacimiento, aclaraciones, teléfono, email ni notas internas.
    const text = JSON.stringify(data);
    for (const secret of ["3425123456", "ana@example.com", "30111222", "nota interna", "celíaca", "2018-05-05"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("con otro código, sin código o con uno mal formado devuelve null", async () => {
    const b = await makeBooking();
    const other = await makeBooking();
    for (const token of [newToken(), other.token, null, "", b.token.toUpperCase(), `${b.token} `, hashOf(b.token)]) {
      const { data, error } = await summary(b.id, token);
      expect(error).toBeNull();
      expect(data).toBeNull();
    }
  });

  it("una reserva que no existe devuelve null", async () => {
    const { data, error } = await summary(crypto.randomUUID(), newToken());
    expect(error).toBeNull();
    expect(data).toBeNull();
  });

  it("muestra el motivo solo si está rechazada", async () => {
    const rejected = await makeBooking({ status: "rejected", rejection_reason: "Los datos no coinciden." });
    const { data } = await summary(rejected.id, rejected.token);
    expect(data).toMatchObject({ status: "rejected", rejection_reason: "Los datos no coinciden." });

    const cancelled = await makeBooking({ status: "cancelled", rejection_reason: "Nota vieja" });
    const { data: other } = await summary(cancelled.id, cancelled.token);
    expect(other).toMatchObject({ status: "cancelled", rejection_reason: null });
  });

  it("dentro de una tarifa, los participantes salen en el orden en que se cargaron", async () => {
    const token = newToken();
    const booking = await insertOne<{ id: string }>("bookings", {
      outing_id: outingId,
      contact_name: "Ana Pérez",
      contact_phone: "3425123456",
      total_amount: 21000,
      access_token_hash: hashOf(token),
    });
    for (const [position, name] of ["Zoe", "Ana", "Mía"].entries()) {
      await insertOne("participants", {
        booking_id: booking.id,
        full_name: name,
        dni: String(dniSeq++),
        fare_id: adultFare,
        birth_date: "1985-03-10",
        position,
      });
    }
    const { data } = await summary(booking.id, token);
    expect((data as { participants: { full_name: string }[] }).participants.map((p) => p.full_name)).toEqual([
      "Zoe",
      "Ana",
      "Mía",
    ]);
  });

  it("funciona con el código que devuelve create_booking", async () => {
    const { data: config } = await service.from("app_config").select("bookings_enabled").eq("id", 1).single();
    await service.from("app_config").update({ bookings_enabled: true }).eq("id", 1);
    try {
      const { data: created, error } = await anon.rpc("create_booking", {
        p_outing_id: outingId,
        p_contact_name: "Juan Gómez",
        p_contact_phone: "3425000000",
        p_contact_email: "juan@example.com",
        p_participants: [
          { full_name: "Juan Gómez", dni: String(dniSeq++), fare_id: adultFare, birth_date: "1980-01-01" },
        ],
        p_guardian_dni: null,
        p_consent: true,
      });
      expect(error).toBeNull();
      const { data } = await summary(created.booking_id, created.access_token);
      expect(data).toMatchObject({
        booking_id: created.booking_id,
        status: "pending",
        total_amount: 7000,
        participants: [{ full_name: "Juan Gómez", fare_name: "Adulto" }],
      });
    } finally {
      // Como estaban antes del test.
      await service
        .from("app_config")
        .update({ bookings_enabled: config?.bookings_enabled === true })
        .eq("id", 1);
    }
  });
});

describe("booking_summary: pago", () => {
  let enabledBefore = false;
  let payments = Date.now() * 10;

  beforeAll(async () => {
    const { data } = await service.from("app_config").select("bookings_enabled").eq("id", 1).single();
    enabledBefore = data?.bookings_enabled === true;
    await service.from("app_config").update({ bookings_enabled: true }).eq("id", 1);
  });
  afterAll(async () => {
    await service.from("app_config").update({ bookings_enabled: enabledBefore }).eq("id", 1);
  });

  async function makeOuting(extra: Record<string, unknown> = {}) {
    return (
      await insertOne<{ id: string }>("outings", {
        proposal_id: proposalId,
        starts_at: STARTS_AT,
        capacity: 20,
        status: "published",
        ...extra,
      })
    ).id;
  }

  /** Pago cargado con la service_role (como lo dejaría record_payment). */
  const pay = (bookingId: string, status: string) =>
    insertOne("payments", {
      booking_id: bookingId,
      mp_payment_id: String(payments++),
      status,
      amount: 7000,
      currency: "ARS",
    });

  async function state(b: { id: string; token: string }) {
    const { data, error } = await summary(b.id, b.token);
    if (error) throw error;
    return data as { pay_block: string | null; payment: { status: string } | null };
  }

  it("una pendiente con total y lugar se puede pagar", async () => {
    expect(await state(await makeBooking())).toMatchObject({ pay_block: null, payment: null });
  });

  it("con las reservas cerradas no se paga", async () => {
    const b = await makeBooking();
    await service.from("app_config").update({ bookings_enabled: false }).eq("id", 1);
    try {
      expect((await state(b)).pay_block).toBe("closed");
    } finally {
      await service.from("app_config").update({ bookings_enabled: true }).eq("id", 1);
    }
  });

  it("sin cargo y no pendientes no se pagan", async () => {
    expect((await state(await makeBooking({ total_amount: 0 }))).pay_block).toBe("free");
    for (const status of ["confirmed", "cancelled"]) {
      expect((await state(await makeBooking({ status }))).pay_block).toBe("not_pending");
    }
  });

  it("con un pago aprobado o en revisión no se vuelve a pagar", async () => {
    const paid = await makeBooking();
    await pay(paid.id, "rejected");
    await pay(paid.id, "approved");
    await pay(paid.id, "rejected"); // un intento posterior no tapa el aprobado
    expect(await state(paid)).toMatchObject({ pay_block: "paid", payment: { status: "approved" } });

    for (const status of ["in_process", "authorized", "in_mediation"]) {
      const b = await makeBooking();
      await pay(b.id, status);
      expect(await state(b)).toMatchObject({ pay_block: "in_review", payment: { status } });
    }

    // Un intento rechazado después no tapa el que está en revisión (si no, diría "intentá de nuevo" sin botón).
    const reviewed = await makeBooking();
    await pay(reviewed.id, "in_process");
    await pay(reviewed.id, "rejected");
    expect(await state(reviewed)).toMatchObject({ pay_block: "in_review", payment: { status: "in_process" } });
  });

  it("después de un pago rechazado o sin terminar se puede intentar de nuevo", async () => {
    for (const status of ["rejected", "cancelled", "pending"]) {
      const b = await makeBooking();
      await pay(b.id, status);
      expect(await state(b)).toMatchObject({ pay_block: null, payment: { status, status_detail: "" } });
    }
  });

  it("salida cancelada o que ya empezó", async () => {
    const outing = await makeOuting();
    const cancelled = await makeBooking({ outing_id: outing });
    await service.from("outings").update({ status: "cancelled" }).eq("id", outing);
    expect((await state(cancelled)).pay_block).toBe("outing_unavailable");

    const started = await makeBooking({ outing_id: await makeOuting({ starts_at: "2020-01-01T10:00:00-03:00" }) });
    expect((await state(started)).pay_block).toBe("started");
  });

  it("una salida cerrada con lugar se puede pagar", async () => {
    const b = await makeBooking({ outing_id: await makeOuting({ status: "closed" }) });
    expect((await state(b)).pay_block).toBeNull();
  });

  it("sin lugar para todos sus participantes (por confirmadas) no se paga", async () => {
    const outing = await makeOuting({ capacity: 3 });
    await makeBooking({ outing_id: outing, status: "confirmed" }); // 2 lugares
    const b = await makeBooking({ outing_id: outing }); // 2 participantes, queda 1
    expect((await state(b)).pay_block).toBe("no_place");
  });

  it("payment_block no se puede llamar desde la API", async () => {
    const b = await makeBooking();
    const { error } = await anon.rpc("payment_block", { p_booking_id: b.id });
    expect(error).not.toBeNull();
  });
});
