import { expect, test } from "@playwright/test";
import { open } from "../support/nav";
import { futureDate, seedOuting, seedProposal, uniqueTitle } from "../support/seed";

// A7. Duplicar una salida (docs/flujos.md).
test("A7 · duplicar a varias fechas, destildando una", async ({ page }) => {
  const proposalId = await seedProposal(uniqueTitle("Duplicar"));
  const outingId = await seedOuting(proposalId, { date: futureDate(10) });
  await open(page, `/admin/salidas/${outingId}#duplicar`);

  await page.getByRole("button", { name: "Varias fechas" }).click();
  // 28 días seguidos: cada día de la semana aparece exactamente 4 veces. Viene elegido el
  // día de la semana de la salida original.
  await page.getByLabel("Desde").fill(futureDate(14));
  await page.getByLabel("Hasta").fill(futureDate(41));

  const dates = page.getByRole("checkbox");
  await expect(dates).toHaveCount(4);
  await dates.first().uncheck();
  await page.getByRole("button", { name: "Crear 3 salidas" }).click();

  await expect(page).toHaveURL(new RegExp(`/admin/propuestas/${proposalId}\\?copias=3$`));
  await expect(page.getByText("Se crearon 3 salidas en borrador.")).toBeVisible();
  // La original más las 3 copias, todas en borrador.
  await expect(page.getByRole("link", { name: /Borrador · cupo 20/ })).toHaveCount(4);
});
