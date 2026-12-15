import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import {
  acceptPrivacy,
  adult,
  contactName,
  expectBookingCreated,
  fillContact,
  fillPerson,
  giveBookingCookie,
  person,
  plus,
  submit,
} from "../support/booking";
import { service } from "../support/env";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, setBookingsEnabled, uniqueTitle } from "../support/seed";

// P3, final: la página "reserva recibida" (/reserva/[id]). Solo la ve el navegador con la cookie
// de esa reserva. Como cualquier visitante: sin sesión de admin.
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

const FARES = [
  { name: "Adulto", price: 7000 },
  { name: "Menor", price: 4500 },
];

async function outing(opts: { status?: "published" | "cancelled"; fares?: { name: string; price: number }[] } = {}) {
  const title = uniqueTitle("Recibida");
  const proposalId = await seedProposal(title);
  const seeded = await seedPublicOuting(proposalId, {
    date: futureDate(20),
    status: opts.status,
    fares: opts.fares ?? FARES,
  });
  return { ...seeded, proposalId, title };
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const participants = (page: Page) => page.getByRole("list", { name: "Participantes" }).getByRole("listitem");
const notFound = (page: Page) => expect(heading(page)).toHaveText("No encontramos esta reserva");
const payButton = (page: Page) => page.getByRole("button", { name: /con Mercado Pago/ }).filter({ visible: true });

/** ¿El servidor local tiene credenciales de Mercado Pago? (.env.local) */
function mercadoPagoConfigured(): boolean {
  try {
    return /^MP_ACCESS_TOKEN=\S+/m.test(readFileSync(".env.local", "utf8"));
  } catch {
    return false;
  }
}

/** Reserva cargada en la base, con la cookie puesta en este navegador. Abre su página. */
async function openSeeded(page: Page, ...args: Parameters<typeof seedBooking>) {
  const b = await seedBooking(...args);
  await giveBookingCookie(page, b.id, b.token);
  await open(page, `/reserva/${b.id}`);
  return b;
}

test.describe("P3 · reserva recibida", () => {
  test("después de reservar muestra el resumen, sin datos sensibles, y se puede volver a abrir", async ({
    page,
    browser,
  }) => {
    const o = await outing();
    const contact = contactName();
    const ana = adult({ dni: "30.555.666", notes: "Vegetariana" });
    const beto = adult();

    await open(page, `/reservar/${o.outingId}`);
    await plus(page, "Adulto").click();
    await fillPerson(page, 0, ana);
    await fillPerson(page, 1, beto);
    await fillContact(page, { name: contact, phone: "342 512-9999", email: "ana@example.com" });
    await acceptPrivacy(page);
    await submit(page);
    const id = await expectBookingCreated(page);

    // Next deja el formulario anterior oculto en la página (para volver atrás): buscar solo lo visible.
    const shown = (text: string | RegExp) => page.getByText(text).filter({ visible: true });
    await expect(shown("¡Listo!")).toBeVisible();
    await expect(shown("Pendiente de pago")).toBeVisible();
    // (Filtrado por texto: en desarrollo Next suma su propio role="status".)
    await expect(
      page.getByRole("status").filter({ hasText: "Pagá con Mercado Pago para confirmar tu lugar." }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: o.title })).toHaveAttribute("href", `/propuestas/${o.proposalId}`);
    await expect(page.getByRole("heading", { name: "Quiénes van (2)" })).toBeVisible();
    await expect(participants(page)).toHaveText([`${ana.name}Adulto`, `${beto.name}Adulto`]);
    await expect(shown(`A nombre de ${contact}`)).toBeVisible();
    await expect(shown("Total $14.000")).toBeVisible();
    await expect(payButton(page)).toHaveText("Pagar $14.000 con Mercado Pago");

    // Nada de DNI, aclaraciones, teléfono ni email.
    const text = await page.locator("main").filter({ visible: true }).innerText();
    for (const secret of ["30555666", "30.555.666", beto.dni, "Vegetariana", "5129999", "ana@example.com"]) {
      expect(text).not.toContain(secret);
    }

    // Recargar la vuelve a mostrar (la cookie sigue ahí).
    await page.reload();
    await expect(heading(page)).toHaveText("Recibimos tu reserva");

    // Otro navegador, sin la cookie: no la ve.
    const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    try {
      const otherPage = await other.newPage();
      await open(otherPage, `/reserva/${id}`);
      await notFound(otherPage);
      await expect(otherPage.getByText(ana.name)).toHaveCount(0);
    } finally {
      await other.close();
    }
  });

  test("muestra la política de cancelación que se aceptó, aunque después cambie", async ({ page }) => {
    const proposalId = await seedProposal(uniqueTitle("Politica"), {
      cancellation_policy: "Hasta 72 horas antes: 100 %.\nDespués: 50 %.",
    });
    const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(20), fares: FARES });
    const b = await seedBooking(outingId, fareIds[0], 1, "pending", { totalAmount: 7000 });
    const { error } = await service()
      .from("proposals")
      .update({ cancellation_policy: "Sin devolución." })
      .eq("id", proposalId);
    if (error) throw error;

    await giveBookingCookie(page, b.id, b.token);
    await open(page, `/reserva/${b.id}`);
    const policy = page.getByRole("region", { name: "Política de cancelación" });
    await expect(policy).toContainText(/Hasta 72 horas antes: 100 %\.\s+Después: 50 %\./);
    await expect(policy).not.toContainText("Sin devolución.");
  });

  test("al volver atrás no se puede mandar la misma reserva otra vez", async ({ page }) => {
    const o = await outing();
    const ana = adult();
    await open(page, `/reservar/${o.outingId}`);
    await fillPerson(page, 0, ana);
    await fillContact(page, { name: contactName() });
    await acceptPrivacy(page);
    await submit(page);
    const id = await expectBookingCreated(page);

    await page.goBack();
    await expect(page).toHaveURL(`/reservar/${o.outingId}`);
    await expect(page.getByText("Ya enviaste esta reserva")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar reserva" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Ver mi reserva" })).toHaveAttribute("href", `/reserva/${id}`);

    // "Hacer otra reserva" muestra el formulario vacío.
    await page.getByRole("button", { name: "Hacer otra reserva" }).click();
    await expect(page.getByRole("button", { name: "Enviar reserva" })).toBeVisible();
    await expect(person(page, 0).getByLabel("Nombre y apellido")).toHaveValue("");
    await expect(page.getByRole("checkbox", { name: /Leí cómo se usan los datos/ })).not.toBeChecked();
  });

  test("con el id en mayúsculas lleva a la dirección en minúsculas (donde está la cookie)", async ({ page }) => {
    const o = await outing();
    const b = await seedBooking(o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000 });
    await giveBookingCookie(page, b.id, b.token);
    await open(page, `/reserva/${b.id.toUpperCase()}`);
    await expect(page).toHaveURL(`/reserva/${b.id}`);
    await expect(heading(page)).toHaveText("Recibimos tu reserva");
  });

  test("con el código de otra reserva, o con uno inventado, no la muestra", async ({ page }) => {
    const o = await outing();
    const mine = await seedBooking(o.outingId, o.fareIds[0], 1, "pending", { names: ["Mía Prueba"] });
    const theirs = await seedBooking(o.outingId, o.fareIds[0], 1, "pending", { names: ["Otra Persona"] });

    await giveBookingCookie(page, theirs.id, mine.token);
    await open(page, `/reserva/${theirs.id}`);
    await notFound(page);
    await expect(page.getByText("Otra Persona")).toHaveCount(0);

    await giveBookingCookie(page, mine.id, "0".repeat(64));
    await open(page, `/reserva/${mine.id}`);
    await notFound(page);
  });

  test("id inválido o inexistente: no la encuentra", async ({ page }) => {
    await open(page, "/reserva/no-es-un-id");
    await notFound(page);
    await open(page, `/reserva/${crypto.randomUUID()}`);
    await notFound(page);
    await expect(page.getByRole("link", { name: "← Ver todas las salidas" })).toHaveAttribute("href", "/");
  });
});

test.describe("P3 · estados de la reserva", () => {
  test("sin cargo: espera la aprobación del Chimi", async ({ page }) => {
    const o = await outing({ fares: [{ name: "Entrada libre", price: 0 }] });
    await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 0 });
    await expect(heading(page)).toHaveText("Recibimos tu reserva");
    await expect(page.getByText("Sin cargo")).toBeVisible();
    await expect(page.getByText(/Esta reserva no se paga/)).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
  });

  test("pago en revisión: no se puede pagar de nuevo", async ({ page }) => {
    const o = await outing();
    await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000, payment: "in_process" });
    await expect(heading(page)).toHaveText("Tu reserva");
    await expect(page.getByText("Pago en revisión")).toBeVisible();
    await expect(page.getByText(/Mercado Pago está revisando tu pago/)).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
  });

  test("pago rechazado: se puede intentar de nuevo", async ({ page }) => {
    const o = await outing();
    await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000, payment: "rejected" });
    await expect(page.getByText("Pago rechazado")).toBeVisible();
    await expect(page.getByText(/Podés intentar de nuevo/)).toBeVisible();
    await expect(payButton(page)).toHaveText("Pagar $7.000 con Mercado Pago");
  });

  test("pagada sin confirmar: la revisa el Chimi", async ({ page }) => {
    const o = await outing();
    await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000, payment: "approved" });
    await expect(page.getByText("Pago recibido")).toBeVisible();
    await expect(page.getByText(/el Chimi tiene que revisar tu reserva/)).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
  });

  test("sin lugar para todos: no deja pagar y lo explica", async ({ page }) => {
    const title = uniqueTitle("Recibida");
    const seeded = await seedPublicOuting(await seedProposal(title), { date: futureDate(20), capacity: 2, fares: FARES });
    await seedBooking(seeded.outingId, seeded.fareIds[0], 1, "confirmed", { totalAmount: 7000 });
    await openSeeded(page, seeded.outingId, seeded.fareIds[0], 2, "pending", { totalAmount: 14000 });
    await expect(page.getByText(/Ya no quedan lugares para todos los de esta reserva/)).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
  });

  test("con las reservas cerradas no deja pagar", async ({ page }) => {
    const o = await outing();
    await setBookingsEnabled(false);
    try {
      await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000 });
      await expect(page.getByText("Por ahora no se pueden hacer pagos. Probá de nuevo más tarde.")).toBeVisible();
      await expect(payButton(page)).toHaveCount(0);
    } finally {
      await setBookingsEnabled(true);
    }
  });

  test("sin credenciales de Mercado Pago: el botón avisa y no se va de la página", async ({ page }) => {
    test.skip(mercadoPagoConfigured(), "El servidor local tiene MP_ACCESS_TOKEN: pagar abriría Mercado Pago.");
    const o = await outing();
    const b = await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000 });
    await payButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "Todavía no se puede pagar online. Escribile al Chimi." })).toBeVisible();
    await expect(page).toHaveURL(`/reserva/${b.id}`);
  });

  test("confirmada", async ({ page }) => {
    const o = await outing();
    await openSeeded(page, o.outingId, o.fareIds[0], 2, "confirmed", { totalAmount: 14000 });
    await expect(heading(page)).toHaveText("Tu reserva");
    await expect(page.getByText("Confirmada", { exact: true })).toBeVisible();
    await expect(page.getByText(/Tu lugar está confirmado/)).toBeVisible();
  });

  test("rechazada, con el motivo", async ({ page }) => {
    const o = await outing();
    await openSeeded(page, o.outingId, o.fareIds[0], 1, "rejected", {
      totalAmount: 7000,
      rejectionReason: "Los datos no corresponden a esta salida.",
    });
    await expect(page.getByText("Rechazada", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "No pudimos confirmar esta reserva." }),
    ).toContainText("Motivo: Los datos no corresponden a esta salida.");
  });

  test("salida cancelada: lo avisa", async ({ page }) => {
    const o = await outing({ status: "cancelled" });
    await openSeeded(page, o.outingId, o.fareIds[0], 1, "pending", { totalAmount: 7000 });
    await expect(page.getByText("Esta salida se canceló.")).toBeVisible();
    await expect(page.getByText("Esta salida ya no está disponible, así que no se puede pagar.")).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
  });
});
