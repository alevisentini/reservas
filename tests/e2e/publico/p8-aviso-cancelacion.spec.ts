import { expect, test, type Browser } from "@playwright/test";
import { E2E_PREFIX } from "../support/env";
import { bookingLinkIn, messagesTo, messageText, testEmail } from "../support/mailpit";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, uniqueTitle } from "../support/seed";

// P8. Aviso por mail cuando el Chimi cancela una salida (docs/flujos.md, ESPECIFICACION 6 quater).
// En la PC los mails van a Mailpit de Supabase local.

const contact = () => `${E2E_PREFIX}Aviso ${crypto.randomUUID().slice(0, 6)}`;

/** Abre el link del mail en un navegador sin la cookie de la reserva (otro celular). */
async function openInOtherBrowser(browser: Browser, link: string) {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await page.goto(link);
  return { ctx, page };
}

test("P8 · al cancelar la salida, las reservas activas con email reciben el aviso con el motivo", async ({
  page,
  browser,
}) => {
  const title = uniqueTitle("Aviso");
  const proposalId = await seedProposal(title);
  const { outingId, fareIds } = await seedPublicOuting(proposalId, {
    date: futureDate(29),
    fares: [{ name: "General", price: 5000 }],
  });
  const paidEmail = testEmail("p8-pago");
  const pendingEmail = testEmail("p8-pend");
  const rejectedEmail = testEmail("p8-rech");
  const paid = await seedBooking(outingId, fareIds[0], 2, "confirmed", {
    contactName: contact(),
    email: paidEmail,
    totalAmount: 10000,
    payment: "approved",
  });
  await seedBooking(outingId, fareIds[0], 1, "pending", { contactName: contact(), email: pendingEmail, totalAmount: 5000 });
  await seedBooking(outingId, fareIds[0], 1, "rejected", {
    contactName: contact(),
    email: rejectedEmail,
    rejectionReason: "Sin lugar",
  });
  const noEmail = await seedBooking(outingId, fareIds[0], 1, "confirmed", { contactName: contact() });

  await open(page, `/admin/salidas/${outingId}`);
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  const panel = page.getByRole("form", { name: /^Cancelar / });
  await expect(panel.getByText("Les vamos a mandar un mail a las 2 reservas pendientes y confirmadas con email.")).toBeVisible();
  await expect(panel.getByText(/Tiene 3 lugares confirmados/)).toBeVisible();
  // "Volver" cierra sin cancelar.
  await panel.getByRole("button", { name: "Volver" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText("Publicada", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await panel.getByLabel(/^Motivo/).fill("Por lluvia");
  await panel.getByRole("button", { name: "Cancelar salida" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Salida cancelada. Avisamos por mail a 2 reservas." }),
  ).toBeVisible();
  await expect(page.getByText("Cancelada", { exact: true })).toBeVisible();
  await expect(page.getByText("Motivo de la cancelación: Por lluvia")).toBeVisible();

  // Mail a la confirmada con pago: motivo, devolución y link; sin teléfono.
  await expect.poll(async () => (await messagesTo(paidEmail)).length).toBe(1);
  const [message] = await messagesTo(paidEmail);
  expect(message.Subject).toBe(`Se canceló la salida: ${title}, ${message.Subject.split(", ").pop()}`);
  const text = await messageText(message.ID);
  expect(text).toContain(`el Chimi canceló la salida ${title}`);
  expect(text).toContain("Motivo: Por lluvia");
  expect(text).toContain("2 personas");
  expect(text).toContain("Como ya pagaste, el Chimi te devuelve el dinero por Mercado Pago.");
  expect(text).toContain(paid.id.slice(0, 8).toUpperCase());
  expect(text).not.toContain("3425000000");

  // La pendiente también; la rechazada no.
  await expect.poll(async () => (await messagesTo(pendingEmail)).length).toBe(1);
  const pendingText = await messageText((await messagesTo(pendingEmail))[0].ID);
  expect(pendingText).toContain("No tenés que pagar nada.");
  expect(await messagesTo(rejectedEmail)).toHaveLength(0);

  // El link abre la reserva en otro navegador, con el motivo.
  const other = await openInOtherBrowser(browser, bookingLinkIn(text));
  await expect(other.page).toHaveURL(new RegExp(`/reserva/${paid.id}$`));
  await expect(other.page.getByText("Esta salida se canceló: Por lluvia")).toBeVisible();
  await other.ctx.close();

  // La ficha muestra el aviso y deja reenviarlo.
  await open(page, `/admin/reservas/${paid.id}`);
  await expect(page.getByText(/Aviso de la cancelación enviado el/)).toBeVisible();
  await page.getByRole("button", { name: "Reenviar aviso" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Aviso de la cancelación enviado." })).toBeVisible();
  await expect.poll(async () => (await messagesTo(paidEmail)).length).toBe(2);

  // Una reserva anterior al email obligatorio, sin email: no recibe nada y la ficha lo dice.
  await open(page, `/admin/reservas/${noEmail.id}`);
  await expect(page.getByText("No dejó email: no recibe el aviso de la cancelación.")).toBeVisible();
  await expect(page.getByRole("button", { name: /aviso/i })).toHaveCount(0);
});

test("P8 · sin reservas con email, cancelar lo dice y no manda nada", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("SinAviso"));
  const { outingId } = await seedPublicOuting(proposalId, { date: futureDate(29) });

  await open(page, `/admin/salidas/${outingId}`);
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  const panel = page.getByRole("form", { name: /^Cancelar / });
  await expect(panel.getByText("No hay reservas con email para avisar.")).toBeVisible();
  await panel.getByRole("button", { name: "Cancelar salida" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Salida cancelada. No había reservas con email para avisar." }),
  ).toBeVisible();
  await expect(page.getByText("Cancelada", { exact: true })).toBeVisible();
});
