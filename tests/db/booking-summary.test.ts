import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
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
      receipt_uploaded: false,
      rejection_reason: null,
      outing: {
        id: outingId,
        starts_at: expect.any(String),
        status: "published",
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

  it("muestra el motivo solo si está rechazada, y si llegó el comprobante", async () => {
    const rejected = await makeBooking({
      status: "rejected",
      rejection_reason: "El comprobante no se lee.",
      receipt_path: "x/comprobante.jpg",
      operation_number: `op-${newToken().slice(0, 12)}`,
    });
    const { data } = await summary(rejected.id, rejected.token);
    expect(data).toMatchObject({
      status: "rejected",
      rejection_reason: "El comprobante no se lee.",
      receipt_uploaded: true,
    });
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
        p_contact_email: null,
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
