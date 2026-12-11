import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

const service = serviceClient();
const anon = anonClient();
let admin: SupabaseClient;
let stranger: SupabaseClient;
let proposalId: string;

type Fare = { id?: string; name: string; price: number };

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

const save = (
  client: SupabaseClient,
  args: { id?: string | null; startsAt?: string; capacity?: number; fares: Fare[] },
) =>
  client.rpc("save_outing", {
    p_outing_id: args.id ?? null,
    p_proposal_id: proposalId,
    p_starts_at: args.startsAt ?? "2027-05-08T21:00:00-03:00",
    p_capacity: args.capacity ?? 20,
    p_fares: args.fares,
  });

async function faresOf(outingId: string) {
  const { data } = await service
    .from("fares")
    .select("id, name, price, position")
    .eq("outing_id", outingId)
    .order("position");
  return data!;
}

async function confirmBooking(outingId: string, fareId: string, people: number) {
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outingId,
    contact_name: "Contacto",
    contact_phone: "3425000000",
    status: "confirmed",
    total_amount: 0,
    access_token_hash: "test",
  });
  for (let i = 0; i < people; i++) {
    await insertOne("participants", {
      booking_id: booking.id,
      full_name: `P${i}`,
      dni: `3000000${i}`,
      fare_id: fareId,
      birth_date: "1990-01-01",
    });
  }
}

beforeAll(async () => {
  ({ client: admin } = await userClient({ admin: true }));
  ({ client: stranger } = await userClient({ admin: false }));
  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Editor de salidas" })).id;
});

describe("save_outing: crear", () => {
  it("crea la salida en borrador con sus tarifas en orden", async () => {
    const { data: id, error } = await save(admin, {
      capacity: 30,
      fares: [
        { name: "Adulto", price: 7000 },
        { name: "Menor", price: 0 },
      ],
    });
    expect(error).toBeNull();
    const { data: outing } = await service.from("outings").select("*").eq("id", id).single();
    expect(outing).toMatchObject({ proposal_id: proposalId, capacity: 30, status: "draft" });
    expect(await faresOf(id)).toMatchObject([
      { name: "Adulto", price: 7000, position: 0 },
      { name: "Menor", price: 0, position: 1 },
    ]);
  });

  it("puede crearse sin tarifas (queda en borrador)", async () => {
    const { error } = await save(admin, { fares: [] });
    expect(error).toBeNull();
  });

  it("no acepta tarifas con id al crear", async () => {
    const { data: other } = await save(admin, { fares: [{ name: "X", price: 1 }] });
    const [fare] = await faresOf(other);
    const { error } = await save(admin, { fares: [{ id: fare.id, name: "X", price: 1 }] });
    expect(error?.message).toMatch(/inválidas/);
  });
});

describe("save_outing: editar", () => {
  it("renombra, cambia precio, reordena, agrega y quita tarifas", async () => {
    const { data: id } = await save(admin, {
      fares: [
        { name: "Adulto", price: 7000 },
        { name: "Menor", price: 4500 },
        { name: "Jubilado", price: 5000 },
      ],
    });
    const [adulto, menor] = await faresOf(id);
    const { error } = await save(admin, {
      id,
      startsAt: "2027-05-15T20:30:00-03:00",
      capacity: 25,
      fares: [
        { id: menor.id, name: "Menor (hasta 12)", price: 4000 },
        { id: adulto.id, name: "Adulto", price: 8000 },
        { name: "Con degustación", price: 9500 },
      ],
    });
    expect(error).toBeNull();
    expect(await faresOf(id)).toMatchObject([
      { id: menor.id, name: "Menor (hasta 12)", price: 4000, position: 0 },
      { id: adulto.id, name: "Adulto", price: 8000, position: 1 },
      { name: "Con degustación", price: 9500, position: 2 },
    ]);
    const { data: outing } = await service.from("outings").select("capacity, starts_at").eq("id", id).single();
    expect(outing!.capacity).toBe(25);
    expect(new Date(outing!.starts_at).toISOString()).toBe("2027-05-15T23:30:00.000Z");
  });

  it("no quita una tarifa que ya eligieron participantes, y no cambia nada", async () => {
    const { data: id } = await save(admin, {
      capacity: 20,
      fares: [
        { name: "Adulto", price: 7000 },
        { name: "Menor", price: 4500 },
      ],
    });
    const [adulto, menor] = await faresOf(id);
    await confirmBooking(id, menor.id, 1);

    const { error } = await save(admin, {
      id,
      capacity: 15,
      fares: [{ id: adulto.id, name: "Adulto", price: 9999 }],
    });
    expect(error?.message).toMatch(/"Menor" ya la eligieron participantes/);
    // atómico: ni el cupo ni el precio cambiaron
    const { data: outing } = await service.from("outings").select("capacity").eq("id", id).single();
    expect(outing!.capacity).toBe(20);
    expect((await faresOf(id)).map((f) => [f.name, f.price])).toEqual([
      ["Adulto", 7000],
      ["Menor", 4500],
    ]);
  });

  it("sí permite cambiar el precio de una tarifa ya elegida", async () => {
    const { data: id } = await save(admin, { fares: [{ name: "Adulto", price: 7000 }] });
    const [adulto] = await faresOf(id);
    await confirmBooking(id, adulto.id, 1);
    const { error } = await save(admin, {
      id,
      fares: [{ id: adulto.id, name: "Adulto", price: 8000 }],
    });
    expect(error).toBeNull();
    expect((await faresOf(id))[0].price).toBe(8000);
  });

  it("no acepta tarifas de otra salida", async () => {
    const { data: a } = await save(admin, { fares: [{ name: "A", price: 1 }] });
    const { data: b } = await save(admin, { fares: [{ name: "B", price: 1 }] });
    const [fareB] = await faresOf(b);
    const { error } = await save(admin, { id: a, fares: [{ id: fareB.id, name: "B", price: 1 }] });
    expect(error?.message).toMatch(/inválidas/);
  });

  it("una salida publicada no puede quedarse sin tarifas", async () => {
    const { data: id } = await save(admin, { fares: [{ name: "Adulto", price: 7000 }] });
    await service.from("outings").update({ status: "published" }).eq("id", id);
    const { error } = await save(admin, { id, fares: [] });
    expect(error?.message).toMatch(/al menos una tarifa/);
    expect(await faresOf(id)).toHaveLength(1);
  });
});

describe("cupo y confirmados", () => {
  let id: string;

  beforeAll(async () => {
    const { data } = await save(admin, { capacity: 10, fares: [{ name: "Adulto", price: 7000 }] });
    id = data;
    const [fare] = await faresOf(id);
    await confirmBooking(id, fare.id, 3);
    // una pendiente no cuenta
    await insertOne("bookings", {
      outing_id: id,
      contact_name: "Pendiente",
      contact_phone: "3425000001",
      status: "pending",
      total_amount: 0,
      access_token_hash: "test",
    });
  });

  it("no deja bajar el cupo por debajo de los confirmados", async () => {
    const fares = (await faresOf(id)).map(({ id: fid, name, price }) => ({ id: fid, name, price }));
    const { error } = await save(admin, { id, capacity: 2, fares });
    expect(error?.message).toMatch(/Ya hay 3 lugares confirmados/);
  });

  it("deja bajarlo justo a los confirmados", async () => {
    const fares = (await faresOf(id)).map(({ id: fid, name, price }) => ({ id: fid, name, price }));
    const { error } = await save(admin, { id, capacity: 3, fares });
    expect(error).toBeNull();
  });

  it("la regla vale también actualizando la tabla directamente", async () => {
    const { error } = await admin.from("outings").update({ capacity: 1 }).eq("id", id);
    expect(error?.message).toMatch(/Ya hay 3 lugares confirmados/);
    const { data } = await service.from("outings").select("capacity").eq("id", id).single();
    expect(data!.capacity).toBe(3);
  });
});

describe("save_outing: fechas, estados y datos inválidos", () => {
  it("no acepta una fecha pasada, ni al crear ni al editar", async () => {
    const { error } = await save(admin, { startsAt: "2020-01-01T21:00:00-03:00", fares: [] });
    expect(error?.message).toMatch(/ya pasó/);
    const { data: id } = await save(admin, { fares: [] });
    const { error: e2 } = await save(admin, { id, startsAt: "2020-01-01T21:00:00-03:00", fares: [] });
    expect(e2?.message).toMatch(/ya pasó/);
  });

  it("no edita una salida cancelada", async () => {
    const { data: id } = await save(admin, { capacity: 20, fares: [{ name: "A", price: 1 }] });
    await service.from("outings").update({ status: "cancelled" }).eq("id", id);
    const { error } = await save(admin, { id, capacity: 30, fares: [] });
    expect(error?.message).toMatch(/cancelada no se edita/);
    const { data } = await service.from("outings").select("capacity").eq("id", id).single();
    expect(data!.capacity).toBe(20);
  });

  it("no edita una salida que ya pasó", async () => {
    const past = await insertOne<{ id: string }>("outings", {
      proposal_id: proposalId,
      starts_at: "2020-01-01T21:00:00-03:00",
      capacity: 10,
    });
    const { error } = await save(admin, { id: past.id, fares: [] });
    expect(error?.message).toMatch(/ya pasó: no se edita/);
  });

  it("no acepta la misma tarifa dos veces", async () => {
    const { data: id } = await save(admin, { fares: [{ name: "Adulto", price: 5000 }] });
    const [fare] = await faresOf(id);
    const { error } = await save(admin, {
      id,
      fares: [
        { id: fare.id, name: "Adulto", price: 5000 },
        { id: fare.id, name: "Menor", price: 0 },
      ],
    });
    expect(error?.message).toMatch(/inválidas/);
    expect(await faresOf(id)).toMatchObject([{ name: "Adulto", price: 5000 }]);
  });

  it("no acepta una propuesta que no es la de la salida", async () => {
    const { data: id } = await save(admin, { fares: [] });
    const other = await insertOne<{ id: string }>("proposals", { title: "Otra" });
    const { error } = await admin.rpc("save_outing", {
      p_outing_id: id,
      p_proposal_id: other.id,
      p_starts_at: "2027-05-08T21:00:00-03:00",
      p_capacity: 20,
      p_fares: [],
    });
    expect(error?.message).toMatch(/inválido/);
  });
});

describe("registro de cambios de la salida", () => {
  it("guarda quién y cuándo cambió la fecha", async () => {
    const { client, userId } = await userClient({ admin: true });
    const { data: id } = await save(client, { fares: [{ name: "Adulto", price: 7000 }] });
    const { error } = await save(client, {
      id,
      startsAt: "2027-05-09T21:00:00-03:00",
      fares: (await faresOf(id)).map(({ id: fid, name, price }) => ({ id: fid, name, price })),
    });
    expect(error).toBeNull();
    const { data: rows } = await service
      .from("outing_audit")
      .select("table_name, action, changed_by, old_data, new_data")
      .eq("outing_id", id)
      .eq("table_name", "outings");
    expect(rows).toHaveLength(1);
    expect(rows![0]).toMatchObject({ action: "update", changed_by: userId });
    expect(new Date(rows![0].old_data.starts_at).toISOString()).toBe("2027-05-09T00:00:00.000Z");
    expect(new Date(rows![0].new_data.starts_at).toISOString()).toBe("2027-05-10T00:00:00.000Z");
  });

  it("guardar sin cambios no deja registro", async () => {
    const { data: id } = await save(admin, { fares: [{ name: "Adulto", price: 7000 }] });
    const fares = (await faresOf(id)).map(({ id: fid, name, price }) => ({ id: fid, name, price }));
    const { count: before } = await service
      .from("outing_audit")
      .select("id", { count: "exact", head: true })
      .eq("outing_id", id);
    await save(admin, { id, fares });
    const { count: after } = await service
      .from("outing_audit")
      .select("id", { count: "exact", head: true })
      .eq("outing_id", id);
    expect(after).toBe(before);
  });

  it("nadie lo puede leer salvo el admin, ni escribir", async () => {
    const { data } = await anon.from("outing_audit").select("id");
    expect(data ?? []).toEqual([]);
    const { data: s } = await stranger.from("outing_audit").select("id");
    expect(s ?? []).toEqual([]);
    const { error } = await admin.from("outing_audit").insert({
      outing_id: proposalId,
      table_name: "x",
      action: "x",
    });
    expect(error).not.toBeNull();
  });
});

describe("publicar", () => {
  it("la base no deja publicar sin tarifas", async () => {
    const { data: id } = await save(admin, { fares: [] });
    const { error } = await admin.from("outings").update({ status: "published" }).eq("id", id);
    expect(error?.message).toMatch(/al menos una tarifa/);
  });

  it("la base no deja publicar una salida pasada", async () => {
    const past = await insertOne<{ id: string }>("outings", {
      proposal_id: proposalId,
      starts_at: "2020-01-01T21:00:00-03:00",
      capacity: 10,
    });
    await insertOne("fares", { outing_id: past.id, name: "A", price: 1 });
    const { error } = await admin.from("outings").update({ status: "published" }).eq("id", past.id);
    expect(error?.message).toMatch(/ya pasó/);
  });

  it("concurrencia: quitar tarifas y publicar a la vez nunca deja una publicada sin tarifas", async () => {
    const { client: other } = await userClient({ admin: true });
    for (let i = 0; i < 10; i++) {
      const { data: id } = await save(admin, { fares: [{ name: "Adulto", price: 7000 }] });
      await Promise.all([
        save(admin, { id, fares: [] }),
        other.from("outings").update({ status: "published" }).eq("id", id).eq("status", "draft"),
      ]);
      const { data } = await service.from("outings").select("status, fares(count)").eq("id", id).single();
      const fares = (data as unknown as { fares: { count: number }[] }).fares[0].count;
      if (data!.status === "published") expect(fares).toBeGreaterThan(0);
    }
  });
});

describe("confirmados por salida", () => {
  it("cuenta participantes de reservas confirmadas, solo para el admin", async () => {
    const { data: id } = await save(admin, { capacity: 10, fares: [{ name: "Adulto", price: 7000 }] });
    const [fare] = await faresOf(id);
    await confirmBooking(id, fare.id, 2);
    const { data, error } = await admin.rpc("outing_confirmed_counts").eq("outing_id", id);
    expect(error).toBeNull();
    expect(data.find((r: { outing_id: string }) => r.outing_id === id)).toEqual({
      outing_id: id,
      confirmed: 2,
    });
    expect((await anon.rpc("outing_confirmed_counts")).error).not.toBeNull();
    expect((await stranger.rpc("outing_confirmed_counts")).error).not.toBeNull();
  });
});

describe("save_outing sin permiso", () => {
  for (const [label, client] of [
    ["público (anon)", () => anon],
    ["usuario logueado que no es admin", () => stranger],
  ] as const) {
    it(`${label} no puede guardar`, async () => {
      const { count: before } = await service
        .from("outings")
        .select("id", { count: "exact", head: true })
        .eq("proposal_id", proposalId);
      const { error } = await save(client(), { fares: [{ name: "X", price: 1 }] });
      expect(error).not.toBeNull();
      const { count: after } = await service
        .from("outings")
        .select("id", { count: "exact", head: true })
        .eq("proposal_id", proposalId);
      expect(after).toBe(before);
    });
  }
});
