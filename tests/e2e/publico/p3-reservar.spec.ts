import { expect, test, type Page } from "@playwright/test";
import {
  acceptPrivacy,
  addDays,
  adult,
  bookingById,
  bookingsCount,
  contactName,
  contactSection,
  countOf,
  expectBookingCreated,
  fillContact,
  fillPerson,
  guardianSection,
  minus,
  person,
  peopleSection,
  plus,
  submit,
  toArgDate,
  yearsBefore,
} from "../support/booking";
import { service } from "../support/env";
import { open } from "../support/nav";
import {
  futureDate,
  seedBooking,
  seedProposal,
  seedPublicOuting,
  setBookingsEnabled,
  uniqueTitle,
} from "../support/seed";

// P3. Reservar con participantes y menores (docs/flujos.md). Como cualquier visitante: sin sesión.
test.use({ storageState: { cookies: [], origins: [] } });

// Las reservas del público arrancan cerradas en la base: estos tests las abren y las vuelven a
// cerrar (global-teardown también las cierra si algo se corta en el medio).
test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

const FARES = [
  { name: "Adulto", price: 7000 },
  { name: "Menor", price: 4500 },
  { name: "Bebé", price: 0 },
];

/** Propuesta con una salida publicada dentro de 30 días (nunca un 29/02). */
async function outing(opts: { capacity?: number; fares?: { name: string; price: number }[] } = {}) {
  const date = futureDate(30).endsWith("-02-29") ? futureDate(31) : futureDate(30);
  const proposalId = await seedProposal(uniqueTitle("Reserva"));
  const seeded = await seedPublicOuting(proposalId, { date, capacity: opts.capacity, fares: opts.fares ?? FARES });
  return { ...seeded, proposalId, date };
}

const openForm = (page: Page, outingId: string) => open(page, `/reservar/${outingId}`);

test.describe("P3 · reserva completa", () => {
  test("un adulto: se crea pendiente, con los datos normalizados y el código en una cookie privada", async ({
    page,
    context,
    browserName,
  }) => {
    const o = await outing();
    const contact = contactName();
    const ana = adult({ dni: "30.123.456", notes: "Vegetariana" });

    await openForm(page, o.outingId);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(countOf(page, "Adulto")).toHaveText("1");
    await fillPerson(page, 0, ana);
    await fillContact(page, { name: contact, phone: "+54 9 (342) 512-3456", email: "  Ana@Example.COM " });
    await expect(page.getByText("Total $7.000")).toBeVisible();
    await expect(page.getByText("Después de enviar la reserva pagás con Mercado Pago. Tu lugar queda confirmado cuando se acredite tu pago.")).toBeVisible();
    await acceptPrivacy(page);
    await submit(page);

    const id = await expectBookingCreated(page);
    const b = await bookingById(id);
    expect(b).toMatchObject({
      outing_id: o.outingId,
      contact_name: contact,
      contact_phone: "5493425123456",
      contact_email: "ana@example.com",
      status: "pending",
      total_amount: 7000,
      guardian_dni: null,
    });
    expect(b.participants).toEqual([
      expect.objectContaining({
        full_name: ana.name,
        dni: "30123456",
        fare_id: o.fareIds[0],
        birth_date: "1985-03-10",
        notes: "Vegetariana",
      }),
    ]);

    // El código secreto no va en la URL: queda en una cookie httpOnly que solo viaja a esa reserva.
    expect(page.url()).not.toMatch(/[0-9a-f]{64}/);
    const [cookie] = (await context.cookies(page.url())).filter((c) => c.name === "chimi_reserva");
    expect(cookie).toMatchObject({ httpOnly: true, path: `/reserva/${id}` });
    // El WebKit de Playwright en Windows no maneja SameSite y siempre informa "None" (Safari en el
    // iPhone sí respeta Lax): ahí no se controla.
    if (browserName !== "webkit") expect(cookie.sameSite).toBe("Lax");
    expect(cookie.value).toMatch(/^[0-9a-f]{64}$/);
    const elsewhere = await context.cookies(new URL("/", page.url()).toString());
    expect(elsewhere.some((c) => c.name === "chimi_reserva")).toBe(false);
  });

  test("varias tarifas con un menor y un participante como responsable", async ({ page }) => {
    const o = await outing();
    const contact = contactName();
    const mamá = adult();
    const papá = adult();
    const kid = { name: "Nico Prueba", dni: "50.111.222", birth: "01/04/2016", notes: "Celíaco" };

    await openForm(page, o.outingId);
    await plus(page, "Adulto").click();
    await plus(page, "Menor").click();
    await expect(countOf(page, "Adulto")).toHaveText("2");
    await expect(countOf(page, "Menor")).toHaveText("1");
    await expect(peopleSection(page).getByRole("listitem")).toHaveCount(3);
    await expect(person(page, 2)).toContainText("Menor");

    await fillPerson(page, 0, mamá);
    await fillPerson(page, 1, papá);
    await fillPerson(page, 2, kid);
    await expect(person(page, 2).getByText("Menor el día de la salida")).toBeVisible();
    await expect(page.getByText("Total $18.500")).toBeVisible();

    // Solo los mayores se ofrecen como responsables.
    const g = guardianSection(page);
    await expect(g.getByRole("radio")).toHaveCount(3);
    await expect(g.getByRole("radio", { name: kid.name })).toHaveCount(0);
    await g.getByRole("radio", { name: papá.name }).check();

    await fillContact(page, { name: contact });
    await acceptPrivacy(page);
    await submit(page);

    const b = await bookingById(await expectBookingCreated(page));
    expect(b.total_amount).toBe(18_500);
    expect(b.guardian_dni).toBe(papá.dni);
    expect(b.participants).toHaveLength(3);
    expect(b.participants.find((p) => p.dni === "50111222")).toMatchObject({
      fare_id: o.fareIds[1],
      birth_date: "2016-04-01",
      notes: "Celíaco",
    });
  });

  test("un menor solo, con un adulto responsable que no viaja", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Menor").click();
    await minus(page, "Adulto").click();
    await expect(peopleSection(page).getByRole("listitem")).toHaveCount(1);

    await fillPerson(page, 0, { name: "Nico Solo", dni: "50222333", birth: "15/08/2012" });
    const g = guardianSection(page);
    await g.getByRole("radio", { name: "Otro adulto que no viaja" }).check();
    await g.getByLabel("DNI del adulto responsable").fill("17.123.456");
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);

    const b = await bookingById(await expectBookingCreated(page));
    expect(b.guardian_dni).toBe("17123456");
    expect(b.total_amount).toBe(4500);
  });

  test("reserva sin cargo: no se paga y queda confirmada al enviarla", async ({ page }) => {
    const o = await outing({ fares: [{ name: "Entrada libre", price: 0 }] });
    await openForm(page, o.outingId);
    await fillPerson(page, 0, adult());
    await fillContact(page, { name: contactName() });
    await expect(page.getByText("Sin cargo")).toBeVisible();
    await expect(page.getByText("Esta reserva no se paga. Tu lugar queda confirmado al enviarla.")).toBeVisible();
    await acceptPrivacy(page);
    await submit(page);

    const b = await bookingById(await expectBookingCreated(page, "Tu reserva"));
    expect(b.total_amount).toBe(0);
    expect(b.status).toBe("confirmed");
  });

  test("un DNI que ya tiene una reserva activa en la salida no puede reservar de nuevo", async ({ page }) => {
    const o = await outing();
    const ana = adult();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, ana);
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expectBookingCreated(page);

    await openForm(page, o.outingId);
    await fillPerson(page, 0, ana);
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expect(
      page.getByText(`El DNI ${ana.dni.replace(/\D/g, "")} ya tiene una reserva para esta salida.`).filter({ visible: true }),
    ).toBeVisible();
  });

  test("las pendientes no ocupan lugar: se puede reservar aunque haya pendientes por todo el cupo", async ({ page }) => {
    const o = await outing({ capacity: 2 });
    await seedBooking(o.outingId, o.fareIds[0], 2, "pending");
    await openForm(page, o.outingId);
    await expect(page.getByText("Quedan 2 lugares")).toBeVisible();
    await plus(page, "Adulto").click();
    await fillPerson(page, 0, adult());
    await fillPerson(page, 1, adult());
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expectBookingCreated(page);
  });
});

test.describe("P3 · menores al día de la salida", () => {
  test("cumple 18 el día de la salida: es mayor (no pide responsable)", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, adult({ birth: toArgDate(yearsBefore(o.date, 18)) }));
    await expect(person(page, 0).getByText("Menor el día de la salida")).toHaveCount(0);
    await expect(guardianSection(page)).toHaveCount(0);
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    const b = await bookingById(await expectBookingCreated(page));
    expect(b.guardian_dni).toBeNull();
  });

  test("cumple 18 el día después de la salida: es menor y pide responsable", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, adult({ birth: toArgDate(addDays(yearsBefore(o.date, 18), 1)) }));
    await expect(person(page, 0).getByText("Menor el día de la salida")).toBeVisible();
    await expect(guardianSection(page)).toBeVisible();

    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expect(guardianSection(page).getByText("Como va un menor, elegí quién es el adulto responsable.")).toBeVisible();
  });

  test("si el menor deja de serlo (se corrige la fecha), desaparece el responsable", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await person(page, 0).getByLabel("Nacimiento").fill("01/01/2015");
    await expect(guardianSection(page)).toBeVisible();
    await person(page, 0).getByLabel("Nacimiento").fill("01/01/1990");
    await expect(guardianSection(page)).toHaveCount(0);
  });

  test("la fecha se escribe solo con números: las barras se ponen solas", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    const birth = person(page, 0).getByLabel("Nacimiento");
    await birth.pressSequentially("01012015");
    await expect(birth).toHaveValue("01/01/2015");
    await expect(guardianSection(page)).toBeVisible();
  });
});

test.describe("P3 · validaciones", () => {
  test("enviar vacío marca cada campo, lleva el foco al primero y no crea nada", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await submit(page);

    await expect(page.getByRole("alert").filter({ hasText: "Revisá los datos marcados en rojo." })).toBeVisible();
    const block = person(page, 0);
    await expect(block.getByText("Escribí nombre y apellido.")).toBeVisible();
    await expect(block.getByText("El DNI tiene que tener 7 u 8 números.")).toBeVisible();
    await expect(block.getByText("Escribí la fecha de nacimiento como dd/mm/aaaa.")).toBeVisible();
    await expect(contactSection(page).getByText("Escribí tu nombre y apellido.")).toBeVisible();
    await expect(contactSection(page).getByText(/Escribí un teléfono con código de área/)).toBeVisible();
    // El email es obligatorio desde el 18/12.
    await expect(
      contactSection(page).getByText("Escribí tu email: por ahí te mandamos la confirmación."),
    ).toBeVisible();
    await expect(page.getByText("Para reservar tenés que aceptar el uso de los datos.")).toBeVisible();

    await expect(block.getByLabel("Nombre y apellido")).toBeFocused();
    await expect(block.getByLabel("Nombre y apellido")).toHaveAttribute("aria-invalid", "true");
    expect(await bookingsCount(o.outingId)).toBe(0);

    // Al corregir un campo, su error se va.
    await block.getByLabel("Nombre y apellido").fill("Ana");
    await expect(block.getByText("Escribí nombre y apellido.")).toHaveCount(0);
    await expect(block.getByLabel("Nombre y apellido")).not.toHaveAttribute("aria-invalid", "true");
    await expect(block.getByText("El DNI tiene que tener 7 u 8 números.")).toBeVisible();
  });

  test("al sumar o sacar personas, los errores de cada persona no quedan en otra fila", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Menor").click();
    await fillPerson(page, 0, adult());
    await fillPerson(page, 1, { name: "Nico Prueba", dni: "123", birth: "01/04/2016" });
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expect(person(page, 1).getByText("El DNI tiene que tener 7 u 8 números.")).toBeVisible();

    // Sumar un Adulto lo pone en la fila 2 y el menor pasa a la 3: el error no puede quedar
    // marcando a la persona nueva.
    await plus(page, "Adulto").click();
    await expect(peopleSection(page).getByRole("listitem")).toHaveCount(3);
    await expect(page.getByText("El DNI tiene que tener 7 u 8 números.")).toHaveCount(0);
    await expect(peopleSection(page).locator('[aria-invalid="true"]')).toHaveCount(0);
  });

  test("si cambian las tarifas con el formulario abierto, pide recargar", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Bebé").click();
    await minus(page, "Adulto").click();
    await fillPerson(page, 0, adult());
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    // El admin saca la tarifa mientras tanto.
    const { error } = await service().from("fares").delete().eq("id", o.fareIds[2]);
    expect(error).toBeNull();
    await submit(page);

    await expect(
      page.getByRole("alert").filter({ hasText: "Cambiaron las tarifas de esta salida. Recargá la página" }),
    ).toBeVisible();
    expect(await bookingsCount(o.outingId)).toBe(0);
  });

  test("formatos inválidos: DNI, fecha, teléfono y email", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, { name: "Ana", dni: "12345", birth: "31/02/1990" });
    await fillContact(page, { name: contactName(), phone: "342 51", email: "ana@" });
    await acceptPrivacy(page);
    await submit(page);

    const block = person(page, 0);
    await expect(block.getByText("El DNI tiene que tener 7 u 8 números.")).toBeVisible();
    await expect(block.getByText("Escribí la fecha de nacimiento como dd/mm/aaaa.")).toBeVisible();
    await expect(contactSection(page).getByText(/Escribí un teléfono con código de área/)).toBeVisible();
    await expect(contactSection(page).getByText("Revisá el email.", { exact: true })).toBeVisible();
    expect(await bookingsCount(o.outingId)).toBe(0);
  });

  test("fecha de nacimiento futura", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, adult({ birth: toArgDate(futureDate(2)) }));
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expect(person(page, 0).getByText("Escribí la fecha de nacimiento como dd/mm/aaaa.")).toBeVisible();
  });

  test("el mismo DNI dos veces", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Adulto").click();
    await fillPerson(page, 0, adult({ dni: "30111222" }));
    await fillPerson(page, 1, adult({ dni: "30.111.222" }));
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    await expect(person(page, 1).getByText("Este DNI ya está en la persona 1.")).toBeVisible();
    expect(await bookingsCount(o.outingId)).toBe(0);
  });

  test("sin aceptar el uso de los datos no se reserva", async ({ page }) => {
    const o = await outing();
    const contact = contactName();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, adult());
    await fillContact(page, { name: contact });
    await submit(page);
    await expect(page.getByText("Para reservar tenés que aceptar el uso de los datos.")).toBeVisible();
    expect(await bookingsCount(o.outingId, contact)).toBe(0);

    await acceptPrivacy(page);
    await submit(page);
    await expectBookingCreated(page);
  });

  test("con un menor, el responsable es obligatorio y el DNI del que no viaja se valida", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Menor").click();
    await fillPerson(page, 0, adult());
    await fillPerson(page, 1, { name: "Nico", dni: "50333444", birth: "01/01/2015" });
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    const g = guardianSection(page);
    await expect(g.getByText("Como va un menor, elegí quién es el adulto responsable.")).toBeVisible();
    await expect(g.getByRole("radio").first()).toBeFocused();

    await g.getByRole("radio", { name: "Otro adulto que no viaja" }).check();
    await g.getByLabel("DNI del adulto responsable").fill("17");
    await submit(page);
    await expect(g.getByText("El DNI del adulto responsable tiene que tener 7 u 8 números.")).toBeVisible();

    // El DNI de un menor de la reserva no sirve como responsable.
    await g.getByLabel("DNI del adulto responsable").fill("50.333.444");
    await submit(page);
    await expect(g.getByText("El adulto responsable tiene que ser mayor de 18 el día de la salida.")).toBeVisible();
    expect(await bookingsCount(o.outingId)).toBe(0);
  });

  test("si se saca a la persona elegida como responsable, hay que elegir otra", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Adulto").click();
    await plus(page, "Menor").click();
    const second = adult();
    await fillPerson(page, 0, adult());
    await fillPerson(page, 1, second);
    await fillPerson(page, 2, { name: "Nico", dni: "50444555", birth: "01/01/2015" });
    await guardianSection(page).getByRole("radio", { name: second.name }).check();

    await minus(page, "Adulto").click(); // saca al último adulto: el elegido
    await expect(guardianSection(page).getByRole("radio", { name: second.name })).toHaveCount(0);
    await expect(guardianSection(page).getByRole("radio", { checked: true })).toHaveCount(0);
  });
});

test.describe("P3 · cantidad de personas", () => {
  test("no deja pedir más que los lugares libres (por confirmadas) y siempre deja al menos una", async ({
    page,
  }) => {
    const o = await outing({ capacity: 3 });
    await seedBooking(o.outingId, o.fareIds[0], 1, "confirmed");
    await openForm(page, o.outingId);

    await expect(page.getByText("Quedan 2 lugares")).toBeVisible();
    await expect(page.getByText("Podés reservar hasta 2 lugares.")).toBeVisible();
    await expect(minus(page, "Adulto")).toBeDisabled();
    await expect(minus(page, "Menor")).toBeDisabled();

    await plus(page, "Menor").click();
    await expect(page.getByText("Llegaste al máximo de 2 personas por reserva.")).toBeVisible();
    for (const fare of ["Adulto", "Menor", "Bebé"]) await expect(plus(page, fare)).toBeDisabled();

    await minus(page, "Menor").click();
    await expect(plus(page, "Adulto")).toBeEnabled();
    await expect(peopleSection(page).getByRole("listitem")).toHaveCount(1);
  });

  test("con un solo lugar libre", async ({ page }) => {
    const o = await outing({ capacity: 2 });
    await seedBooking(o.outingId, o.fareIds[0], 1, "confirmed");
    await openForm(page, o.outingId);
    await expect(page.getByText("Queda 1 lugar", { exact: true })).toBeVisible();
    await expect(page.getByText("Queda 1 lugar: no se pueden sumar más personas.")).toBeVisible();
    await expect(plus(page, "Adulto")).toBeDisabled();
  });

  test("nunca más de 20 por reserva, aunque haya más lugares", async ({ page }) => {
    const o = await outing({ capacity: 50 });
    await openForm(page, o.outingId);
    await expect(page.getByText("Podés reservar hasta 20 lugares.")).toBeVisible();
    for (let i = 1; i < 20; i++) await plus(page, "Bebé").click();
    await expect(peopleSection(page).getByRole("listitem")).toHaveCount(20);
    await expect(plus(page, "Adulto")).toBeDisabled();
    await expect(page.getByText("Llegaste al máximo de 20 personas por reserva.")).toBeVisible();
  });

  test("los participantes quedan agrupados por tarifa, en el orden de las tarifas", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    await plus(page, "Bebé").click();
    await plus(page, "Adulto").click();
    await plus(page, "Menor").click();
    const labels = await peopleSection(page)
      .getByRole("listitem")
      .evaluateAll((items) => items.map((li) => li.querySelector("p")?.textContent ?? ""));
    expect(labels.map((t) => t.match(/Adulto|Menor|Bebé/)?.[0])).toEqual(["Adulto", "Adulto", "Menor", "Bebé"]);
  });
});

test.describe("P3 · cuando no se puede reservar", () => {
  test("se llena mientras se completa el formulario: avisa y no crea la reserva", async ({ page }) => {
    const o = await outing({ capacity: 2 });
    const contact = contactName();
    await openForm(page, o.outingId);
    await fillPerson(page, 0, adult());
    await fillContact(page, { name: contact });
    await acceptPrivacy(page);

    await seedBooking(o.outingId, o.fareIds[0], 2, "confirmed");
    await submit(page);
    await expect(
      page.getByRole("alert").filter({ hasText: "Se completó el cupo de esta salida mientras completabas el formulario." }),
    ).toBeVisible();
    expect(await bookingsCount(o.outingId, contact)).toBe(0);
  });

  test("reservas cerradas: no hay formulario, ni en el detalle ni entrando directo", async ({ page }) => {
    const o = await outing();
    await setBookingsEnabled(false);
    try {
      await open(page, `/propuestas/${o.proposalId}`);
      await expect(page.getByText("Muy pronto vas a poder reservar tu lugar desde acá.")).toBeVisible();
      await expect(page.getByRole("link", { name: "Reservar este día" })).toHaveCount(0);

      await openForm(page, o.outingId);
      await expect(page.getByText("Reservas en camino")).toBeVisible();
      await expect(page.getByRole("button", { name: "Enviar reserva" })).toHaveCount(0);
    } finally {
      await setBookingsEnabled(true);
    }
  });

  test("cupo completo por confirmadas", async ({ page }) => {
    const o = await outing({ capacity: 2 });
    await seedBooking(o.outingId, o.fareIds[0], 2, "confirmed");
    await openForm(page, o.outingId);
    await expect(page.getByText("Se completó el cupo de esta fecha.", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar reserva" })).toHaveCount(0);
    await page.getByRole("link", { name: /← Volver a/ }).click();
    await expect(page).toHaveURL(new RegExp(`/propuestas/${o.proposalId}$`));
  });

  test("inscripción cerrada por el admin", async ({ page }) => {
    const proposalId = await seedProposal(uniqueTitle("Cerrada"));
    const { outingId } = await seedPublicOuting(proposalId, { status: "closed" });
    await openForm(page, outingId);
    await expect(page.getByText("La inscripción para esta fecha está cerrada.", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar reserva" })).toHaveCount(0);
  });

  test("salida en borrador, cancelada, que ya empezó o inexistente: no disponible", async ({ page }) => {
    const proposalId = await seedProposal(uniqueTitle("No disponible"));
    const draft = await seedPublicOuting(proposalId, { status: "draft" });
    const cancelled = await seedPublicOuting(proposalId, { status: "cancelled" });
    const past = await seedPublicOuting(proposalId, { startsAt: "2026-01-10T21:00:00-03:00" });
    for (const id of [draft.outingId, cancelled.outingId, past.outingId, crypto.randomUUID(), "cualquier-cosa"]) {
      await openForm(page, id);
      await expect(page.getByText("Esta salida ya no está disponible")).toBeVisible();
      await expect(page.getByRole("button", { name: "Enviar reserva" })).toHaveCount(0);
    }
  });
});

test.describe("P3 · entrada y salida del formulario", () => {
  test("desde el detalle, 'Reservar este día' abre el formulario de esa fecha", async ({ page }) => {
    const o = await outing();
    await open(page, `/propuestas/${o.proposalId}`);
    await page.getByRole("link", { name: "Reservar este día" }).click();
    await expect(page).toHaveURL(new RegExp(`/reservar/${o.outingId}$`));
    await expect(page.getByRole("button", { name: "Enviar reserva" })).toBeVisible();

    await page.getByRole("link", { name: "← Volver a la salida" }).click();
    await expect(page).toHaveURL(new RegExp(`/propuestas/${o.proposalId}$`));
  });

  test("el aviso de privacidad se despliega", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    const notice = page.getByText(/Agencia de Acceso a la Información Pública/);
    await expect(notice).toBeHidden();
    await page.getByText("Cómo usamos tus datos").click();
    await expect(notice).toBeVisible();
    // Retención, mail y servicios externos (decisiones del 15/12/2026).
    await expect(page.getByText(/salvo que nos pidas borrarlos/)).toBeVisible();
    await expect(
      page.getByText(/la confirmación y, si se cancela la salida, el\s+aviso\) te llegan desde la cuenta de Gmail del Chimi/),
    ).toBeVisible();
    await expect(page.getByText(/la base de datos y el alojamiento de la página/)).toBeVisible();
  });

  test("muestra la política de cancelación de la propuesta antes de aceptar", async ({ page }) => {
    const o = await outing();
    await openForm(page, o.outingId);
    const policy = page.getByRole("region", { name: "Política de cancelación" });
    await expect(policy).toContainText("24 horas antes de la salida");
    await expect(
      page.getByRole("checkbox", { name: /Leí cómo se usan los datos y la política de cancelación/ }),
    ).toBeVisible();
  });
});
