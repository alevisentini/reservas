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
import { open } from "../support/nav";
import { futureDate, seedProposal, seedPublicOuting, setBookingsEnabled, uniqueTitle } from "../support/seed";

// P5. Reserva sin pago (docs/flujos.md): se decide por el total de la reserva, no por la salida.
// Parte pública (fase 3). La aprobación del admin llega en la fase 4.
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

// Salida con tarifas mixtas: una paga y una gratis.
async function mixedOuting() {
  const id = await seedProposal(uniqueTitle("Sin pago"));
  return seedPublicOuting(id, {
    date: futureDate(25),
    fares: [
      { name: "General", price: 5000 },
      { name: "Socios", price: 0 },
    ],
  });
}

const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });

test.describe("P5 · reserva sin pago", () => {
  test("solo tarifas gratis en una salida con tarifas pagas: no se paga y queda pendiente", async ({ page }) => {
    const o = await mixedOuting();
    await open(page, `/reservar/${o.outingId}`);
    await plus(page, "Socios").click();
    await plus(page, "Socios").click();
    await minus(page, "General").click();
    await expect(countOf(page, "General")).toHaveText("0");
    await expect(countOf(page, "Socios")).toHaveText("2");
    await fillPerson(page, 0, adult());
    await fillPerson(page, 1, adult());
    await fillContact(page, { name: contactName() });
    await expect(page.getByText("Sin cargo")).toBeVisible();
    await expect(
      page.getByText("Esta reserva no se paga. Tu lugar queda confirmado cuando el Chimi apruebe tu inscripción."),
    ).toBeVisible();
    await acceptPrivacy(page);
    await submit(page);

    const id = await expectBookingCreated(page);
    await expect(shown(page, "Pendiente")).toBeVisible();
    // (Filtrado por texto: en desarrollo Next suma su propio role="status".)
    await expect(page.getByRole("status").filter({ hasText: /^Esta reserva no se paga/ })).toBeVisible();
    await expect(shown(page, "Sin cargo")).toBeVisible();
    await expect(page.getByRole("button", { name: /con Mercado Pago/ }).filter({ visible: true })).toHaveCount(0);

    const b = await bookingById(id);
    expect(b).toMatchObject({ status: "pending", total_amount: 0 });
    expect(b.participants.every((p) => p.fare_id === o.fareIds[1])).toBe(true);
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
