import { expect, test, type Page } from "@playwright/test";
import {
  acceptPrivacy,
  adult,
  bookingById,
  contactName,
  countOf,
  expectBookingCreated,
  fillContact,
  fillPerson,
  minus,
  plus,
  submit,
} from "../support/booking";
import { testEmail, messagesTo } from "../support/mailpit";
import { open } from "../support/nav";
import {
  futureDate,
  seedBooking,
  seedProposal,
  seedPublicOuting,
  setBookingsEnabled,
  uniqueTitle,
} from "../support/seed";

// P5. Reserva sin pago (docs/flujos.md): se decide por el total de la reserva, no por la salida.
// Desde el 18/12 se confirma sola al enviarla (si hay lugar), salvo que la propuesta pida
// aprobar las reservas sin cargo a mano.
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

// Salida con tarifas mixtas: una paga y una gratis.
async function mixedOuting(manual = false) {
  const id = await seedProposal(uniqueTitle("Sin pago"), { manual_free_approval: manual });
  return seedPublicOuting(id, {
    date: futureDate(25),
    fares: [
      { name: "General", price: 5000 },
      { name: "Socios", price: 0 },
    ],
  });
}

const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });

/** Elige dos personas con la tarifa gratis y completa el formulario. */
async function fillTwoFree(page: Page, email?: string) {
  await plus(page, "Socios").click();
  await plus(page, "Socios").click();
  await minus(page, "General").click();
  await expect(countOf(page, "General")).toHaveText("0");
  await expect(countOf(page, "Socios")).toHaveText("2");
  await fillPerson(page, 0, adult());
  await fillPerson(page, 1, adult());
  await fillContact(page, { name: contactName(), email });
  await expect(page.getByText("Sin cargo")).toBeVisible();
}

test.describe("P5 · reserva sin pago", () => {
  test("solo tarifas gratis: no se paga, queda confirmada al enviarla y llega el mail", async ({ page }) => {
    const o = await mixedOuting();
    const email = testEmail("p5");
    await open(page, `/reservar/${o.outingId}`);
    await fillTwoFree(page, email);
    await expect(page.getByText("Esta reserva no se paga. Tu lugar queda confirmado al enviarla.")).toBeVisible();
    await acceptPrivacy(page);
    await submit(page);

    const id = await expectBookingCreated(page, "Tu reserva");
    await expect(shown(page, "Confirmada")).toBeVisible();
    await expect(shown(page, "Tu lugar está confirmado. ¡Nos vemos en la salida!")).toBeVisible();
    await expect(page.getByRole("button", { name: /con Mercado Pago/ }).filter({ visible: true })).toHaveCount(0);

    const b = await bookingById(id);
    expect(b).toMatchObject({ status: "confirmed", total_amount: 0 });
    expect(b.participants.every((p) => p.fare_id === o.fareIds[1])).toBe(true);
    await expect.poll(async () => (await messagesTo(email)).length).toBe(1);
  });

  test("si la propuesta pide aprobarlas a mano, queda pendiente", async ({ page }) => {
    const o = await mixedOuting(true);
    await open(page, `/reservar/${o.outingId}`);
    await fillTwoFree(page);
    await expect(
      page.getByText("Esta reserva no se paga. Tu lugar queda confirmado cuando el Chimi apruebe tu inscripción."),
    ).toBeVisible();
    await acceptPrivacy(page);
    await submit(page);

    const id = await expectBookingCreated(page);
    await expect(shown(page, "Pendiente")).toBeVisible();
    // (Filtrado por texto: en desarrollo Next suma su propio role="status".)
    await expect(page.getByRole("status").filter({ hasText: /^Esta reserva no se paga/ })).toBeVisible();
    expect(await bookingById(id)).toMatchObject({ status: "pending", total_amount: 0 });
  });

  test("sin lugar para todos, no se crea y el formulario lo dice", async ({ page }) => {
    const id = await seedProposal(uniqueTitle("Sin pago"));
    const o = await seedPublicOuting(id, { date: futureDate(25), capacity: 1, fares: [{ name: "Socios", price: 0 }] });
    await open(page, `/reservar/${o.outingId}`);
    // Alguien ocupa el último lugar mientras se completa el formulario.
    await fillPerson(page, 0, adult());
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await seedBooking(o.outingId, o.fareIds[0], 1, "confirmed");
    await submit(page);
    await expect(
      page.getByRole("alert").filter({ hasText: "Se completó el cupo de esta salida mientras completabas el formulario." }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/reservar/${o.outingId}$`));
  });

  test("con una sola persona paga, ya hay que pagar", async ({ page }) => {
    const o = await mixedOuting();
    await open(page, `/reservar/${o.outingId}`);
    await plus(page, "Socios").click();
    await fillPerson(page, 0, adult());
    await fillPerson(page, 1, adult());
    await fillContact(page, { name: contactName() });
    await expect(page.getByText("Total $5.000")).toBeVisible();
    await expect(page.getByText("Después de enviar la reserva pagás con Mercado Pago. Tu lugar queda confirmado cuando se acredite tu pago.")).toBeVisible();
    await acceptPrivacy(page);
    await submit(page);

    const id = await expectBookingCreated(page);
    await expect(shown(page, "Pendiente de pago")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Pagar $5.000 con Mercado Pago" }).filter({ visible: true }),
    ).toBeVisible();
    expect((await bookingById(id)).total_amount).toBe(5000);
  });
});
