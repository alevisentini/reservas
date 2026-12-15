import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_CANCELLATION_POLICY } from "../../src/lib/proposals";
import { anonClient, installPaymentSyncKey, serviceClient, userClient } from "./helpers";

// Política de cancelación por propuesta y copia en cada reserva (trigger bookings_cancellation_policy).
const service = serviceClient();
const anon = anonClient();

const POLICY = "Hasta 72 horas antes: 100 %.\nDespués: 50 %.";

let key: string;
let admin: SupabaseClient;
let proposalId: string;
let outing: { id: string; fare: string };
let dniSeq = 43_000_000;

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

const setBookingsEnabled = async (value: boolean) => {
  const { error } = await service.from("app_config").update({ bookings_enabled: value }).eq("id", 1);
  if (error) throw error;
};

/** Reserva del público, por create_booking. */
async function book() {
  const { data, error } = await anon.rpc("create_booking", {
    p_outing_id: outing.id,
    p_contact_name: "Ana Pérez",
    p_contact_phone: "3425123456",
    p_contact_email: "ana@example.com",
    p_participants: [{ full_name: "Ana Pérez", dni: String(dniSeq++), fare_id: outing.fare, birth_date: "1985-03-10" }],
    p_guardian_dni: null,
    p_consent: true,
  });
  if (error) throw error;
  return data as { booking_id: string; access_token: string };
}

async function bookingPolicy(id: string) {
  const { data, error } = await service.from("bookings").select("cancellation_policy").eq("id", id).single();
  if (error) throw error;
  return data.cancellation_policy as string | null;
}

let enabledBefore = false;

beforeAll(async () => {
  key = await installPaymentSyncKey();
  ({ client: admin } = await userClient({ admin: true }));
  const { data } = await service.from("app_config").select("bookings_enabled").eq("id", 1).single();
  enabledBefore = data?.bookings_enabled === true;
  await setBookingsEnabled(true);

  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Viaje a Buenos Aires", cancellation_policy: POLICY })).id;
  const o = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-10-10T08:00:00-03:00",
    capacity: 40,
    status: "published",
  });
  const fare = await insertOne<{ id: string }>("fares", { outing_id: o.id, name: "Adulto", price: 9000, position: 0 });
  outing = { id: o.id, fare: fare.id };
});

afterAll(() => setBookingsEnabled(enabledBefore));

describe("proposals.cancellation_policy", () => {
  it("una propuesta nueva arranca con la política de 24 h (la misma que el formulario)", async () => {
    const p = await insertOne<{ cancellation_policy: string }>("proposals", { title: "Sin política escrita" });
    expect(p.cancellation_policy).toBe(DEFAULT_CANCELLATION_POLICY);
  });

  it("no puede quedar vacía ni pasar de 2.000 caracteres", async () => {
    for (const cancellation_policy of ["", "x".repeat(2001)]) {
      const { error } = await service.from("proposals").insert({ title: "Mala", cancellation_policy });
      expect(error?.code).toBe("23514");
    }
  });

  it("el público la ve en una propuesta publicada", async () => {
    const { data, error } = await anon.from("proposals").select("cancellation_policy").eq("id", proposalId).single();
    expect(error).toBeNull();
    expect(data?.cancellation_policy).toBe(POLICY);
  });
});

describe("bookings.cancellation_policy", () => {
  it("cada reserva guarda la política vigente al reservar, y no cambia si se edita la propuesta", async () => {
    const before = await book();
    expect(await bookingPolicy(before.booking_id)).toBe(POLICY);

    const { error } = await admin.from("proposals").update({ cancellation_policy: "Sin devolución." }).eq("id", proposalId);
    expect(error).toBeNull();

    const after = await book();
    expect(await bookingPolicy(after.booking_id)).toBe("Sin devolución.");
    expect(await bookingPolicy(before.booking_id)).toBe(POLICY);

    await admin.from("proposals").update({ cancellation_policy: POLICY }).eq("id", proposalId);
  });

  it("no se puede escribir a mano: al crear la toma de la propuesta y después no se edita", async () => {
    const b = await insertOne<{ id: string; cancellation_policy: string }>("bookings", {
      outing_id: outing.id,
      contact_name: "Ana",
      contact_phone: "3425000000",
      status: "pending",
      total_amount: 0,
      access_token_hash: "test",
      cancellation_policy: "Te devolvemos todo siempre.",
    });
    expect(b.cancellation_policy).toBe(POLICY);

    const { error } = await admin
      .from("bookings")
      .update({ cancellation_policy: "Otra", admin_notes: "nota" })
      .eq("id", b.id);
    expect(error).toBeNull();
    expect(await bookingPolicy(b.id)).toBe(POLICY);
  });

  it("el público no lee reservas", async () => {
    const b = await book();
    const { data } = await anon.from("bookings").select("cancellation_policy").eq("id", b.booking_id);
    expect(data ?? []).toEqual([]);
  });

  it("booking_summary devuelve la copia de la reserva", async () => {
    const b = await book();
    await admin.from("proposals").update({ cancellation_policy: "Cambió." }).eq("id", proposalId);
    const { data, error } = await anon.rpc("booking_summary", { p_booking_id: b.booking_id, p_token: b.access_token });
    expect(error).toBeNull();
    expect((data as { cancellation_policy: string }).cancellation_policy).toBe(POLICY);
    await admin.from("proposals").update({ cancellation_policy: POLICY }).eq("id", proposalId);
  });

  it("claim_confirmation_email la manda en el mail", async () => {
    const b = await book();
    const { error: confirmError } = await service.from("bookings").update({ status: "confirmed" }).eq("id", b.booking_id);
    expect(confirmError).toBeNull();
    const hash = createHash("sha256").update(randomBytes(32).toString("hex")).digest("hex");
    const { data, error } = await anon.rpc("claim_confirmation_email", {
      p_key: key,
      p_booking_id: b.booking_id,
      p_link_token_hash: hash,
      p_resend: false,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ result: "claimed", cancellation_policy: POLICY });
  });
});
