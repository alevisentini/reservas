import { expect, test, type Page } from "@playwright/test";
import { E2E_PREFIX } from "../support/env";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, uniqueTitle } from "../support/seed";

// A9. Bandeja de reservas: aprobar, rechazar y cancelar (docs/flujos.md).

const name = (what: string) => `${E2E_PREFIX}${what} ${crypto.randomUUID().slice(0, 6)}`;
const group = (page: Page, title: RegExp) => page.locator("section").filter({ has: page.getByRole("heading", { name: title }) });
// Visibles: la bandeja queda oculta en el DOM al ir a la ficha (Activity de Next).
const status = (page: Page, label: string) => page.getByText(label, { exact: true }).filter({ visible: true });

test("A9 · la bandeja agrupa: pagada sin lugar primero, sin cargo, esperando el pago y confirmadas", async ({
  page,
}) => {
  const proposalId = await seedProposal(uniqueTitle("Bandeja"));
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(25), capacity: 2 });
  const fare = fareIds[0];
  const confirmed = name("Confirmada");
  const paidNoPlace = name("SinLugar");
  const free = name("SinCargo");
  const unpaid = name("Impaga");
  await seedBooking(outingId, fare, 2, "confirmed", { contactName: confirmed, totalAmount: 14000, payment: "approved" });
  await seedBooking(outingId, fare, 1, "pending", { contactName: paidNoPlace, totalAmount: 7000, payment: "approved" });
  await seedBooking(outingId, fare, 1, "pending", { contactName: free, totalAmount: 0 });
  await seedBooking(outingId, fare, 1, "pending", { contactName: unpaid, totalAmount: 7000, payment: "rejected" });

  await open(page, "/admin");
  await page.getByRole("link", { name: "Reservas", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/reservas$/);

  const review = group(page, /^Para resolver/);
  await expect(review.getByRole("link", { name: paidNoPlace })).toBeVisible();
  await expect(review.getByText(/Pagó, pero no había lugar/).first()).toBeVisible();
  await expect(group(page, /^Sin cargo, para aprobar/).getByRole("link", { name: free })).toBeVisible();
  const waiting = group(page, /^Esperando el pago/);
  await expect(waiting.getByRole("link", { name: unpaid })).toBeVisible();
  await expect(waiting.getByRole("listitem").filter({ hasText: unpaid }).getByText("Pago: Rechazado")).toBeVisible();
  await expect(group(page, /^Confirmadas/).getByRole("link", { name: confirmed })).toBeVisible();

  // Aprobar la pagada sin lugar: la base controla el cupo.
  await review.getByRole("link", { name: paidNoPlace }).click();
  await expect(page.getByRole("heading", { level: 1, name: paidNoPlace })).toBeVisible();
  await page.getByRole("button", { name: "Aprobar" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Faltan 1 lugares: la salida tiene 0 libres/ }),
  ).toBeVisible();
  await expect(status(page, "Pendiente")).toBeVisible();
});

test("A9 · ficha con datos sensibles, aprobar una sin cargo y guardar notas", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Ficha"));
  const { outingId, fareIds } = await seedPublicOuting(proposalId, {
    date: futureDate(26),
    fares: [{ name: "Menores", price: 0 }],
  });
  const contact = name("Familia");
  const { id } = await seedBooking(outingId, fareIds[0], 2, "pending", {
    contactName: contact,
    names: ["Adulta Uno", "Nene Dos"],
    birthDates: ["1985-05-10", "2018-03-12"],
    guardianDni: "30111222",
  });

  await open(page, `/admin/reservas/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: contact })).toBeVisible();
  await expect(page.getByText("DNI del adulto responsable:")).toBeVisible();
  await expect(page.getByText("30111222")).toBeVisible();
  const kid = page.getByRole("listitem").filter({ hasText: "Nene Dos" });
  await expect(kid.getByText("Menor", { exact: true })).toBeVisible();
  await expect(kid.getByText(/nació el 12\/3\/2018/)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Adulta Uno" }).getByText("Menor", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Sin cargo: no pasa por Mercado Pago.")).toBeVisible();

  await page.getByRole("button", { name: "Aprobar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reserva aprobada." })).toBeVisible();
  await expect(status(page, "Confirmada")).toBeVisible();
  await expect(page.getByText(/Confirmada el .* por el admin/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Aprobar" })).toHaveCount(0);

  await page.getByLabel(/Notas internas/).fill("Llamar el día antes.");
  await page.getByRole("button", { name: "Guardar notas" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notas guardadas." })).toBeVisible();
  await open(page, `/admin/reservas/${id}`);
  await expect(page.getByLabel(/Notas internas/)).toHaveValue("Llamar el día antes.");

  // Borrarlas también se guarda (la columna es not null: queda vacía).
  await page.getByLabel(/Notas internas/).fill("");
  await page.getByRole("button", { name: "Guardar notas" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notas guardadas." })).toBeVisible();
  await open(page, `/admin/reservas/${id}`);
  await expect(page.getByLabel(/Notas internas/)).toHaveValue("");
});

test("A9 · rechazar con motivo y cancelar una confirmada", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Rechazo"));
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(27) });
  const pending = await seedBooking(outingId, fareIds[0], 1, "pending", { contactName: name("Rechazar"), totalAmount: 7000 });
  const confirmed = await seedBooking(outingId, fareIds[0], 1, "confirmed", {
    contactName: name("Cancelar"),
    totalAmount: 7000,
    payment: "approved",
  });

  await open(page, `/admin/reservas/${pending.id}`);
  await page.getByRole("button", { name: "Rechazar", exact: true }).click();
  await page.getByRole("button", { name: "Rechazar reserva" }).click(); // sin motivo: lo frena el navegador
  await expect(status(page, "Pendiente")).toBeVisible();
  await page.getByLabel(/Motivo del rechazo/).fill("La salida es solo para mayores.");
  await page.getByRole("button", { name: "Rechazar reserva" }).click();
  await expect(status(page, "Rechazada")).toBeVisible();
  await expect(page.getByText("La salida es solo para mayores.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar reserva" })).toHaveCount(0);

  await open(page, `/admin/reservas/${confirmed.id}`);
  let message = "";
  page.once("dialog", (dialog) => {
    message = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Cancelar reserva" }).click();
  await expect(status(page, "Cancelada")).toBeVisible();
  expect(message).toMatch(/devolvé el dinero desde Mercado Pago/);
  await expect(page.getByText(/Pagó y la reserva está cancelada. Devolvé el dinero/)).toBeVisible();
});

test("A9 · buscar por el código del mensaje de WhatsApp", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Codigo"));
  // Pasada y rechazada: no está en ningún grupo de la bandeja, pero el buscador la encuentra.
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { startsAt: "2026-01-10T21:00:00-03:00" });
  const contact = name("Buscada");
  const { id } = await seedBooking(outingId, fareIds[0], 1, "rejected", { contactName: contact, rejectionReason: "Sin lugar." });
  const code = id.slice(0, 8).toUpperCase();

  await open(page, "/admin/reservas");
  await expect(page.getByRole("link", { name: contact })).toHaveCount(0);
  await page.getByLabel("Buscar por código de reserva").fill(` #${code.toLowerCase()} `);
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/codigo=/);
  const results = page.locator("section").filter({ has: page.getByRole("heading", { name: "Búsqueda" }) });
  await expect(results.getByRole("link", { name: contact })).toBeVisible();
  await expect(results.getByText(`Código ${code}`)).toBeVisible();
  await results.getByRole("link", { name: contact }).click();
  await expect(page.getByRole("heading", { level: 1, name: contact })).toBeVisible();
  await expect(page.getByText(`Código ${code}`).filter({ visible: true })).toBeVisible();

  await open(page, "/admin/reservas?codigo=no-es");
  await expect(page.getByText(/Escribí el código de 8 letras y números/)).toBeVisible();
  await open(page, "/admin/reservas?codigo=ffffffff");
  await expect(page.getByText(/No hay reservas con el código FFFFFFFF/)).toBeVisible();
});

test("A9 · reserva inexistente o id inválido", async ({ page }) => {
  await open(page, "/admin/reservas/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText(/No encontramos la reserva/)).toBeVisible();
  await open(page, "/admin/reservas/no-es-un-id");
  await expect(page.getByText(/No encontramos la reserva/)).toBeVisible();
});
