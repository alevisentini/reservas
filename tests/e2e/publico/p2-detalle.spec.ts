import { expect, test, type Page } from "@playwright/test";
import { formatOutingDate } from "../../../src/lib/format";
import { open } from "../support/nav";
import {
  futureDate,
  seedBooking,
  seedPhotos,
  seedProposal,
  seedPublicOuting,
  setBookingsEnabled,
  uniqueTitle,
} from "../support/seed";

// P2. Ver el detalle de una salida (docs/flujos.md): /propuestas/[id], con sus próximas fechas.
test.use({ storageState: { cookies: [], origins: [] } });

// Con las reservas abiertas aparece "Reservar este día"; un test las cierra para ver el aviso.
test.beforeAll(() => setBookingsEnabled(true));
test.afterAll(() => setBookingsEnabled(false));

const startsAt = (days: number, time = "21:00") => `${futureDate(days)}T${time}:00-03:00`;
const dates = (page: Page, heading: string) => page.getByRole("region", { name: heading }).getByRole("listitem");
const reserveLinks = (page: Page) => page.getByRole("link", { name: "Reservar este día" });
const unavailable = (page: Page) => expect(page.getByText("Esta salida ya no está disponible")).toBeVisible();

test.describe("P2 · detalle", () => {
  test("textos, fechas en orden con sus tarifas y lugares, y Reservar solo donde se puede", async ({ page }) => {
    const title = uniqueTitle("Detalle");
    const id = await seedProposal(title, {
      short_description: "Una vuelta por el puerto.",
      long_description: "Recorremos los galpones\ny terminamos en el dique.",
      meeting_point: "Puerto de Santa Fe, frente al casino",
      includes: "Guía y mate",
      what_to_bring: "Agua y protector solar",
      notes: "Se suspende con lluvia",
      cancellation_policy: "Hasta 48 horas antes: te devolvemos todo.",
    });
    const first = startsAt(8, "10:00");
    const second = startsAt(15, "18:30");
    const third = startsAt(22);
    const fourth = startsAt(29);
    // Cargadas desordenadas: la página las ordena por fecha.
    await seedPublicOuting(id, { startsAt: third, status: "closed" });
    const open1 = await seedPublicOuting(id, {
      startsAt: first,
      capacity: 10,
      fares: [
        { name: "General", price: 8000 },
        { name: "Jubilados", price: 5500 },
        { name: "Menores de 6", price: 0 },
      ],
    });
    const full = await seedPublicOuting(id, { startsAt: second, capacity: 2 });
    await seedBooking(full.outingId, full.fareIds[0], 2, "confirmed");
    const open2 = await seedPublicOuting(id, { startsAt: fourth, capacity: 5 });
    await seedBooking(open2.outingId, open2.fareIds[0], 2, "confirmed");
    await seedBooking(open2.outingId, open2.fareIds[0], 3, "pending");
    // Borrador y cancelada no aparecen.
    await seedPublicOuting(id, { startsAt: startsAt(9), status: "draft" });
    await seedPublicOuting(id, { startsAt: startsAt(11), status: "cancelled" });

    await open(page, `/propuestas/${id}`);
    await expect(page).toHaveTitle(`${title} · CHIMITUR`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText("Una vuelta por el puerto.")).toBeVisible();
    await expect(page.getByText("Puerto de Santa Fe, frente al casino")).toBeVisible();
    await expect(page.getByText(/Recorremos los galpones\s+y terminamos en el dique\./)).toBeVisible();
    for (const [heading, text] of [
      ["Qué incluye", "Guía y mate"],
      ["Qué llevar", "Agua y protector solar"],
      ["Para tener en cuenta", "Se suspende con lluvia"],
      ["Política de cancelación", "Hasta 48 horas antes: te devolvemos todo."],
    ]) {
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await expect(page.getByText(text)).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "← Todas las salidas" })).toHaveAttribute("href", "/");

    const list = dates(page, "Elegí tu fecha");
    await expect(list).toHaveCount(4);
    await expect(list.nth(0)).toContainText(formatOutingDate(first));
    await expect(list.nth(0)).toContainText("Quedan 10 lugares");
    await expect(list.nth(0).getByRole("term")).toHaveText(["General", "Jubilados", "Menores de 6"]);
    await expect(list.nth(0).getByRole("definition")).toHaveText(["$8.000", "$5.500", "Gratuita"]);
    await expect(list.nth(1)).toContainText(formatOutingDate(second));
    await expect(list.nth(1)).toContainText("Cupo completo");
    await expect(list.nth(2)).toContainText(formatOutingDate(third));
    await expect(list.nth(2)).toContainText("Inscripción cerrada");
    await expect(list.nth(3)).toContainText(formatOutingDate(fourth));
    // Solo descuentan las confirmadas (2 de 5); las 3 pendientes no.
    await expect(list.nth(3)).toContainText("Quedan 3 lugares");

    // Reservar solo en las fechas con lugar.
    await expect(reserveLinks(page)).toHaveCount(2);
    await expect(list.nth(0).getByRole("link", { name: "Reservar este día" })).toHaveAttribute(
      "href",
      `/reservar/${open1.outingId}`,
    );
    await expect(list.nth(3).getByRole("link", { name: "Reservar este día" })).toHaveAttribute(
      "href",
      `/reservar/${open2.outingId}`,
    );
  });

  test("una sola fecha y sin textos opcionales", async ({ page }) => {
    const title = uniqueTitle("Simple");
    const id = await seedProposal(title);
    await seedPublicOuting(id);

    await open(page, `/propuestas/${id}`);
    await expect(dates(page, "Fecha y tarifas")).toHaveCount(1);
    for (const heading of ["Qué incluye", "Qué llevar", "Para tener en cuenta"]) {
      await expect(page.getByRole("heading", { name: heading })).toHaveCount(0);
    }
    await expect(page.getByText("DÓNDE NOS VEMOS")).toHaveCount(0);
    // La política siempre está: si el admin no la cambió, la de 24 h.
    await expect(page.getByRole("heading", { name: "Política de cancelación" })).toBeVisible();
    await expect(page.getByText(/hasta 24 horas antes de la salida/)).toBeVisible();
  });

  test("con las reservas cerradas: aviso y sin botón Reservar", async ({ page }) => {
    const id = await seedProposal(uniqueTitle("Sin reservas"));
    await seedPublicOuting(id);
    await setBookingsEnabled(false);
    try {
      await open(page, `/propuestas/${id}`);
      await expect(page.getByText("Muy pronto vas a poder reservar tu lugar desde acá.")).toBeVisible();
      await expect(dates(page, "Fecha y tarifas")).toContainText("Quedan 20 lugares");
      await expect(reserveLinks(page)).toHaveCount(0);
    } finally {
      await setBookingsEnabled(true);
    }
  });

  test("galería: la portada primero, después el resto en orden", async ({ page }) => {
    const title = uniqueTitle("Galería");
    const id = await seedProposal(title);
    await seedPublicOuting(id);
    const paths = await seedPhotos(id, 3, 1);

    await open(page, `/propuestas/${id}`);
    const photos = page.getByRole("list", { name: `Fotos de ${title}` }).getByRole("img");
    await expect(photos).toHaveCount(3);
    for (const [i, path] of [paths[1], paths[0], paths[2]].entries()) {
      await expect(photos.nth(i)).toHaveAttribute("src", new RegExp(`/photos/${path}$`));
      await expect(photos.nth(i)).toHaveAttribute("alt", `Foto ${i + 1} de 3`);
    }
    await expect(page.getByText("3 fotos · deslizá para ver más")).toBeVisible();
  });

  test("no disponible: sin fechas próximas publicadas, inexistente o con id inválido", async ({ page }) => {
    const ids: string[] = [];
    for (const opts of [
      { status: "draft" },
      { status: "cancelled" },
      { startsAt: new Date(Date.now() - 86_400_000).toISOString() },
    ] as const) {
      const id = await seedProposal(uniqueTitle("No disponible"));
      await seedPublicOuting(id, opts);
      ids.push(id);
    }
    for (const id of [...ids, crypto.randomUUID(), "no-es-un-id"]) {
      await open(page, `/propuestas/${id}`);
      await unavailable(page);
      await expect(page.getByRole("heading", { name: "Elegí tu fecha" })).toHaveCount(0);
    }
  });
});
