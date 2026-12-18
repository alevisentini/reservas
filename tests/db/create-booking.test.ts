import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, serviceClient } from "./helpers";

// Fase 3: create_booking (única forma de reservar del público) y upcoming_outings (cartelera).
const service = serviceClient();
const anon = anonClient();

// Salida de referencia: 15/06/2027 a las 23:30 de Argentina = 16/06 02:30 UTC.
// La hora tardía prueba que la edad se calcula con la fecha de Argentina, no la de UTC.
const STARTS_AT = "2027-06-15T23:30:00-03:00";

type Participant = {
  full_name: string;
  dni: string;
  fare_id: string;
  birth_date: string;
  notes?: string;
};

let proposalId: string;
let dniSeq = 20_000_000;
const nextDni = () => String(dniSeq++);

async function insertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.from(table).insert(row).select().single();
  if (error) throw error;
  return data as T;
}

/** Salida con dos tarifas (Adulto $7.000 y Menor gratis). */
async function makeOuting(opts: { capacity?: number; status?: string; startsAt?: string } = {}) {
  const outing = await insertOne<{ id: string }>("outings", {
    proposal_id: proposalId,
    starts_at: opts.startsAt ?? STARTS_AT,
    capacity: opts.capacity ?? 20,
    status: opts.status ?? "published",
  });
  const adult = await insertOne<{ id: string }>("fares", {
    outing_id: outing.id,
    name: "Adulto",
    price: 7000,
    position: 0,
  });
  const minor = await insertOne<{ id: string }>("fares", {
    outing_id: outing.id,
    name: "Menor",
    price: 0,
    position: 1,
  });
  return { id: outing.id, adult: adult.id, minor: minor.id };
}

/** Reserva cargada directo con la service_role (para simular confirmadas o pendientes). */
async function seedBooking(outingId: string, fareId: string, people: number, status: string) {
  const booking = await insertOne<{ id: string }>("bookings", {
    outing_id: outingId,
    contact_name: "Contacto",
    contact_phone: "3425000000",
    status,
    total_amount: 0,
    access_token_hash: "test",
  });
  for (let i = 0; i < people; i++) {
    await insertOne("participants", {
      booking_id: booking.id,
      full_name: `P${i}`,
      dni: nextDni(),
      fare_id: fareId,
      birth_date: "1990-01-01",
    });
  }
}

const adult = (fareId: string, extra: Partial<Participant> = {}): Participant => ({
  full_name: "Ana Pérez",
  dni: nextDni(),
  fare_id: fareId,
  birth_date: "1985-03-10",
  ...extra,
});

function book(
  outingId: string,
  participants: unknown,
  extra: {
    phone?: string;
    email?: string | null;
    guardian?: string | null;
    name?: string;
    consent?: boolean | null;
  } = {},
) {
  return anon.rpc("create_booking", {
    p_outing_id: outingId,
    p_contact_name: extra.name ?? "Ana Pérez",
    p_contact_phone: extra.phone ?? "3425123456",
    p_contact_email: extra.email === undefined ? "ana@example.com" : extra.email,
    p_participants: participants,
    p_guardian_dni: extra.guardian ?? null,
    p_consent: extra.consent === undefined ? true : extra.consent,
  });
}

async function expectRejected(promise: ReturnType<typeof book>, message: RegExp) {
  const { data, error } = await promise;
  expect(data).toBeNull();
  // Código propio: la app muestra estos mensajes tal cual (ver src/lib/booking-errors.ts).
  expect(error?.code).toBe("CH001");
  expect(error?.message).toMatch(message);
}

const setBookingsEnabled = async (value: boolean) => {
  const { error } = await service.from("app_config").update({ bookings_enabled: value }).eq("id", 1);
  if (error) throw error;
};

// Las reservas del público quedan como estaban antes de los tests.
let enabledBefore = false;

beforeAll(async () => {
  const { data } = await service.from("app_config").select("bookings_enabled").eq("id", 1).single();
  enabledBefore = data?.bookings_enabled === true;
  proposalId = (await insertOne<{ id: string }>("proposals", { title: "Reservas públicas" })).id;
  await setBookingsEnabled(true);
});

afterAll(() => setBookingsEnabled(enabledBefore));

describe("interruptor de reservas", () => {
  it("con las reservas cerradas, create_booking rechaza", async () => {
    const o = await makeOuting();
    await setBookingsEnabled(false);
    try {
      await expectRejected(book(o.id, [adult(o.adult)]), /todavía no están abiertas/);
    } finally {
      await setBookingsEnabled(true);
    }
  });

  it("el público no puede abrirlas", async () => {
    await setBookingsEnabled(false);
    try {
      await anon.from("app_config").update({ bookings_enabled: true }).eq("id", 1);
      const { data } = await service.from("app_config").select("bookings_enabled").eq("id", 1).single();
      expect(data!.bookings_enabled).toBe(false);
    } finally {
      await setBookingsEnabled(true);
    }
  });

  it("el público puede leer si están abiertas", async () => {
    const { data, error } = await anon.from("app_config").select("bookings_enabled").eq("id", 1).single();
    expect(error).toBeNull();
    expect(data!.bookings_enabled).toBe(true);
  });
});

describe("create_booking: reserva válida", () => {
  it("crea la reserva pendiente con sus participantes y el total de la base", async () => {
    const o = await makeOuting();
    const people = [
      adult(o.adult, { notes: "Celíaca" }),
      adult(o.adult, { full_name: "  Juan   Gómez  " }),
    ];
    // El navegador no manda precios: aunque mandara, el total sale de las tarifas de la base.
    const withPrice = people.map((p) => ({ ...p, price: 1 }));
    const { data, error } = await book(o.id, withPrice, { email: "  Ana@Example.com " });
    expect(error).toBeNull();
    expect(data.total_amount).toBe(14000);
    expect(data.access_token).toMatch(/^[0-9a-f]{64}$/);

    const { data: booking } = await service.from("bookings").select("*").eq("id", data.booking_id).single();
    expect(booking).toMatchObject({
      outing_id: o.id,
      contact_name: "Ana Pérez",
      contact_phone: "3425123456",
      contact_email: "ana@example.com",
      status: "pending",
      total_amount: 14000,
      guardian_dni: null,
      receipt_path: null,
    });
    // Se guarda el hash, no el código.
    expect(booking.access_token_hash).toBe(
      createHash("sha256").update(data.access_token).digest("hex"),
    );

    const { data: rows } = await service
      .from("participants")
      .select("full_name, dni, fare_id, notes")
      .eq("booking_id", data.booking_id)
      .order("created_at");
    expect(rows).toHaveLength(2);
    expect(rows!.map((r) => r.notes).sort()).toEqual(["", "Celíaca"]);
  });

  it("cada reserva recibe un código distinto", async () => {
    const o = await makeOuting();
    const a = await book(o.id, [adult(o.adult)]);
    const b = await book(o.id, [adult(o.adult)]);
    expect(a.data.access_token).not.toBe(b.data.access_token);
  });

  it("todo gratis: total 0", async () => {
    const o = await makeOuting();
    const { data, error } = await book(o.id, [adult(o.minor)]);
    expect(error).toBeNull();
    expect(data.total_amount).toBe(0);
  });

  it("el público no puede leer la reserva que creó", async () => {
    const o = await makeOuting();
    const { data } = await book(o.id, [adult(o.adult)]);
    const { data: rows } = await anon.from("bookings").select("id").eq("id", data.booking_id);
    expect(rows ?? []).toHaveLength(0);
    const { data: people } = await anon.from("participants").select("id").eq("booking_id", data.booking_id);
    expect(people ?? []).toHaveLength(0);
  });
});

describe("create_booking: salida", () => {
  it("rechaza una salida en borrador o cancelada como si no existiera", async () => {
    for (const status of ["draft", "cancelled"]) {
      const o = await makeOuting({ status });
      await expectRejected(book(o.id, [adult(o.adult)]), /No encontramos esa salida/);
    }
    await expectRejected(book(crypto.randomUUID(), []), /No encontramos esa salida/);
  });

  it("rechaza una salida cerrada", async () => {
    const o = await makeOuting({ status: "closed" });
    await expectRejected(book(o.id, [adult(o.adult)]), /inscripción .* está cerrada/);
  });

  it("rechaza una salida que ya empezó", async () => {
    const o = await makeOuting({ startsAt: "2026-01-10T21:00:00-03:00" });
    await expectRejected(book(o.id, [adult(o.adult)]), /ya empezó/);
  });

  it("rechaza una tarifa de otra salida", async () => {
    const o = await makeOuting();
    const other = await makeOuting();
    await expectRejected(book(o.id, [adult(other.adult)]), /Participante 1: elegí una tarifa/);
  });
});

describe("create_booking: cupo", () => {
  it("las pendientes no descuentan: se puede reservar el cupo completo", async () => {
    const o = await makeOuting({ capacity: 2 });
    await seedBooking(o.id, o.adult, 2, "pending");
    const { error } = await book(o.id, [adult(o.adult), adult(o.adult)]);
    expect(error).toBeNull();
  });

  it("no deja pedir más que los lugares libres (por confirmadas)", async () => {
    const o = await makeOuting({ capacity: 3 });
    await seedBooking(o.id, o.adult, 2, "confirmed");
    await expectRejected(
      book(o.id, [adult(o.adult), adult(o.adult)]),
      /Queda 1 lugar para esta salida: no alcanzan para 2 personas/,
    );
    const { error } = await book(o.id, [adult(o.adult)]);
    expect(error).toBeNull();
  });

  it("con el cupo completo por confirmadas, rechaza", async () => {
    const o = await makeOuting({ capacity: 2 });
    await seedBooking(o.id, o.adult, 2, "confirmed");
    await expectRejected(book(o.id, [adult(o.adult)]), /No quedan lugares/);
  });

  it("de 1 a 20 participantes", async () => {
    const o = await makeOuting({ capacity: 100 });
    await expectRejected(book(o.id, []), /al menos un participante/);
    await expectRejected(book(o.id, null), /al menos un participante/);
    const many = Array.from({ length: 21 }, () => adult(o.adult));
    await expectRejected(book(o.id, many), /hasta 20 lugares/);
  });
});

describe("create_booking: datos", () => {
  it("valida el contacto", async () => {
    const o = await makeOuting();
    const p = () => [adult(o.adult)];
    await expectRejected(book(o.id, p(), { name: "   " }), /nombre y apellido/);
    await expectRejected(book(o.id, p(), { phone: "342-512" }), /teléfono/);
    await expectRejected(book(o.id, p(), { phone: "+543425123456" }), /teléfono/);
    await expectRejected(book(o.id, p(), { email: "ana@" }), /Revisá el email/);
  });

  it("el email es obligatorio (desde el 18/12)", async () => {
    const o = await makeOuting();
    const p = () => [adult(o.adult)];
    await expectRejected(book(o.id, p(), { email: null }), /Escribí tu email/);
    await expectRejected(book(o.id, p(), { email: "   " }), /Escribí tu email/);
  });

  it("valida cada participante, con su número", async () => {
    const o = await makeOuting();
    await expectRejected(
      book(o.id, [adult(o.adult), adult(o.adult, { dni: "30.123.456" })]),
      /Participante 2: el DNI/,
    );
    await expectRejected(book(o.id, [adult(o.adult, { full_name: "" })]), /Participante 1: escribí nombre/);
    await expectRejected(
      book(o.id, [adult(o.adult, { birth_date: "no-es-fecha" })]),
      /Participante 1: datos inválidos/,
    );
    await expectRejected(
      book(o.id, [adult(o.adult, { birth_date: "2030-01-01" })]),
      /Participante 1: revisá la fecha de nacimiento/,
    );
    await expectRejected(
      book(o.id, [adult(o.adult, { notes: "x".repeat(1001) })]),
      /Participante 1: las aclaraciones/,
    );
    await expectRejected(book(o.id, ["texto"]), /Participante 1: datos inválidos/);
  });

  it("no acepta el mismo DNI dos veces", async () => {
    const o = await makeOuting();
    await expectRejected(
      book(o.id, [adult(o.adult, { dni: "30123456" }), adult(o.adult, { dni: "30123456" })]),
      /DNI 30123456 está repetido/,
    );
  });

  it("sin consentimiento no reserva (aunque se llame directo con la clave pública)", async () => {
    const o = await makeOuting();
    for (const consent of [false, null]) {
      await expectRejected(book(o.id, [adult(o.adult)], { consent }), /aceptar el uso de los datos/);
    }
  });

  it("limpia nombres y aclaraciones como la app: sin caracteres de control ni espacios de más", async () => {
    const o = await makeOuting();
    const { data, error } = await book(
      o.id,
      [adult(o.adult, { full_name: "  Juan\n\u0007  Pérez\t", notes: " Celíaco\r\nusa silla\u0007 " })],
      { name: " Ana \u0001 Pérez " },
    );
    expect(error).toBeNull();
    const { data: booking } = await service
      .from("bookings")
      .select("contact_name, participants(full_name, notes)")
      .eq("id", data.booking_id)
      .single();
    expect(booking).toMatchObject({
      contact_name: "Ana Pérez",
      participants: [{ full_name: "Juan Pérez", notes: "Celíaco\nusa silla" }],
    });
    // Un nombre que solo tiene caracteres de control queda vacío y se rechaza.
    await expectRejected(book(o.id, [adult(o.adult, { full_name: "\u0007\u0008" })]), /Participante 1: escribí nombre/);
  });

  it("las funciones de limpieza no se pueden llamar desde la API", async () => {
    for (const fn of ["clean_line", "clean_text"]) {
      const { data, error } = await anon.rpc(fn, { p_value: "hola" });
      expect(data).toBeNull();
      expect(error).not.toBeNull();
    }
  });

  it("guarda el orden en que se cargaron los participantes", async () => {
    const o = await makeOuting();
    const { data } = await book(o.id, [
      adult(o.adult, { full_name: "Zoe" }),
      adult(o.adult, { full_name: "Ana" }),
      adult(o.adult, { full_name: "Mía" }),
    ]);
    const { data: rows } = await service
      .from("participants")
      .select("full_name, position")
      .eq("booking_id", data.booking_id)
      .order("position");
    expect(rows).toEqual([
      { full_name: "Zoe", position: 0 },
      { full_name: "Ana", position: 1 },
      { full_name: "Mía", position: 2 },
    ]);
  });

  it("si algo falla, no queda nada guardado", async () => {
    const o = await makeOuting();
    await book(o.id, [adult(o.adult), adult(o.adult, { dni: "1" })]);
    const { count } = await service
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("outing_id", o.id);
    expect(count).toBe(0);
  });
});

describe("create_booking: menores", () => {
  // Salida el 15/06/2027 (fecha de Argentina). 18 años antes: 15/06/2009.
  const minor = (fareId: string, birth = "2015-04-01") =>
    adult(fareId, { full_name: "Nico Pérez", birth_date: birth });

  it("quien cumple 18 el día de la salida ya es mayor (aunque hoy sea menor)", async () => {
    const o = await makeOuting();
    const { data, error } = await book(o.id, [adult(o.adult, { birth_date: "2009-06-15" })]);
    expect(error).toBeNull();
    const { data: b } = await service.from("bookings").select("guardian_dni").eq("id", data.booking_id).single();
    expect(b!.guardian_dni).toBeNull();
  });

  it("la edad se calcula con la fecha de Argentina de la salida, no con la de UTC", async () => {
    // Cumple 18 el 16/06: en UTC la salida ya es 16/06, pero en Argentina es 15/06 → menor.
    const o = await makeOuting();
    await expectRejected(
      book(o.id, [adult(o.adult, { birth_date: "2009-06-16" })]),
      /DNI de un adulto responsable/,
    );
  });

  it("con un menor y sin adulto responsable, rechaza", async () => {
    const o = await makeOuting();
    await expectRejected(book(o.id, [adult(o.adult), minor(o.minor)]), /DNI de un adulto responsable/);
  });

  it("acepta como responsable a un participante mayor", async () => {
    const o = await makeOuting();
    const grown = adult(o.adult);
    const { data, error } = await book(o.id, [grown, minor(o.minor)], { guardian: grown.dni });
    expect(error).toBeNull();
    const { data: b } = await service.from("bookings").select("guardian_dni").eq("id", data.booking_id).single();
    expect(b!.guardian_dni).toBe(grown.dni);
  });

  it("acepta un adulto responsable que no viaja", async () => {
    const o = await makeOuting();
    const { error } = await book(o.id, [minor(o.minor)], { guardian: "17123456" });
    expect(error).toBeNull();
  });

  it("no acepta como responsable a un menor de la reserva", async () => {
    const o = await makeOuting();
    const kid = minor(o.minor);
    await expectRejected(
      book(o.id, [kid, minor(o.minor, "2012-01-01")], { guardian: kid.dni }),
      /mayor de 18 el día de la salida/,
    );
  });

  it("valida el formato del DNI del responsable", async () => {
    const o = await makeOuting();
    await expectRejected(
      book(o.id, [minor(o.minor)], { guardian: "17.123.456" }),
      /DNI del adulto responsable/,
    );
  });

  it("sin menores, no guarda el DNI de responsable aunque llegue", async () => {
    const o = await makeOuting();
    const { data } = await book(o.id, [adult(o.adult)], { guardian: "17123456" });
    const { data: b } = await service.from("bookings").select("guardian_dni").eq("id", data.booking_id).single();
    expect(b!.guardian_dni).toBeNull();
  });
});

describe("upcoming_outings", () => {
  it("muestra publicadas y cerradas futuras, con lugares por confirmadas", async () => {
    const { id: pid } = await insertOne<{ id: string }>("proposals", { title: "Cartelera" });
    const outing = (status: string, capacity: number, startsAt = STARTS_AT) =>
      insertOne<{ id: string }>("outings", { proposal_id: pid, starts_at: startsAt, capacity, status });

    const open = await outing("published", 5);
    const full = await outing("published", 2);
    const closed = await outing("closed", 5);
    await outing("draft", 5);
    await outing("cancelled", 5);
    await outing("published", 5, "2026-01-10T21:00:00-03:00"); // pasada

    const fare = await insertOne<{ id: string }>("fares", { outing_id: open.id, name: "A", price: 1 });
    const fareFull = await insertOne<{ id: string }>("fares", { outing_id: full.id, name: "A", price: 1 });
    await seedBooking(open.id, fare.id, 2, "confirmed");
    await seedBooking(open.id, fare.id, 3, "pending");
    await seedBooking(full.id, fareFull.id, 2, "confirmed");

    const { data, error } = await anon.rpc("upcoming_outings", { p_proposal_id: pid });
    expect(error).toBeNull();
    const byId = Object.fromEntries(data.map((r: { outing_id: string }) => [r.outing_id, r]));
    expect(Object.keys(byId).sort()).toEqual([open.id, full.id, closed.id].sort());
    expect(byId[open.id]).toMatchObject({ status: "published", available: 3, bookable: true });
    expect(byId[full.id]).toMatchObject({ available: 0, bookable: false });
    expect(byId[closed.id]).toMatchObject({ status: "closed", available: 5, bookable: false });
  });

  it("sin propuesta, trae las de todas; nunca datos de personas", async () => {
    const { data, error } = await anon.rpc("upcoming_outings");
    expect(error).toBeNull();
    expect(data.length).toBeGreaterThan(0);
    expect(Object.keys(data[0]).sort()).toEqual(
      ["available", "bookable", "outing_id", "proposal_id", "starts_at", "status"].sort(),
    );
  });
});
