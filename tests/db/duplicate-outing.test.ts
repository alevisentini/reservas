import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

const service = serviceClient();
const anon = anonClient();
let admin: SupabaseClient;
let stranger: SupabaseClient;
let proposalId: string;
let sourceId: string;

type Fare = { name: string; price: number; position: number };
const sourceFares: Fare[] = [
  { name: "Adulto", price: 7000, position: 0 },
  { name: "Menor", price: 4500, position: 1 },
  { name: "Con degustación", price: 9000, position: 2 },
];

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function outingCount() {
  const { count, error } = await service
    .from("outings")
    .select("id", { count: "exact", head: true })
    .eq("proposal_id", proposalId);
  if (error) throw error;
  return count;
}

beforeAll(async () => {
  ({ client: admin } = await userClient({ admin: true }));
  ({ client: stranger } = await userClient({ admin: false }));

  const proposal = await insertOne<{ id: string }>("proposals", { title: "Para duplicar" });
  proposalId = proposal.id;
  const source = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-04-03T21:00:00-03:00",
    capacity: 25,
    status: "published",
  });
  sourceId = source.id;
  for (const fare of sourceFares) await insertOne("fares", { outing_id: sourceId, ...fare });

  // Una reserva confirmada en la salida original: no debe pasar a las copias.
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: sourceId,
    contact_name: "Contacto",
    contact_phone: "3425000000",
    status: "confirmed",
    total_amount: 7000,
    access_token_hash: "test",
  });
  const { data: fare } = await service
    .from("fares")
    .select("id")
    .eq("outing_id", sourceId)
    .eq("name", "Adulto")
    .single();
  await insertOne("participants", {
    booking_id: booking.id,
    full_name: "Participante",
    dni: "30000000",
    fare_id: fare!.id,
    birth_date: "1990-01-01",
  });
});

describe("duplicate_outing (admin)", () => {
  const dates = [
    "2027-04-10T21:00:00-03:00",
    "2027-04-17T21:00:00-03:00",
    "2027-04-24T21:00:00-03:00",
  ];
  let newIds: string[];

  beforeAll(async () => {
    const { data, error } = await admin.rpc("duplicate_outing", {
      p_outing_id: sourceId,
      p_starts_at: dates,
    });
    expect(error).toBeNull();
    newIds = data as string[];
  });

  it("crea una salida por fecha, en el mismo orden", async () => {
    expect(newIds).toHaveLength(3);
    const { data } = await service
      .from("outings")
      .select("id, proposal_id, starts_at, capacity, status")
      .in("id", newIds);
    const byId = new Map(data!.map((o) => [o.id, o]));
    newIds.forEach((id, i) => {
      const o = byId.get(id)!;
      expect(o.proposal_id).toBe(proposalId);
      expect(o.capacity).toBe(25);
      expect(new Date(o.starts_at).getTime()).toBe(new Date(dates[i]).getTime());
    });
  });

  it("las copias nacen en borrador", async () => {
    const { data } = await service.from("outings").select("status").in("id", newIds);
    expect(data!.every((o) => o.status === "draft")).toBe(true);
  });

  it("copia las tarifas con nombre, precio y orden", async () => {
    for (const id of newIds) {
      const { data } = await service
        .from("fares")
        .select("name, price, position")
        .eq("outing_id", id)
        .order("position");
      expect(data).toEqual(sourceFares);
    }
  });

  it("no copia reservas", async () => {
    const { count } = await service
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .in("outing_id", newIds);
    expect(count).toBe(0);
  });

  it("no modifica la salida original", async () => {
    const { data } = await service
      .from("outings")
      .select("status, capacity")
      .eq("id", sourceId)
      .single();
    expect(data).toEqual({ status: "published", capacity: 25 });
    const { count } = await service
      .from("fares")
      .select("id", { count: "exact", head: true })
      .eq("outing_id", sourceId);
    expect(count).toBe(3);
  });
});

describe("duplicate_outing rechaza y no crea nada", () => {
  const cases: [string, unknown, RegExp][] = [
    ["sin fechas", [], /al menos una fecha/],
    ["una fecha vacía", ["2027-05-01T21:00:00-03:00", null], /fecha vacía/],
    [
      "fechas repetidas",
      ["2027-05-01T21:00:00-03:00", "2027-05-02T00:00:00Z"], // mismo instante
      /repetidas/,
    ],
    [
      "más de 60 fechas",
      Array.from({ length: 61 }, (_, i) => new Date(Date.UTC(2028, 0, 1 + i)).toISOString()),
      /hasta 60/,
    ],
  ];

  for (const [label, dates, message] of cases) {
    it(label, async () => {
      const before = await outingCount();
      const { error } = await admin.rpc("duplicate_outing", {
        p_outing_id: sourceId,
        p_starts_at: dates,
      });
      expect(error?.message).toMatch(message);
      expect(await outingCount()).toBe(before);
    });
  }

  it("una salida que no existe", async () => {
    const { error } = await admin.rpc("duplicate_outing", {
      p_outing_id: "00000000-0000-0000-0000-000000000000",
      p_starts_at: ["2027-05-01T21:00:00-03:00"],
    });
    expect(error?.message).toMatch(/no existe/);
  });
});

describe("duplicate_outing sin permiso", () => {
  for (const [label, client] of [
    ["público (anon)", () => anon],
    ["usuario logueado que no es admin", () => stranger],
  ] as const) {
    it(`${label} no puede duplicar`, async () => {
      const before = await outingCount();
      const { error } = await client().rpc("duplicate_outing", {
        p_outing_id: sourceId,
        p_starts_at: ["2027-06-01T21:00:00-03:00"],
      });
      expect(error).not.toBeNull();
      expect(await outingCount()).toBe(before);
    });
  }
});
