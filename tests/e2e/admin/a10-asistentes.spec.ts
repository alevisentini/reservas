import { expect, request, test } from "@playwright/test";
import { E2E_PREFIX } from "../support/env";
import { open } from "../support/nav";
import { futureDate, seedBooking, seedProposal, seedPublicOuting, uniqueTitle } from "../support/seed";

// A10. Lista de asistentes de una salida, para imprimir o descargar en CSV (docs/flujos.md).

const name = (what: string) => `${E2E_PREFIX}${what} ${crypto.randomUUID().slice(0, 6)}`;

test("A10 · lista de confirmados con DNI, menores y aclaraciones; impresión y CSV", async ({ page }) => {
  const title = uniqueTitle("Asistentes");
  const proposalId = await seedProposal(title);
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(28), capacity: 10 });
  const family = name("Familia");
  const solo = name("Solo");
  const pending = name("Pendiente");
  await seedBooking(outingId, fareIds[0], 2, "confirmed", {
    contactName: family,
    names: ["Adulta Uno", "Nene Dos"],
    birthDates: ["1985-05-10", "2018-03-12"],
    guardianDni: "30111222",
    notes: ["", "=Celíaco; sin TACC"],
  });
  await seedBooking(outingId, fareIds[0], 1, "confirmed", { contactName: solo, names: ["Solo Tres"] });
  await seedBooking(outingId, fareIds[0], 1, "pending", { contactName: pending, names: ["No Va"] });

  // Desde la salida.
  await open(page, `/admin/salidas/${outingId}`);
  await page.getByRole("link", { name: "Lista de asistentes" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/salidas/${outingId}/asistentes$`));
  await expect(page.getByRole("heading", { level: 1, name: "Asistentes" })).toBeVisible();
  await expect(page.getByText("3 personas confirmadas de 10 lugares · 2 reservas")).toBeVisible();
  await expect(page.getByText(/Hay 1 reserva pendiente: no están en la lista/)).toBeVisible();

  const list = page.getByRole("list", { name: "Participantes confirmados" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  const kid = list.getByRole("listitem").filter({ hasText: "Nene Dos" });
  await expect(kid.getByText("Menor", { exact: true })).toBeVisible();
  await expect(kid.getByText("Aclaraciones: =Celíaco; sin TACC")).toBeVisible();
  await expect(kid.getByText(/DNI adulto responsable 30111222/)).toBeVisible();
  await expect(list.getByRole("listitem").filter({ hasText: "Adulta Uno" }).getByText("Menor", { exact: true })).toHaveCount(0);
  await expect(list.getByText("No Va")).toHaveCount(0);

  // Impresión: tabla con columna para marcar, sin la banda ni las solapas.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Nene Dos (menor)" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Secciones del panel" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Imprimir" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect(page.getByRole("table")).toBeHidden();

  // CSV: lo baja el admin, separado por punto y coma y sin fórmulas.
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descargar CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^asistentes-e2e-asistentes-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.csv$/);

  const res = await page.request.get(`/admin/salidas/${outingId}/asistentes/csv`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect(res.headers()["cache-control"]).toContain("no-store");
  const csv = (await res.body()).toString("utf8");
  expect(csv.startsWith("﻿")).toBe(true);
  const lines = csv.slice(1).trim().split("\r\n");
  expect(lines).toHaveLength(4);
  expect(lines[0]).toMatch(/^"N\.º";"Participante";"DNI"/);
  expect(csv).toContain(`"'=Celíaco; sin TACC";"${family}";"=""3425000000""";"30111222"`);
  expect(csv).not.toContain("No Va");
});

test("A10 · sin confirmados, sin sesión e id inválido", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Vacia"));
  const { outingId, fareIds } = await seedPublicOuting(proposalId, { date: futureDate(29) });
  await seedBooking(outingId, fareIds[0], 1, "pending", { contactName: name("Pendiente") });

  await open(page, `/admin/salidas/${outingId}/asistentes`);
  await expect(page.getByText("Todavía no hay reservas confirmadas.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Descargar CSV" })).toHaveCount(0);

  // Sin sesión, el CSV no sale: el panel manda al login.
  const anon = await request.newContext({ baseURL: page.url(), storageState: { cookies: [], origins: [] } });
  const res = await anon.get(`/admin/salidas/${outingId}/asistentes/csv`, { maxRedirects: 0 });
  expect([307, 401]).toContain(res.status());
  expect(await res.text()).not.toContain("Participante");
  await anon.dispose();

  await open(page, "/admin/salidas/no-es-un-id/asistentes");
  await expect(page.getByText(/No encontramos la salida/)).toBeVisible();
});
