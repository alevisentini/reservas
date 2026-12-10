import { expect, test } from "@playwright/test";
import { open } from "../support/nav";
import { seedProposal, uniqueTitle } from "../support/seed";

// PNG de 1x1: alcanza para recorrer el achicado en el navegador y la subida.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

// A3. Fotos de una propuesta (docs/flujos.md).
test("A3 · la primera foto subida queda de portada", async ({ page }) => {
  const id = await seedProposal(uniqueTitle("Fotos"));
  await open(page, `/admin/propuestas/${id}`);

  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "puente.png", mimeType: "image/png", buffer: PNG });

  await expect(page.getByRole("img", { name: "Foto 1" })).toBeVisible();
  await expect(page.getByText("Portada", { exact: true })).toBeVisible();
  await expect(page.getByText("+ Agregar fotos")).toBeVisible();
});
