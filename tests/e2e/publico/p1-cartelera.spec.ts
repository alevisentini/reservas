import { expect, test, type Page } from "@playwright/test";
import { formatOutingDate } from "../../../src/lib/format";
import { open } from "../support/nav";
import {
  futureDate,
  seedBooking,
  seedPhotos,
  seedProposal,
  seedPublicOuting,
  uniqueTitle,
} from "../support/seed";

// P1. Ver la cartelera (docs/flujos.md): una tarjeta por propuesta con su próxima fecha.
// Como cualquier visitante. La base local puede tener otras propuestas: cada test busca las suyas.
test.use({ storageState: { cookies: [], origins: [] } });

/** Tarjeta de una propuesta en la home (es un link que contiene el título). */
const card = (page: Page, title: string) =>
  page.getByRole("link").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

const startsAt = (days: number, time = "21:00") => `${futureDate(days)}T${time}:00-03:00`;

test.describe("P1 · cartelera", () => {
  test("una salida publicada: título, bajada, fecha, precio y lugares; lleva al detalle", async ({ page }) => {
    const title = uniqueTitle("Cartelera");
    const id = await seedProposal(title, { short_description: "Mitos y leyendas del puerto." });
    const at = startsAt(15, "18:30");
    await seedPublicOuting(id, { startsAt: at, capacity: 12, fares: [{ name: "General", price: 7000 }] });

    await open(page, "/");
    await expect(page.getByRole("heading", { level: 1, name: "Salí a conocer Santa Fe" })).toBeVisible();
    const c = card(page, title);
    await expect(c).toHaveAttribute("href", `/propuestas/${id}`);
    await expect(c).toContainText("Mitos y leyendas del puerto.");
    await expect(c).toContainText(formatOutingDate(at));
    await expect(c).toContainText("$7.000");
    await expect(c).not.toContainText("desde");
    await expect(c).not.toContainText("fecha más");
    await expect(c).toContainText("Quedan 12 lugares");
    // Sin fotos, la ilustración del puente.
    await expect(c.locator("img")).toHaveAttribute("src", "/brand/bridge.svg");

    await c.click();
    await expect(page).toHaveURL(`/propuestas/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  });

  test("varias fechas: una sola tarjeta, '+N fechas más', 'desde' y la primera fecha con lugar", async ({ page }) => {
    const title = uniqueTitle("Varias");
    const id = await seedProposal(title);
    // La primera está llena por confirmadas: la tarjeta destaca la segunda.
    const full = await seedPublicOuting(id, { startsAt: startsAt(10), capacity: 2, fares: [{ name: "General", price: 9000 }] });
    await seedBooking(full.outingId, full.fareIds[0], 2, "confirmed");
    const second = startsAt(17);
    await seedPublicOuting(id, {
      startsAt: second,
      capacity: 8,
      fares: [
        { name: "General", price: 6000 },
        { name: "Menores", price: 0 },
      ],
    });
    await seedPublicOuting(id, { startsAt: startsAt(24), fares: [{ name: "General", price: 6000 }] });

    await open(page, "/");
    const c = card(page, title);
    await expect(c).toHaveCount(1);
    await expect(c).toContainText(formatOutingDate(second));
    await expect(c).toContainText("+2 fechas más");
    await expect(c).toContainText("desde $6.000");
    await expect(c).toContainText("Quedan 8 lugares");
  });

  test("lugares, cupo completo, inscripción cerrada y gratuita", async ({ page }) => {
    const make = async (
      what: string,
      opts: Parameters<typeof seedPublicOuting>[1],
      people = 0,
      status: "confirmed" | "pending" = "confirmed",
    ) => {
      const title = uniqueTitle(what);
      const id = await seedProposal(title);
      const o = await seedPublicOuting(id, { date: futureDate(20), ...opts });
      if (people) await seedBooking(o.outingId, o.fareIds[0], people, status);
      return title;
    };
    const one = await make("Uno", { capacity: 4 }, 3);
    // Las pendientes no descuentan.
    const pending = await make("Pendientes", { capacity: 3 }, 3, "pending");
    const full = await make("Lleno", { capacity: 2 }, 2);
    const closed = await make("Cerrada", { status: "closed" });
    const free = await make("Gratis", { fares: [{ name: "Entrada libre", price: 0 }] });

    await open(page, "/");
    await expect(card(page, one)).toContainText("Queda 1 lugar");
    await expect(card(page, pending)).toContainText("Quedan 3 lugares");
    await expect(card(page, full)).toContainText("Cupo completo");
    await expect(card(page, closed)).toContainText("Inscripción cerrada");
    await expect(card(page, free)).toContainText("Gratuita");
  });

  test("no aparecen las propuestas sin fechas próximas publicadas o cerradas", async ({ page }) => {
    const hidden: string[] = [];
    for (const [what, opts] of [
      ["Borrador", { status: "draft" }],
      ["Cancelada", { status: "cancelled" }],
      ["Pasada", { startsAt: new Date(Date.now() - 86_400_000).toISOString() }],
    ] as const) {
      const title = uniqueTitle(what);
      await seedPublicOuting(await seedProposal(title), opts);
      hidden.push(title);
    }
    const visible = uniqueTitle("Visible");
    await seedPublicOuting(await seedProposal(visible));

    await open(page, "/");
    await expect(card(page, visible)).toBeVisible();
    for (const title of hidden) await expect(card(page, title)).toHaveCount(0);
  });

  test("ordenadas por la fecha que muestra cada tarjeta", async ({ page }) => {
    const later = uniqueTitle("Después");
    const sooner = uniqueTitle("Antes");
    await seedPublicOuting(await seedProposal(later), { startsAt: startsAt(45) });
    await seedPublicOuting(await seedProposal(sooner), { startsAt: startsAt(44) });

    await open(page, "/");
    await expect(card(page, later)).toBeVisible();
    const titles = await page.getByRole("link").getByRole("heading").allTextContents();
    expect(titles.indexOf(sooner)).toBeGreaterThanOrEqual(0);
    expect(titles.indexOf(sooner)).toBeLessThan(titles.indexOf(later));
  });

  test("con fotos, la tarjeta usa la portada", async ({ page }) => {
    const title = uniqueTitle("Con fotos");
    const id = await seedProposal(title);
    await seedPublicOuting(id);
    const paths = await seedPhotos(id, 3, 1);

    await open(page, "/");
    await expect(card(page, title).locator("img")).toHaveAttribute("src", new RegExp(`/photos/${paths[1]}$`));
  });
});
