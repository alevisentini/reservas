import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, serviceClient } from "./helpers";

// Decidido el 18/12: las reservas sin cargo se confirman solas al reservar (salvo que la propuesta
// pida aprobarlas a mano), con el mismo control de cupo atómico; y un DNI no puede estar en dos
// reservas activas de la misma salida.
const service = serviceClient();
const anon = anonClient();

const STARTS_AT = "2027-08-20T19:00:00-03:00";
let autoProposal: string;
let manualProposal: string;
let dniSeq = 52_000_000;
const nextDni = () => String(dniSeq++);
let enabledBefore = false;

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

/** Salida con una tarifa gratuita y una paga. */
async function makeOuting(opts: { capacity?: number; proposal?: string } = {}) {
  const outing = await insertOne<{ id: string }>("outings", {
    proposal_id: opts.proposal ?? autoProposal,
    starts_at: STARTS_AT,
    capacity: opts.capacity ?? 20,
    status: "published",
  });
  const free = await insertOne<{ id: string }>("fares", { outing_id: outing.id, name: "Libre", price: 0, position: 0 });
  const paid = await insertOne<{ id: string }>("fares", { outing_id: outing.id, name: "Adulto", price: 5000, position: 1 });
  return { id: outing.id, free: free.id, paid: paid.id };
}

const person = (fareId: string, dni = nextDni()) => ({
  full_name: "Ana Pérez",
  dni,
  fare_id: fareId,
  birth_date: "1985-03-10",
});

function book(outingId: string, participants: unknown[]) {
  return anon.rpc("create_booking", {
    p_outing_id: outingId,
    p_contact_name: "Ana Pérez",
    p_contact_phone: "3425123456",
    p_contact_email: "ana@example.com",
    p_participants: participants,
    p_guardian_dni: null,
    p_consent: true,
  });
}

async function booked(outingId: string, participants: unknown[]) {
  const { data, error } = await book(outingId, participants);
  if (error) throw error;
  return data as { booking_id: string; status: string; total_amount: number };
}

async function stored(id: string) {
  const { data, error } = await service
    .from("bookings")
    .select("status, confirmed_at, confirmed_by")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as { status: string; confirmed_at: string | null; confirmed_by: string | null };
}

async function confirmedPeople(outingId: string) {
  const { data, error } = await service
    .from("participants")
    .select("id, booking:bookings!inner(outing_id, status)")
    .eq("booking.outing_id", outingId)
    .eq("booking.status", "confirmed");
  if (error) throw error;
  return data.length;
}

async function setStatus(id: string, status: string) {
  const extra = status === "rejected" ? { rejection_reason: "Prueba" } : {};
  const { error } = await service.from("bookings").update({ status, ...extra }).eq("id", id);
  if (error) throw error;
}

beforeAll(async () => {
  const { data } = await service.from("app_config").select("bookings_enabled").eq("id", 1).single();
  enabledBefore = data?.bookings_enabled === true;
  await service.from("app_config").update({ bookings_enabled: true }).eq("id", 1);
  autoProposal = (await insertOne<{ id: string }>("proposals", { title: "Gratis automática" })).id;
  manualProposal = (
    await insertOne<{ id: string }>("proposals", { title: "Gratis a mano", manual_free_approval: true })
  ).id;
});

afterAll(async () => {
  await service.from("app_config").update({ bookings_enabled: enabledBefore }).eq("id", 1);
});

describe("reservas sin cargo", () => {
  it("las propuestas nuevas no piden aprobación manual", async () => {
    const p = await insertOne<{ manual_free_approval: boolean }>("proposals", { title: "Por defecto" });
    expect(p.manual_free_approval).toBe(false);
  });

  it("se confirman solas al reservar, sin quién (no la aprobó nadie)", async () => {
    const o = await makeOuting();
    const r = await booked(o.id, [person(o.free), person(o.free)]);
    expect(r).toMatchObject({ status: "confirmed", total_amount: 0 });
    const b = await stored(r.booking_id);
    expect(b.status).toBe("confirmed");
    expect(b.confirmed_at).not.toBeNull();
    expect(b.confirmed_by).toBeNull();
    expect(await confirmedPeople(o.id)).toBe(2);
  });

  it("con un precio pago, queda pendiente para pagar", async () => {
    const o = await makeOuting();
    const r = await booked(o.id, [person(o.free), person(o.paid)]);
    expect(r).toMatchObject({ status: "pending", total_amount: 5000 });
    expect((await stored(r.booking_id)).status).toBe("pending");
  });

  it("si la propuesta pide aprobarlas a mano, queda pendiente", async () => {
    const o = await makeOuting({ proposal: manualProposal });
    const r = await booked(o.id, [person(o.free)]);
    expect(r.status).toBe("pending");
    expect(await confirmedPeople(o.id)).toBe(0);
  });

  it("sin lugar para todos, no se crea", async () => {
    const o = await makeOuting({ capacity: 3 });
    await booked(o.id, [person(o.free), person(o.free)]);
    const { data, error } = await book(o.id, [person(o.free), person(o.free)]);
    expect(data).toBeNull();
    expect(error?.code).toBe("CH001");
    expect(error?.message).toMatch(/Queda 1 lugar/);
    expect(await confirmedPeople(o.id)).toBe(2);
  });

  it("dos reservas a la vez por los últimos lugares nunca superan el cupo", async () => {
    for (let round = 0; round < 3; round++) {
      const o = await makeOuting({ capacity: 3 });
      const results = await Promise.all([
        book(o.id, [person(o.free), person(o.free)]),
        book(o.id, [person(o.free), person(o.free)]),
      ]);
      const ok = results.filter((r) => !r.error);
      const failed = results.filter((r) => r.error);
      expect(ok).toHaveLength(1);
      expect(failed[0].error?.code).toBe("CH001");
      expect(await confirmedPeople(o.id)).toBe(2);
    }
  });
});

describe("DNI repetido en la misma salida", () => {
  it("rechaza un DNI que ya está en una reserva pendiente o confirmada", async () => {
    const o = await makeOuting();
    const dni = nextDni();
    await booked(o.id, [person(o.paid, dni)]); // pendiente
    const { error } = await book(o.id, [person(o.free), person(o.free, dni)]);
    expect(error?.code).toBe("CH001");
    expect(error?.message).toBe(`El DNI ${dni} ya tiene una reserva para esta salida.`);

    const other = nextDni();
    await booked(o.id, [person(o.free, other)]); // confirmada sola
    const again = await book(o.id, [person(o.paid, other)]);
    expect(again.error?.message).toBe(`El DNI ${other} ya tiene una reserva para esta salida.`);
  });

  it("vale si la otra reserva está rechazada o cancelada, o es de otra salida", async () => {
    const o = await makeOuting();
    const dni = nextDni();
    const first = await booked(o.id, [person(o.paid, dni)]);
    await setStatus(first.booking_id, "rejected");
    const second = await booked(o.id, [person(o.paid, dni)]);
    await setStatus(second.booking_id, "cancelled");
    await booked(o.id, [person(o.paid, dni)]);

    const elsewhere = await makeOuting();
    await booked(elsewhere.id, [person(elsewhere.paid, dni)]);
  });
});
