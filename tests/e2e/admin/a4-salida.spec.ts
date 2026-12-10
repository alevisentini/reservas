import { expect, test } from "@playwright/test";
import { open, settled } from "../support/nav";
import { futureDate, seedProposal, uniqueTitle } from "../support/seed";

// A4. Crear una salida con tarifas (docs/flujos.md).
test("A4 · crear una salida con una tarifa paga y una gratuita", async ({ page }) => {
  const id = await seedProposal(uniqueTitle("Salida nueva"));
  await open(page, `/admin/propuestas/${id}`);
  await page.getByRole("link", { name: "+ Nueva salida" }).click();
  await page.waitForURL(/\/admin\/salidas\/nueva\?propuesta=/);
  await settled(page);

  await page.getByLabel("Fecha").fill(futureDate(30));
  await page.getByLabel("Hora").fill("21:00");
  await page.getByLabel("Cupo").fill("25");
  await page.getByLabel("Nombre").first().fill("Adulto");
  await page.getByLabel("Precio ($)").first().fill("4.5");

  // Error clave: el punto solo vale como separador de miles.
  await page.getByRole("button", { name: "Crear salida" }).click();
  await expect(page.getByText(/Poné un precio en pesos enteros/)).toBeVisible();

  await page.getByLabel("Precio ($)").first().fill("7.000");
  await expect(page.getByText("Se muestra: $7.000")).toBeVisible();
  await page.getByRole("button", { name: "+ Agregar tarifa" }).click();
  await page.getByLabel("Nombre").nth(1).fill("Menor");
  await page.getByLabel("Precio ($)").nth(1).fill("0");
  await expect(page.getByText("Se muestra: Gratuita")).toBeVisible();
  await page.getByRole("button", { name: "Crear salida" }).click();

  await expect(page).toHaveURL(/\/admin\/salidas\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Borrador", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Nombre").first()).toHaveValue("Adulto");
  await expect(page.getByLabel("Precio ($)").first()).toHaveValue("7000");
  await expect(page.getByLabel("Nombre").nth(1)).toHaveValue("Menor");
});
