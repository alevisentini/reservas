import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

// Fase 4: confirmar una reserva con control de cupo atómico (regla crítica 2).
const service = serviceClient();
const anon = anonClient();

let admin: SupabaseClient;
let adminId: string;
let notAdmin: SupabaseClient;
let proposalId: string;
let dniSeq = 30_000_000;

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function makeOuting(capacity: number, status = "published") {
  const outing = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-08-10T10:00:00-03:00",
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

async function makeBooking(outing: { id: string; fare: string }, people: number, status = "pending") {
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outing.id,
    contact_name: "Contacto",
    contact_phone: "3425000000",
    status,
    total_amount: 7000 * people,
    access_token_hash: "test",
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

async function bookingRow(id: string) {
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
    .select("id, bookings!inner(outing_id, status)")
    .eq("bookings.outing_id", outingId)
    .eq("bookings.status", "confirmed");
  if (error) throw error;
  return data.length;
}

const approve = (client: SupabaseClient, id: string) =>
  client.rpc("approve_booking", { p_booking_id: id });

beforeAll(async () => {
  ({ client: admin, userId: adminId } = await userClient({ admin: true }));
  ({ client: notAdmin } = await userClient({ admin: false }));
  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Aprobar reservas" })).id;
});

describe("approve_booking", () => {
  it("confirma una pendiente con lugar y registra quién y cuándo", async () => {
    const outing = await makeOuting(5);
    const id = await makeBooking(outing, 3);

    const { error } = await approve(admin, id);
    expect(error).toBeNull();

    const row = await bookingRow(id);
    expect(row.status).toBe("confirmed");
    expect(row.confirmed_by).toBe(adminId);
    expect(row.confirmed_at).not.toBeNull();

    const { data: audit } = await service
      .from("booking_audit")
      .select("changed_by, new_data")
      .eq("booking_id", id)
      .eq("table_name", "bookings");
    expect(audit).toHaveLength(1);
    expect(audit![0].changed_by).toBe(adminId);
    expect((audit![0].new_data as { status: string }).status).toBe("confirmed");
  });

  it("llena el cupo justo", async () => {
    const outing = await makeOuting(4);
    await makeBooking(outing, 2, "confirmed");
    const id = await makeBooking(outing, 2);

    expect((await approve(admin, id)).error).toBeNull();
    expect(await confirmedPeople(outing.id)).toBe(4);
  });

  it("bloquea si no alcanza el cupo y dice cuántos faltan", async () => {
    const outing = await makeOuting(4);
    await makeBooking(outing, 3, "confirmed");
    const id = await makeBooking(outing, 3);

    const { error } = await approve(admin, id);
    expect(error?.code).toBe("CH002");
    expect(error?.message).toBe("Faltan 2 lugares: la salida tiene 1 libres y la reserva es de 3.");
    expect((await bookingRow(id)).status).toBe("pending");
  });

  it("las pendientes no ocupan cupo", async () => {
    const outing = await makeOuting(2);
    await makeBooking(outing, 2);
    await makeBooking(outing, 2);
    const id = await makeBooking(outing, 2);

    expect((await approve(admin, id)).error).toBeNull();
  });

  it("solo aprueba pendientes", async () => {
    const outing = await makeOuting(10);
    for (const status of ["confirmed", "cancelled"]) {
      const id = await makeBooking(outing, 1, status);
      const { error } = await approve(admin, id);
      expect(error?.code).toBe("CH001");
      expect(error?.message).toBe("Solo se pueden aprobar reservas pendientes.");
    }
    const missing = await approve(admin, crypto.randomUUID());
    expect(missing.error?.message).toBe("No encontramos esa reserva.");
  });

  it("no confirma reservas de una salida cancelada", async () => {
    const outing = await makeOuting(10);
    const id = await makeBooking(outing, 1);
    await service.from("outings").update({ status: "cancelled" }).eq("id", outing.id);

    const { error } = await approve(admin, id);
    expect(error?.code).toBe("CH003");
    expect(error?.message).toBe("La salida está cancelada: no se puede confirmar la reserva.");
    expect((await bookingRow(id)).status).toBe("pending");
  });

  it("confirma en una salida cerrada si hay lugar", async () => {
    const outing = await makeOuting(10, "closed");
    const id = await makeBooking(outing, 1);
    expect((await approve(admin, id)).error).toBeNull();
  });

  it("solo el admin", async () => {
    const outing = await makeOuting(10);
    const id = await makeBooking(outing, 1);

    expect((await approve(notAdmin, id)).error?.code).toBe("42501");
    expect((await approve(anon, id)).error).not.toBeNull();
    expect((await bookingRow(id)).status).toBe("pending");
  });

  it("un update directo del admin también controla el cupo", async () => {
    const outing = await makeOuting(2);
    await makeBooking(outing, 2, "confirmed");
    const id = await makeBooking(outing, 1);

    const { error } = await admin.from("bookings").update({ status: "confirmed" }).eq("id", id);
    expect(error?.code).toBe("CH002");
    expect((await bookingRow(id)).status).toBe("pending");
  });

  it("mover una confirmada a otra salida también controla el cupo", async () => {
    const full = await makeOuting(1);
    await makeBooking(full, 1, "confirmed");
    const other = await makeOuting(5);
    const id = await makeBooking(other, 1);
    expect((await approve(admin, id)).error).toBeNull();

    const { error } = await admin.from("bookings").update({ outing_id: full.id }).eq("id", id);
    expect(error?.code).toBe("CH002");
  });
});

describe("approve_booking en paralelo", () => {
  it("dos aprobaciones simultáneas nunca superan el cupo", async () => {
    for (let round = 0; round < 10; round++) {
      const outing = await makeOuting(3);
      const a = await makeBooking(outing, 2);
      const b = await makeBooking(outing, 2);

      const results = await Promise.all([approve(admin, a), approve(admin, b)]);
      const ok = results.filter((r) => r.error === null);
      const failed = results.filter((r) => r.error !== null);

      expect(ok).toHaveLength(1);
      expect(failed[0].error?.code).toBe("CH002");
      expect(await confirmedPeople(outing.id)).toBe(2);
    }
  });

  it("bajar el cupo y aprobar a la vez nunca deja más confirmados que cupo", async () => {
    for (let round = 0; round < 10; round++) {
      const outing = await makeOuting(4);
      await makeBooking(outing, 2, "confirmed");
      const id = await makeBooking(outing, 2);

      const [lower, approval] = await Promise.all([
        admin.from("outings").update({ capacity: 2 }).eq("id", outing.id),
        approve(admin, id),
      ]);

      // Gana el que llega primero al bloqueo; el otro se rechaza.
      expect([lower.error, approval.error].filter((e) => e !== null)).toHaveLength(1);
      const { data } = await service.from("outings").select("capacity").eq("id", outing.id).single();
      expect(await confirmedPeople(outing.id)).toBeLessThanOrEqual(data!.capacity);
    }
  });
});
