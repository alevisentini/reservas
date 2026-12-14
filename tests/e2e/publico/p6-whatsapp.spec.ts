import { expect, test, type Page } from "@playwright/test";
import { giveBookingCookie } from "../support/booking";
import { service } from "../support/env";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, uniqueTitle } from "../support/seed";

// P6. Aviso por WhatsApp desde la página de la reserva (docs/flujos.md). Como cualquier visitante.
// Toca app_config.whatsapp: lo deja como estaba.
test.use({ storageState: { cookies: [], origins: [] } });

const PHONE = "5493425123456";

async function setWhatsapp(value: string) {
  const { error } = await service().from("app_config").update({ whatsapp: value }).eq("id", 1);
  if (error) throw error;
}

let previous = "";
test.beforeAll(async () => {
  const { data, error } = await service().from("app_config").select("whatsapp").eq("id", 1).single();
  if (error) throw error;
  previous = data.whatsapp as string;
});
test.afterAll(() => setWhatsapp(previous));

const button = (page: Page) => page.getByRole("link", { name: "Escribile al Chimi por WhatsApp" });

test("P6 · botón con el mensaje armado, sin datos sensibles", async ({ page }) => {
  await setWhatsapp(PHONE);
  const title = uniqueTitle("WhatsApp");
  const proposalId = await seedProposal(title);
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(21) });
  const b = await seedBooking(outingId, fareIds[0], 2, "pending", { contactName: "Ana Pérez", totalAmount: 14000 });
  await giveBookingCookie(page, b.id, b.token);
  await open(page, `/reserva/${b.id}`);

  await expect(button(page)).toBeVisible();
  await expect(button(page)).toHaveAttribute("target", "_blank");
  const href = (await button(page).getAttribute("href")) ?? "";
  const url = new URL(href);
  expect(url.origin + url.pathname).toBe(`https://wa.me/${PHONE}`);
  const text = url.searchParams.get("text") ?? "";
  expect(text).toContain("¡Hola Chimi! Soy Ana Pérez.");
  expect(text).toContain(title);
  expect(text).toContain("(2 personas)");
  expect(text).toContain(`Código de reserva: ${b.id.slice(0, 8).toUpperCase()}.`);
  expect(text).not.toContain("3425000000"); // ni el teléfono de quien reservó
  expect(text).not.toContain("DNI");
});

test("P6 · sin WhatsApp cargado no hay botón; en otro navegador, mensaje sin datos", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("SinWhatsApp"));
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(22) });
  const b = await seedBooking(outingId, fareIds[0], 1, "pending", { totalAmount: 7000 });

  await setWhatsapp("");
  await giveBookingCookie(page, b.id, b.token);
  await open(page, `/reserva/${b.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(button(page)).toHaveCount(0);

  // Sin la cookie la reserva "no existe": el botón no lleva nada de ella.
  await setWhatsapp(PHONE);
  await page.context().clearCookies();
  await open(page, `/reserva/${b.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No encontramos esta reserva");
  const text = new URL((await button(page).getAttribute("href")) ?? "").searchParams.get("text");
  expect(text).toBe("¡Hola Chimi! Tengo una consulta sobre mi reserva.");
});
