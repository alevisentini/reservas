// Datos de partida para los smoke tests, cargados directo en la base local.
// Así cada test prueba su flujo sin depender de otro. Todo lleva el prefijo E2E (se borra al final).
import { createHash, randomBytes } from "node:crypto";
import { toArgentinaFields } from "../../../src/lib/outing-form";
import { E2E_PREFIX, service } from "./env";

/** Título único por test, con el prefijo que limpia global-teardown. */
export const uniqueTitle = (what: string) => `${E2E_PREFIX}${what} ${crypto.randomUUID().slice(0, 8)}`;

/** Fecha de Argentina (AAAA-MM-DD) dentro de `days` días. */
export function futureDate(days: number): string {
  return toArgentinaFields(new Date(Date.now() + days * 86_400_000).toISOString()).date;
}

export type ProposalTexts = Partial<{
  short_description: string;
  long_description: string;
  meeting_point: string;
  includes: string;
  what_to_bring: string;
  notes: string;
  cancellation_policy: string;
  manual_free_approval: boolean;
}>;

export async function seedProposal(title: string, texts: ProposalTexts = {}): Promise<string> {
  const { data, error } = await service()
    .from("proposals")
    .insert({ title, ...texts })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

/**
 * Fotos de la galería (solo las filas: los archivos no existen en el bucket, alcanza para ver
 * qué URL arma la página). `cover` = índice de la portada. Devuelve las rutas en orden.
 */
export async function seedPhotos(proposalId: string, count: number, cover = 0): Promise<string[]> {
  const db = service();
  const paths = Array.from({ length: count }, (_, i) => `proposals/${proposalId}/e2e-${i}.webp`);
  const { error } = await db
    .from("proposal_photos")
    .insert(paths.map((path, position) => ({ proposal_id: proposalId, path, position })));
  if (error) throw error;
  const { error: coverError } = await db
    .from("proposals")
    .update({ cover_photo_path: paths[cover] })
    .eq("id", proposalId);
  if (coverError) throw coverError;
  return paths;
}

type OutingStatus = "draft" | "published" | "closed" | "cancelled";

/**
 * Salida con estado a elección (publicada por defecto) y sus tarifas. Devuelve también los ids
 * de las tarifas, en orden. Se inserta directo: el trigger de publicar solo mira los UPDATE.
 */
export async function seedPublicOuting(
  proposalId: string,
  opts: {
    date?: string;
    startsAt?: string;
    time?: string;
    capacity?: number;
    status?: OutingStatus;
    fares?: { name: string; price: number }[];
  } = {},
): Promise<{ outingId: string; fareIds: string[] }> {
  const db = service();
  const startsAt = opts.startsAt ?? `${opts.date ?? futureDate(30)}T${opts.time ?? "21:00"}:00-03:00`;
  const { data, error } = await db
    .from("outings")
    .insert({
      proposal_id: proposalId,
      starts_at: startsAt,
      capacity: opts.capacity ?? 20,
      status: opts.status ?? "published",
    })
    .select("id")
    .single();
  if (error) throw error;
  const fares = (opts.fares ?? [{ name: "Adulto", price: 7000 }]).map((f, position) => ({
    outing_id: data.id,
    name: f.name,
    price: f.price,
    position,
  }));
  const { data: rows, error: faresError } = await db.from("fares").insert(fares).select("id, position");
  if (faresError) throw faresError;
  const fareIds = [...(rows ?? [])].sort((a, b) => a.position - b.position).map((r) => r.id as string);
  return { outingId: data.id as string, fareIds };
}

let dniSeq = 40_000_000 + Math.floor(Math.random() * 1_000_000);

/**
 * Reserva cargada directo (p. ej. confirmadas, para que la salida quede casi llena).
 * Devuelve su id y su código secreto (el que iría en la cookie de /reserva/<id>).
 */
export async function seedBooking(
  outingId: string,
  fareId: string,
  people: number,
  status: "pending" | "confirmed" | "rejected" | "cancelled" = "confirmed",
  extra: {
    totalAmount?: number;
    rejectionReason?: string;
    names?: string[];
    payment?: string;
    contactName?: string;
    birthDates?: string[];
    guardianDni?: string;
    notes?: string[];
    email?: string;
  } = {},
): Promise<{ id: string; token: string }> {
  const db = service();
  const token = randomBytes(32).toString("hex");
  const { data, error } = await db
    .from("bookings")
    .insert({
      outing_id: outingId,
      contact_name: extra.contactName ?? `${E2E_PREFIX}contacto`,
      guardian_dni: extra.guardianDni ?? null,
      contact_phone: "3425000000",
      contact_email: extra.email ?? null,
      status,
      total_amount: extra.totalAmount ?? 0,
      rejection_reason: extra.rejectionReason ?? null,
      access_token_hash: createHash("sha256").update(token).digest("hex"),
    })
    .select("id")
    .single();
  if (error) throw error;
  const rows = Array.from({ length: people }, (_, i) => ({
    booking_id: data.id,
    full_name: extra.names?.[i] ?? `P${i}`,
    dni: String(dniSeq++),
    fare_id: fareId,
    birth_date: extra.birthDates?.[i] ?? "1990-01-01",
    notes: extra.notes?.[i] ?? "",
    position: i,
  }));
  const { error: pError } = await db.from("participants").insert(rows);
  if (pError) throw pError;
  if (extra.payment) {
    // Un pago de Mercado Pago con ese estado, como lo dejaría record_payment.
    const { error: payError } = await db.from("payments").insert({
      booking_id: data.id,
      mp_payment_id: String(Date.now() % 1_000_000_000) + String(dniSeq++), // hasta 17 dígitos
      status: extra.payment,
      amount: extra.totalAmount ?? 0,
      currency: "ARS",
    });
    if (payError) throw payError;
  }
  return { id: data.id, token };
}

/** Abre o cierra las reservas del público (app_config.bookings_enabled) en la base local. */
export async function setBookingsEnabled(value: boolean): Promise<void> {
  const { error } = await service().from("app_config").update({ bookings_enabled: value }).eq("id", 1);
  if (error) throw error;
}

export async function seedOuting(
  proposalId: string,
  opts: { date: string; time?: string; capacity?: number; fares?: { name: string; price: number }[] },
): Promise<string> {
  const db = service();
  const { data, error } = await db
    .from("outings")
    .insert({
      proposal_id: proposalId,
      starts_at: `${opts.date}T${opts.time ?? "21:00"}:00-03:00`,
      capacity: opts.capacity ?? 20,
    })
    .select("id")
    .single();
  if (error) throw error;
  const fares = (opts.fares ?? [{ name: "Adulto", price: 7000 }]).map((f, position) => ({
    outing_id: data.id,
    name: f.name,
    price: f.price,
    position,
  }));
  if (fares.length) {
    const { error: faresError } = await db.from("fares").insert(fares);
    if (faresError) throw faresError;
  }
  return data.id as string;
}
