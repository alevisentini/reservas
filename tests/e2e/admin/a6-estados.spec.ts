import { expect, test } from "@playwright/test";
import { open } from "../support/nav";
import { futureDate, seedOuting, seedProposal, uniqueTitle } from "../support/seed";

// A6. Publicar, cerrar, reabrir y cancelar (docs/flujos.md).
test("A6 · una salida pasa por todos sus estados hasta cancelada", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Estados"));
  const outingId = await seedOuting(proposalId, { date: futureDate(20) });
  await open(page, `/admin/salidas/${outingId}`);

  const status = (label: string) => page.getByText(label, { exact: true });
  await expect(status("Borrador")).toBeVisible();

  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(status("Publicada")).toBeVisible();

  await page.getByRole("button", { name: "Cerrar" }).click();
  await expect(status("Cerrada")).toBeVisible();

  await page.getByRole("button", { name: "Reabrir" }).click();
  await expect(status("Publicada")).toBeVisible();

  // Cancelar abre un recuadro con el motivo (opcional) y a quiénes se avisa (P8).
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page.getByRole("button", { name: "Cancelar salida" }).click();
  await expect(status("Cancelada")).toBeVisible();
  await expect(page.getByText(/Está cancelada: no se edita/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
});
