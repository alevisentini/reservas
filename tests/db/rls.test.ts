import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

type Seed = {
  proposalId: string;
  draftProposalId: string;
  publishedOutingId: string;
  draftOutingId: string;
  fareId: string;
  confirmedBookingId: string;
  pendingBookingId: string;
};

const service = serviceClient();
const anon = anonClient();
let admin: SupabaseClient;
let adminId: string;
let stranger: SupabaseClient;
let seed: Seed;

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function insertBooking(outingId: string, fareId: string, status: string, people: number) {
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outingId,
    contact_name: "Contacto de prueba",
    contact_phone: "3425000000",
    status,
    total_amount: 7000 * people,
    access_token_hash: "test",
  });
  for (let i = 0; i < people; i++) {
    await insertOne("participants", {
      booking_id: booking.id,
      full_name: `Participante ${i + 1}`,
      dni: `3000000${i}`,
      fare_id: fareId,
      birth_date: "1990-01-01",
    });
  }
  return booking.id;
}

beforeAll(async () => {
  ({ client: admin, userId: adminId } = await userClient({ admin: true }));
  ({ client: stranger } = await userClient({ admin: false }));

  const proposal = await insertOne<{ id: string }>("proposals", { title: "Propuesta publicada" });
  const draftProposal = await insertOne<{ id: string }>("proposals", { title: "Propuesta borrador" });
  const published = await insertOne<{ id: string }>("outings", {
    proposal_id: proposal.id,
    starts_at: "2027-03-20T21:00:00-03:00",
    capacity: 10,
    status: "published",
  });
  const draft = await insertOne<{ id: string }>("outings", {
    proposal_id: draftProposal.id,
    starts_at: "2027-03-27T21:00:00-03:00",
    capacity: 10,
    status: "draft",
  });
  const fare = await insertOne<{ id: string }>("fares", {
    outing_id: published.id,
    name: "Adulto",
    price: 7000,
  });

  seed = {
    proposalId: proposal.id,
    draftProposalId: draftProposal.id,
    publishedOutingId: published.id,
    draftOutingId: draft.id,
    fareId: fare.id,
    confirmedBookingId: await insertBooking(published.id, fare.id, "confirmed", 3),
    pendingBookingId: await insertBooking(published.id, fare.id, "pending", 4),
  };
});

describe("público (anon)", () => {
  it("ve salidas publicadas pero no borradores", async () => {
    // Filtrado por los ids del test: la API corta en 1000 filas y la base local acumula salidas.
    const { data, error } = await anon
      .from("outings")
      .select("id")
      .in("id", [seed.publishedOutingId, seed.draftOutingId]);
    expect(error).toBeNull();
    const ids = data!.map((o) => o.id);
    expect(ids).toContain(seed.publishedOutingId);
    expect(ids).not.toContain(seed.draftOutingId);
  });

  it("no ve propuestas sin salidas publicadas", async () => {
    const { data } = await anon
      .from("proposals")
      .select("id")
      .in("id", [seed.proposalId, seed.draftProposalId]);
    const ids = data!.map((p) => p.id);
    expect(ids).toContain(seed.proposalId);
    expect(ids).not.toContain(seed.draftProposalId);
  });

  it("no puede leer reservas, participantes ni el registro de cambios", async () => {
    for (const table of ["bookings", "participants", "booking_audit"]) {
      const { data } = await anon.from(table).select("*");
      expect(data ?? []).toHaveLength(0);
    }
  });

  it("no puede insertar reservas directamente", async () => {
    const { error } = await anon.from("bookings").insert({
      outing_id: seed.publishedOutingId,
      contact_name: "Intruso",
      contact_phone: "3425111111",
      total_amount: 0,
      access_token_hash: "x",
    });
    expect(error).not.toBeNull();
  });

  it("no puede modificar salidas ni la configuración", async () => {
    await anon.from("outings").update({ capacity: 9999 }).eq("id", seed.publishedOutingId);
    await anon.from("app_config").update({ transfer_alias: "alias.falso" }).eq("id", 1);
    const { data: outing } = await service
      .from("outings")
      .select("capacity")
      .eq("id", seed.publishedOutingId)
      .single();
    const { data: config } = await service.from("app_config").select("transfer_alias").single();
    expect(outing!.capacity).toBe(10);
    expect(config!.transfer_alias).not.toBe("alias.falso");
  });

  it("lee la configuración pública (alias y titular)", async () => {
    const { data, error } = await anon.from("app_config").select("transfer_alias, transfer_holder");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });
});

describe("cupo disponible", () => {
  it("descuenta solo participantes de reservas confirmadas", async () => {
    const { data, error } = await anon.rpc("outing_availability").eq("outing_id", seed.publishedOutingId);
    expect(error).toBeNull();
    const row = data!.find((r: { outing_id: string }) => r.outing_id === seed.publishedOutingId);
    // cupo 10, 3 confirmados, 4 pendientes (no descuentan)
    expect(row).toMatchObject({ capacity: 10, confirmed: 3, available: 7 });
    // solo conteos, ningún dato de personas
    expect(Object.keys(row).sort()).toEqual(["available", "capacity", "confirmed", "outing_id"]);
  });

  it("no informa salidas en borrador", async () => {
    const { data } = await anon.rpc("outing_availability").eq("outing_id", seed.draftOutingId);
    const ids = data!.map((r: { outing_id: string }) => r.outing_id);
    expect(ids).not.toContain(seed.draftOutingId);
  });
});

describe("usuario logueado que no es admin", () => {
  it("no puede leer reservas ni participantes", async () => {
    for (const table of ["bookings", "participants"]) {
      const { data } = await stranger.from(table).select("*");
      expect(data ?? []).toHaveLength(0);
    }
  });

  it("no puede volverse admin", async () => {
    const {
      data: { user },
    } = await stranger.auth.getUser();
    const { error } = await stranger.from("admins").insert({ user_id: user!.id });
    expect(error).not.toBeNull();
    const { data } = await stranger.rpc("is_admin");
    expect(data).toBe(false);
  });
});

describe("admin", () => {
  it("es reconocido por la base", async () => {
    const { data } = await admin.rpc("is_admin");
    expect(data).toBe(true);
  });

  it("lee reservas y participantes", async () => {
    const { data, error } = await admin
      .from("participants")
      .select("id, dni")
      .eq("booking_id", seed.confirmedBookingId);
    expect(error).toBeNull();
    expect(data).toHaveLength(3);
  });

  it("deja registro de quién y cuándo al modificar una reserva confirmada", async () => {
    const { error } = await admin
      .from("bookings")
      .update({ admin_notes: "Cambio de prueba" })
      .eq("id", seed.confirmedBookingId);
    expect(error).toBeNull();

    const { data: audit } = await admin
      .from("booking_audit")
      .select("changed_by, changed_at, action, old_data, new_data")
      .eq("booking_id", seed.confirmedBookingId)
      .eq("table_name", "bookings");
    expect(audit).toHaveLength(1);
    expect(audit![0].changed_by).toBe(adminId);
    expect(audit![0].action).toBe("update");
    expect(audit![0].old_data.admin_notes).toBe("");
    expect(audit![0].new_data.admin_notes).toBe("Cambio de prueba");
  });

  it("no puede borrar ni editar el registro de cambios", async () => {
    await admin.from("booking_audit").delete().eq("booking_id", seed.confirmedBookingId);
    const { data } = await service
      .from("booking_audit")
      .select("id")
      .eq("booking_id", seed.confirmedBookingId);
    expect(data!.length).toBeGreaterThan(0);
  });

  it("el número de operación no se puede repetir", async () => {
    // Único por corrida: los tests no reinician la base entre ejecuciones.
    const operation = `OP-${crypto.randomUUID()}`;
    const { error: first } = await admin
      .from("bookings")
      .update({ operation_number: operation })
      .eq("id", seed.confirmedBookingId);
    expect(first).toBeNull();
    const { error: second } = await admin
      .from("bookings")
      .update({ operation_number: operation })
      .eq("id", seed.pendingBookingId);
    expect(second).not.toBeNull();
  });
});
