import { expect, test, type Browser } from "@playwright/test";
import { E2E_PREFIX } from "../support/env";
import { bookingLinkIn, messagesTo, messageText, testEmail } from "../support/mailpit";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, setBookingsEnabled, uniqueTitle } from "../support/seed";

// P7. Mail de confirmación (docs/flujos.md). En la PC los mails van a Mailpit de Supabase local.
// Se confirma aprobando desde el panel (con la sesión de admin de los tests); el pago de Mercado
// Pago usa el mismo envío (tests de base y unitarios).

// El formulario de reserva solo se ve con las reservas abiertas.
test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

const contact = () => `${E2E_PREFIX}Mail ${crypto.randomUUID().slice(0, 6)}`;

/** Abre el link del mail en un navegador sin la cookie de la reserva (otro celular). */
async function openInOtherBrowser(browser: Browser, link: string) {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await page.goto(link);
  return { ctx, page };
}

test("P7 · al aprobar llega el mail, el link abre la reserva en otro navegador y se puede reenviar", async ({
  page,
  browser,
}) => {
  const proposalId = await seedProposal(uniqueTitle("Mail"), {
    meeting_point: "Puente Colgante",
    cancellation_policy: "Hasta 48 horas antes: 100 %.",
  });
  const { outingId, fareIds } = await seedPublicOuting(proposalId, {
    date: futureDate(27),
    fares: [{ name: "Menores", price: 0 }],
  });
  const email = testEmail("p7");
  const name = contact();
  const { id } = await seedBooking(outingId, fareIds[0], 2, "pending", { contactName: name, email });

  await open(page, `/admin/reservas/${id}`);
  await page.getByRole("button", { name: "Aprobar" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Reserva aprobada. Le mandamos el mail de confirmación." }),
  ).toBeVisible();

  await expect.poll(async () => (await messagesTo(email)).length).toBe(1);
  const [message] = await messagesTo(email);
  expect(message.Subject).toMatch(/^Reserva confirmada: E2E Mail /);
  const text = await messageText(message.ID);
  expect(text).toContain("Tu reserva está confirmada");
  expect(text).toContain("Puente Colgante");
  expect(text).toContain("2 personas");
  expect(text).toMatch(/Política de cancelación:\s+Hasta 48 horas antes: 100 %\./);
  expect(text).toContain(id.slice(0, 8).toUpperCase());
  expect(text).not.toContain("3425000000"); // ni el teléfono ni DNI
  const firstLink = bookingLinkIn(text);

  const first = await openInOtherBrowser(browser, firstLink);
  await expect(first.page).toHaveURL(new RegExp(`/reserva/${id}$`));
  await expect(first.page.getByRole("heading", { level: 1 })).toHaveText("Tu reserva");
  await expect(first.page.getByText("Confirmada", { exact: true })).toBeVisible();
  // Con la cookie ya puesta, la página abre sin el link.
  await first.page.goto(`/reserva/${id}`);
  await expect(first.page.getByRole("heading", { level: 1 })).toHaveText("Tu reserva");
  await first.ctx.close();

  // La ficha lo muestra y deja reenviar: llega otro mail y el link viejo deja de andar.
  await page.reload();
  await expect(page.getByText(/Mail de confirmación enviado el/)).toBeVisible();
  await page.getByRole("button", { name: "Reenviar mail" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Mail de confirmación enviado." })).toBeVisible();
  await expect.poll(async () => (await messagesTo(email)).length).toBe(2);

  const old = await openInOtherBrowser(browser, firstLink);
  await expect(old.page.getByRole("heading", { level: 1 })).toHaveText("No encontramos esta reserva");
  await old.ctx.close();

  const [latest] = await messagesTo(email);
  const fresh = await openInOtherBrowser(browser, bookingLinkIn(await messageText(latest.ID)));
  await expect(fresh.page.getByRole("heading", { level: 1 })).toHaveText("Tu reserva");
  await fresh.ctx.close();
});

test("P7 · una reserva anterior al email obligatorio, sin email, no recibe mail; un link con un código inventado no abre nada", async ({ page, browser }) => {
  const proposalId = await seedProposal(uniqueTitle("SinMail"));
  const { outingId, fareIds } = await seedPublicOuting(proposalId, {
    date: futureDate(27),
    fares: [{ name: "Menores", price: 0 }],
  });
  const { id } = await seedBooking(outingId, fareIds[0], 1, "pending", { contactName: contact() });

  await open(page, `/admin/reservas/${id}`);
  await page.getByRole("button", { name: "Aprobar" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Reserva aprobada\.$/ })).toBeVisible();
  await page.reload();
  await expect(page.getByText("No dejó email: no recibe mail de confirmación.")).toBeVisible();
  await expect(page.getByRole("button", { name: /mail/i })).toHaveCount(0);

  const fake = await openInOtherBrowser(browser, `/reserva/${id}/abrir?codigo=${"a".repeat(64)}`);
  await expect(fake.page).toHaveURL(new RegExp(`/reserva/${id}$`));
  await expect(fake.page.getByRole("heading", { level: 1 })).toHaveText("No encontramos esta reserva");
  await fake.ctx.close();
});

test("P7 · el formulario pide el email y avisa para qué es", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Aviso"));
  const { outingId } = await seedPublicOuting(proposalId, { date: futureDate(27) });
  await open(page, `/reservar/${outingId}`);
  await expect(
    page.getByText("Te mandamos la confirmación de la reserva y, si se cancela la salida, el aviso."),
  ).toBeVisible();
});
