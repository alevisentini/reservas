import { expect, test } from "@playwright/test";
import { giveBookingCookie } from "../support/booking";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, setBookingsEnabled, uniqueTitle } from "../support/seed";

// P4. Pagar con Mercado Pago: lo que se puede probar sin Mercado Pago real. Que el pago se
// registre y confirme está en tests/db/payment-sync-server.test.ts (Mercado Pago simulado) y
// tests/unit/payment-sync.test.ts (firma del aviso).
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

async function pendingBooking() {
  const proposalId = await seedProposal(uniqueTitle("Pago"));
  const o = await seedPublicOuting(proposalId, { date: futureDate(20), fares: [{ name: "Adulto", price: 7000 }] });
  return seedBooking(o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000 });
}

test.describe("P4 · volver de Mercado Pago", () => {
  test("la vuelta lleva a la reserva y no confía en lo que dice la URL", async ({ page }) => {
    const b = await pendingBooking();
    await giveBookingCookie(page, b.id, b.token);

    // Un número de pago inventado y "approved" en la URL: la reserva sigue pendiente de pago.
    await open(page, `/reserva/${b.id}/volver?payment_id=123456789&collection_id=123456789&status=approved&external_reference=${b.id}`);
    await expect(page).toHaveURL(`/reserva/${b.id}`);
    await expect(page.getByText("Pendiente de pago", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pagar $7.000 con Mercado Pago" })).toBeVisible();
  });

  test("sin número de pago, o sin la cookie, solo lleva a la página", async ({ page }) => {
    const b = await pendingBooking();
    await open(page, `/reserva/${b.id}/volver?payment_id=123456789&status=approved`);
    await expect(page).toHaveURL(`/reserva/${b.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("No encontramos esta reserva");

    await giveBookingCookie(page, b.id, b.token);
    await open(page, `/reserva/${b.id}/volver`);
    await expect(page).toHaveURL(`/reserva/${b.id}`);
    await expect(page.getByText("Pendiente de pago", { exact: true })).toBeVisible();
  });

  test("con un id inválido lleva a la portada", async ({ page }) => {
    await open(page, "/reserva/no-es-un-id/volver?payment_id=1");
    await expect(page).toHaveURL("/");
  });
});

test.describe("P4 · aviso de Mercado Pago", () => {
  test("un aviso sin firma o con firma inventada no se acepta", async ({ request }) => {
    const url = "/api/mercadopago/webhook?data.id=123456789&type=payment";
    const data = { type: "payment", action: "payment.updated", data: { id: "123456789" } };

    const unsigned = await request.post(url, { data });
    // 401 con la clave configurada; 500 si el servidor local no tiene MP_WEBHOOK_SECRET.
    expect([401, 500]).toContain(unsigned.status());

    const forged = await request.post(url, {
      data,
      headers: { "x-signature": `ts=1765458300,v1=${"a".repeat(64)}`, "x-request-id": "req-1" },
    });
    expect([401, 500]).toContain(forged.status());
  });
});
