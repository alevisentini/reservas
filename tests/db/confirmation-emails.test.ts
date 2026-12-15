import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, installPaymentSyncKey, serviceClient, userClient } from "./helpers";

// Mail de confirmación: claim_confirmation_email lo "toma" una sola vez, finish_confirmation_email
// anota cómo terminó y booking_summary acepta el código del link del mail.
const service = serviceClient();
const anon = anonClient();

let key: string;
let admin: SupabaseClient;
let other: SupabaseClient;
let proposalId: string;
let outing: { id: string; fare: string };
let dniSeq = 41_000_000;

const newToken = () => {
  const token = randomBytes(32).toString("hex");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
};

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

async function makeBooking(opts: { status?: string; email?: string | null; people?: number } = {}) {
  const access = newToken();
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outing.id,
    contact_name: "Ana Pérez",
    contact_phone: "3425000000",
    contact_email: opts.email === undefined ? "ana@example.com" : opts.email,
    status: opts.status ?? "confirmed",
    total_amount: 7000 * (opts.people ?? 1),
    access_token_hash: access.hash,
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
  return { id: booking.id, accessToken: access.token };
}

function claim(bookingId: string, hash: string, opts: { client?: SupabaseClient; key?: string | null; resend?: boolean } = {}) {
  return (opts.client ?? anon).rpc("claim_confirmation_email", {
    p_key: opts.key === undefined ? key : opts.key,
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

async function finish(bookingId: string, hash: string, sent: boolean) {
  const { error } = await anon.rpc("finish_confirmation_email", {
    p_key: key,
    p_booking_id: bookingId,
    p_link_token_hash: hash,
    p_sent: sent,
  });
  if (error) throw error;
}

async function emailRow(bookingId: string) {
  const { data } = await service.from("confirmation_emails").select("*").eq("booking_id", bookingId).maybeSingle();
  return data as { status: string; attempts: number; sent_at: string | null; link_token_hash: string } | null;
}

async function summary(bookingId: string, token: string) {
  const { data, error } = await anon.rpc("booking_summary", { p_booking_id: bookingId, p_token: token });
  if (error) throw error;
  return data as { booking_id: string } | null;
}

beforeAll(async () => {
  key = await installPaymentSyncKey();
  ({ client: admin } = await userClient({ admin: true }));
  ({ client: other } = await userClient({ admin: false }));
  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Mails", meeting_point: "La costanera" })).id;
  const o = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: "2027-09-01T10:00:00-03:00",
    capacity: 50,
    status: "published",
  });
  const fare = await insertOne<{ id: string }>("fares", { outing_id: o.id, name: "Adulto", price: 7000, position: 0 });
  outing = { id: o.id, fare: fare.id };
});

describe("claim_confirmation_email", () => {
  it("sin la clave ni sesión de admin no hace nada", async () => {
    const b = await makeBooking();
    const { error } = await claim(b.id, newToken().hash, { key: "otra-clave" });
    expect(error?.code).toBe("42501");
    const { error: noKey } = await claim(b.id, newToken().hash, { key: null, client: other });
    expect(noKey?.code).toBe("42501");
    expect(await emailRow(b.id)).toBeNull();
  });

  it("rechaza un hash que no es sha256 en hexadecimal", async () => {
    const b = await makeBooking();
    const { error } = await claim(b.id, "no-es-un-hash");
    expect(error?.code).toBe("22023");
  });

  it("solo reservas confirmadas, con email y existentes", async () => {
    const pending = await makeBooking({ status: "pending" });
    expect((await claimResult(pending.id, newToken().hash)).result).toBe("not_confirmed");
    const noEmail = await makeBooking({ email: null });
    expect((await claimResult(noEmail.id, newToken().hash)).result).toBe("no_email");
    expect((await claimResult(crypto.randomUUID(), newToken().hash)).result).toBe("unknown_booking");
    expect(await emailRow(pending.id)).toBeNull();
  });

  it("devuelve lo del mail, sin DNI, teléfono ni aclaraciones", async () => {
    const b = await makeBooking({ people: 2 });
    const data = await claimResult(b.id, newToken().hash);
    expect(data).toMatchObject({
      result: "claimed",
      email: "ana@example.com",
      contact_name: "Ana Pérez",
      total_amount: 14000,
      title: "Mails",
      meeting_point: "La costanera",
      people: 2,
    });
    expect(Object.keys(data).sort()).toEqual(
      ["cancellation_policy", "contact_name", "email", "meeting_point", "people", "result", "starts_at", "title", "total_amount"].sort(),
    );
    expect(JSON.stringify(data)).not.toMatch(/3425000000|Celíaca|4100/);
  });

  it("se manda una sola vez: en curso, enviado y reenviar", async () => {
    const b = await makeBooking();
    const first = newToken();
    expect((await claimResult(b.id, first.hash)).result).toBe("claimed");
    // Mientras se manda, otro pedido no lo vuelve a tomar.
    expect((await claimResult(b.id, newToken().hash)).result).toBe("in_progress");

    await finish(b.id, first.hash, true);
    expect(await emailRow(b.id)).toMatchObject({ status: "sent", attempts: 1 });
    expect((await emailRow(b.id))?.sent_at).not.toBeNull();
    expect((await claimResult(b.id, newToken().hash)).result).toBe("already_sent");

    // Reenviar (admin): lo toma de nuevo con otro código.
    const second = newToken();
    expect((await claimResult(b.id, second.hash, { client: admin, key: null, resend: true })).result).toBe("claimed");
    expect(await emailRow(b.id)).toMatchObject({ status: "sending", attempts: 2, link_token_hash: second.hash });
  });

  it("si falló, el próximo intento lo vuelve a tomar", async () => {
    const b = await makeBooking();
    const first = newToken();
    await claimResult(b.id, first.hash);
    await finish(b.id, first.hash, false);
    expect(await emailRow(b.id)).toMatchObject({ status: "failed", sent_at: null });
    expect((await claimResult(b.id, newToken().hash)).result).toBe("claimed");
  });

  it("finish con otro código no pisa el envío que está en curso", async () => {
    const b = await makeBooking();
    const t = newToken();
    await claimResult(b.id, t.hash);
    await finish(b.id, newToken().hash, true);
    expect(await emailRow(b.id)).toMatchObject({ status: "sending", sent_at: null });
  });

  it("dos pedidos a la vez: solo uno lo toma", async () => {
    const b = await makeBooking();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => claimResult(b.id, newToken().hash).then((d) => d.result)),
    );
    expect(results.filter((r) => r === "claimed")).toHaveLength(1);
    expect(results.filter((r) => r === "in_progress")).toHaveLength(3);
  });
});

describe("booking_summary con el código del link del mail", () => {
  it("abre la reserva con el código de la reserva o con el del link; reenviar invalida el link viejo", async () => {
    const b = await makeBooking();
    expect(await summary(b.id, newToken().token)).toBeNull();

    const first = newToken();
    await claimResult(b.id, first.hash);
    await finish(b.id, first.hash, true);
    expect((await summary(b.id, first.token))?.booking_id).toBe(b.id);
    expect((await summary(b.id, b.accessToken))?.booking_id).toBe(b.id);

    const second = newToken();
    await claimResult(b.id, second.hash, { resend: true });
    expect(await summary(b.id, first.token)).toBeNull();
    expect((await summary(b.id, second.token))?.booking_id).toBe(b.id);
    expect((await summary(b.id, b.accessToken))?.booking_id).toBe(b.id);
  });

  it("el código del link de una reserva no abre otra", async () => {
    const a = await makeBooking();
    const b = await makeBooking();
    const t = newToken();
    await claimResult(a.id, t.hash);
    expect(await summary(b.id, t.token)).toBeNull();
  });
});

describe("confirmation_emails (RLS)", () => {
  it("solo el admin la lee; nadie la escribe desde la API", async () => {
    const b = await makeBooking();
    await claimResult(b.id, newToken().hash);

    const { data: anonRows } = await anon.from("confirmation_emails").select("booking_id").eq("booking_id", b.id);
    expect(anonRows ?? []).toHaveLength(0);
    const { data: otherRows } = await other.from("confirmation_emails").select("booking_id").eq("booking_id", b.id);
    expect(otherRows ?? []).toHaveLength(0);
    const { data: adminRows } = await admin.from("confirmation_emails").select("booking_id, status").eq("booking_id", b.id);
    expect(adminRows).toEqual([{ booking_id: b.id, status: "sending" }]);

    const { error: updateError } = await admin
      .from("confirmation_emails")
      .update({ status: "sent" })
      .eq("booking_id", b.id);
    expect(updateError).not.toBeNull();
    const { error: insertError } = await anon
      .from("confirmation_emails")
      .insert({ booking_id: b.id, status: "sent", link_token_hash: newToken().hash });
    expect(insertError).not.toBeNull();
  });

  it("private.server_or_admin no se puede llamar desde la API", async () => {
    const { error } = await anon.schema("private").rpc("server_or_admin", { p_key: key });
    expect(error).not.toBeNull();
  });
});
