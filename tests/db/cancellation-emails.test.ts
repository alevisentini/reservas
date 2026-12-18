import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

// Aviso de cancelación de la salida (ESPECIFICACION 6 quater): motivo en la salida,
// claim_cancellation_email / finish_cancellation_email (solo admin) y booking_summary con el
// motivo y el código del link del aviso.
const service = serviceClient();
const anon = anonClient();

let admin: SupabaseClient;
let other: SupabaseClient;
let proposalId: string;
let dniSeq = 46_000_000;
// Los pagos quedan en la base local entre corridas: número de pago al azar.
let mpSeq = 9_000_000_000 + Math.floor(Math.random() * 900_000_000);

const newToken = () => {
  const token = randomBytes(32).toString("hex");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
};

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function makeOuting() {
  const o = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-10-01T10:00:00-03:00",
    capacity: 50,
    status: "published",
  });
  const fare = await insertOne<{ id: string }>("fares", { outing_id: o.id, name: "Adulto", price: 7000, position: 0 });
  return { id: o.id, fare: fare.id };
}

async function makeBooking(
  outing: { id: string; fare: string },
  opts: { status?: string; email?: string | null; people?: number; paid?: boolean } = {},
) {
  const access = newToken();
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outing.id,
    contact_name: "Ana Pérez",
    contact_phone: "3425000000",
    contact_email: opts.email === undefined ? "ana@example.com" : opts.email,
    status: opts.status ?? "confirmed",
    total_amount: 7000 * (opts.people ?? 1),
    access_token_hash: access.hash,
    ...(opts.status === "rejected" ? { rejection_reason: "Sin lugar" } : {}),
  });
  for (let i = 0; i < (opts.people ?? 1); i++) {
    await insertOne("participants", {
      booking_id: booking.id,
      full_name: `P${i}`,
      dni: String(dniSeq++),
      fare_id: outing.fare,
      birth_date: "1990-01-01",
      notes: "Celíaca",
    });
  }
  if (opts.paid) {
    await insertOne("payments", {
      booking_id: booking.id,
      mp_payment_id: String(mpSeq++),
      status: "approved",
      amount: 7000 * (opts.people ?? 1),
      currency: "ARS",
    });
  }
  return { id: booking.id, accessToken: access.token };
}

async function cancelOuting(outingId: string, reason: string | null = "Por lluvia") {
  const { error } = await admin
    .from("outings")
    .update({ status: "cancelled", cancellation_reason: reason })
    .eq("id", outingId);
  if (error) throw error;
}

function claim(bookingId: string, hash: string, opts: { client?: SupabaseClient; resend?: boolean } = {}) {
  return (opts.client ?? admin).rpc("claim_cancellation_email", {
    p_booking_id: bookingId,
    p_link_token_hash: hash,
    p_resend: opts.resend ?? false,
  });
}

async function claimResult(bookingId: string, hash: string, opts: Parameters<typeof claim>[2] = {}) {
  const { data, error } = await claim(bookingId, hash, opts);
  if (error) throw error;
  return data as Record<string, unknown>;
}

async function finish(bookingId: string, hash: string, sent: boolean, client: SupabaseClient = admin) {
  return client.rpc("finish_cancellation_email", {
    p_booking_id: bookingId,
    p_link_token_hash: hash,
    p_sent: sent,
  });
}

async function emailRow(bookingId: string) {
  const { data } = await service.from("cancellation_emails").select("*").eq("booking_id", bookingId).maybeSingle();
  return data as { status: string; attempts: number; sent_at: string | null; link_token_hash: string } | null;
}

async function summary(bookingId: string, token: string) {
  const { data, error } = await anon.rpc("booking_summary", { p_booking_id: bookingId, p_token: token });
  if (error) throw error;
  return data as { booking_id: string; outing: { status: string; cancellation_reason: string | null } } | null;
}

beforeAll(async () => {
  ({ client: admin } = await userClient({ admin: true }));
  ({ client: other } = await userClient({ admin: false }));
  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Avisos de cancelación" })).id;
});

describe("motivo de la cancelación de la salida", () => {
  it("solo una salida cancelada puede tenerlo", async () => {
    const o = await makeOuting();
    const { error } = await service.from("outings").update({ cancellation_reason: "Por lluvia" }).eq("id", o.id);
    expect(error?.code).toBe("23514");
  });

  it("de 1 a 300 caracteres, y es opcional", async () => {
    const o = await makeOuting();
    const tooLong = await admin.from("outings").update({ status: "cancelled", cancellation_reason: "a".repeat(301) }).eq("id", o.id);
    expect(tooLong.error?.code).toBe("23514");
    const empty = await admin.from("outings").update({ status: "cancelled", cancellation_reason: "" }).eq("id", o.id);
    expect(empty.error?.code).toBe("23514");
    await cancelOuting(o.id, null);
    const { data } = await service.from("outings").select("status, cancellation_reason").eq("id", o.id).single();
    expect(data).toEqual({ status: "cancelled", cancellation_reason: null });
  });
});

describe("claim_cancellation_email", () => {
  it("solo el admin: ni el público ni otro usuario", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    await cancelOuting(o.id);
    const { error: anonError } = await claim(b.id, newToken().hash, { client: anon });
    expect(anonError).not.toBeNull();
    const { error: otherError } = await claim(b.id, newToken().hash, { client: other });
    expect(otherError?.code).toBe("42501");
    expect(await emailRow(b.id)).toBeNull();
    const { error: finishError } = await finish(b.id, newToken().hash, true, other);
    expect(finishError?.code).toBe("42501");
  });

  it("nadie escribe la tabla desde la API, y el público no la lee", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    await cancelOuting(o.id);
    const t = newToken();
    await claimResult(b.id, t.hash);
    const { error } = await admin.from("cancellation_emails").update({ status: "sent" }).eq("booking_id", b.id);
    expect(error).not.toBeNull();
    const { data: anonRows } = await anon.from("cancellation_emails").select("*").eq("booking_id", b.id);
    expect(anonRows ?? []).toEqual([]);
    const { data: adminRows } = await admin.from("cancellation_emails").select("status").eq("booking_id", b.id);
    expect(adminRows).toEqual([{ status: "sending" }]);
  });

  it("con la salida sin cancelar no toma nada", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    expect(await claimResult(b.id, newToken().hash)).toEqual({ result: "outing_not_cancelled" });
  });

  it("devuelve lo que lleva el mail, sin DNI, teléfono ni aclaraciones", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o, { people: 2, paid: true });
    await cancelOuting(o.id);
    const data = await claimResult(b.id, newToken().hash);
    expect(Object.keys(data).sort()).toEqual(
      ["contact_name", "email", "paid", "people", "reason", "result", "starts_at", "title"].sort(),
    );
    expect(data).toMatchObject({
      result: "claimed",
      email: "ana@example.com",
      contact_name: "Ana Pérez",
      title: "Avisos de cancelación",
      reason: "Por lluvia",
      people: 2,
      paid: true,
    });
  });

  it("pendientes también; sin pago aprobado, paid es false", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o, { status: "pending" });
    await cancelOuting(o.id, null);
    expect(await claimResult(b.id, newToken().hash)).toMatchObject({ result: "claimed", paid: false, reason: null });
  });

  it("rechazadas o canceladas antes: not_active; sin email: no_email; inexistente", async () => {
    const o = await makeOuting();
    const rejected = await makeBooking(o, { status: "rejected" });
    const cancelled = await makeBooking(o, { status: "cancelled" });
    const noEmail = await makeBooking(o, { email: null });
    await cancelOuting(o.id);
    expect(await claimResult(rejected.id, newToken().hash)).toEqual({ result: "not_active" });
    expect(await claimResult(cancelled.id, newToken().hash)).toEqual({ result: "not_active" });
    expect(await claimResult(noEmail.id, newToken().hash)).toEqual({ result: "no_email" });
    expect(await claimResult("00000000-0000-4000-8000-000000000000", newToken().hash)).toEqual({
      result: "unknown_booking",
    });
  });

  it("una sola vez: en curso, enviado, y reenviar con un código nuevo", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    await cancelOuting(o.id);
    const first = newToken();
    expect((await claimResult(b.id, first.hash)).result).toBe("claimed");
    expect(await claimResult(b.id, newToken().hash)).toEqual({ result: "in_progress" });

    const { error } = await finish(b.id, first.hash, true);
    expect(error).toBeNull();
    expect(await emailRow(b.id)).toMatchObject({ status: "sent", attempts: 1, link_token_hash: first.hash });
    expect(await claimResult(b.id, newToken().hash)).toEqual({ result: "already_sent" });

    // El admin cancela la reserva para devolver el dinero: el aviso se puede reenviar igual.
    await service.from("bookings").update({ status: "cancelled" }).eq("id", b.id);
    const second = newToken();
    expect((await claimResult(b.id, second.hash, { resend: true })).result).toBe("claimed");
    await finish(b.id, second.hash, true);
    expect(await emailRow(b.id)).toMatchObject({ status: "sent", attempts: 2, link_token_hash: second.hash });
  });

  it("finish con un código viejo no pisa el envío nuevo; un fallo queda como failed", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    await cancelOuting(o.id);
    const first = newToken();
    await claimResult(b.id, first.hash);
    await finish(b.id, first.hash, false);
    expect(await emailRow(b.id)).toMatchObject({ status: "failed", sent_at: null });

    const second = newToken();
    expect((await claimResult(b.id, second.hash)).result).toBe("claimed");
    await finish(b.id, first.hash, true);
    expect((await emailRow(b.id))?.status).toBe("sending");
  });

  it("rechaza un código de link mal formado", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    await cancelOuting(o.id);
    const { error } = await claim(b.id, "no-es-un-hash");
    expect(error?.code).toBe("22023");
  });
});

describe("booking_summary con la salida cancelada", () => {
  it("devuelve el motivo y abre con el código del link del aviso", async () => {
    const o = await makeOuting();
    const b = await makeBooking(o);
    const before = await summary(b.id, b.accessToken);
    expect(before?.outing).toMatchObject({ status: "published", cancellation_reason: null });

    await cancelOuting(o.id, "Por lluvia");
    const link = newToken();
    expect(await summary(b.id, link.token)).toBeNull();
    await claimResult(b.id, link.hash);
    const s = await summary(b.id, link.token);
    expect(s?.booking_id).toBe(b.id);
    expect(s?.outing).toMatchObject({ status: "cancelled", cancellation_reason: "Por lluvia" });
    // El código de la reserva sigue andando.
    expect((await summary(b.id, b.accessToken))?.booking_id).toBe(b.id);
  });
});
