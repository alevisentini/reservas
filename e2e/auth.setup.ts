import { expect, test as setup } from "@playwright/test";
import { loadAdmin, STATE_FILE } from "./support/env";

// Inicia sesión una vez con el admin de prueba y guarda la sesión para los demás tests.
setup("iniciar sesión como admin", async ({ page }) => {
  const { email, password } = loadAdmin();
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: "Salidas" })).toBeVisible();
  await page.context().storageState({ path: STATE_FILE });
});
