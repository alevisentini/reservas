import { expect, test } from "@playwright/test";
import { open } from "../support/nav";
import { uniqueTitle } from "../support/seed";

// A2. Crear y editar una propuesta (docs/flujos.md).
test("A2 · crear una propuesta, verla en la lista y editarla", async ({ page }) => {
  const title = uniqueTitle("Noche en el cementerio");

  await open(page, "/admin/propuestas");
  await page.getByRole("link", { name: "+ Nueva propuesta" }).click();
  await expect(page).toHaveURL(/\/admin\/propuestas\/nueva$/);
  await page.getByLabel("Título").fill(title);
  await page.getByLabel("Descripción corta").fill("Recorrida nocturna con linternas.");
  await page.getByLabel("Punto de encuentro").fill("Portón principal");
  // La política arranca con el texto de 24 h.
  const policy = page.getByLabel("Política de cancelación");
  await expect(policy).toHaveValue(/hasta 24 horas antes de la salida/);
  await page.getByRole("button", { name: "Crear propuesta" }).click();

  await expect(page).toHaveURL(/\/admin\/propuestas\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  await page.getByRole("link", { name: "Propuestas", exact: true }).click();
  const item = page.getByRole("link", { name: new RegExp(title) });
  await expect(item).toContainText("Sin salidas");

  await item.click();
  await expect(page).toHaveURL(/\/admin\/propuestas\/[0-9a-f-]{36}$/);
  const edited = `${title} (editada)`;
  await page.getByLabel("Título").fill(edited);
  const viaje = "Viaje a Buenos Aires:\nhasta 7 días antes, 100 %.";
  await page.getByLabel("Política de cancelación").fill(viaje);
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Título")).toHaveValue(edited);
  await expect(page.getByLabel("Política de cancelación")).toHaveValue(viaje);

  // Vacía no se guarda.
  await page.getByLabel("Política de cancelación").fill("   ");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Escribí la política de cancelación.")).toBeVisible();
});
