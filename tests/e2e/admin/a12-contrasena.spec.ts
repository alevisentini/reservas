import { expect, test, type Page } from "@playwright/test";
import { createTestAdmin, deleteTestAdmin } from "../support/env";
import { open } from "../support/nav";

// A12. Cambiar la contraseña del admin (docs/flujos.md). Con un admin propio y sin la sesión guardada:
// el cambio cierra las demás sesiones, y la compartida del resto de los tests tiene que seguir viva.
test.use({ storageState: { cookies: [], origins: [] } });

async function logIn(page: Page, email: string, password: string) {
  await open(page, "/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
}

async function submit(page: Page, current: string, next: string, confirm = next) {
  await page.getByLabel("Contraseña actual").fill(current);
  await page.getByLabel("Contraseña nueva", { exact: true }).fill(next);
  await page.getByLabel("Repetí la contraseña nueva").fill(confirm);
  await page.getByRole("button", { name: "Cambiar contraseña" }).click();
}

test("A12 · cambiar la contraseña desde Ajustes", async ({ page, browser }) => {
  const admin = await createTestAdmin();
  const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    // Otra sesión abierta (otro celular): se cierra al cambiar la contraseña.
    const otherPage = await other.newPage();
    await logIn(otherPage, admin.email, admin.password);
    await expect(otherPage).toHaveURL(/\/admin$/);

    await logIn(page, admin.email, admin.password);
    await expect(page).toHaveURL(/\/admin$/);
    await open(page, "/admin/ajustes");
    await expect(page.getByRole("heading", { name: "Tu cuenta" })).toBeVisible();
    await expect(page.getByText(admin.email)).toBeVisible();

    await submit(page, "no-es-la-actual", "una frase nueva y larga");
    await expect(page.getByText("La contraseña actual no es correcta.")).toBeVisible();
    await expect(page.getByLabel("Contraseña actual")).toHaveAttribute("aria-invalid", "true");

    await submit(page, admin.password, "una frase nueva y larga", "otra cosa distinta");
    await expect(page.getByText("Las dos contraseñas nuevas no coinciden.")).toBeVisible();

    await submit(page, admin.password, "corta");
    await expect(page.getByText(/al menos 12 caracteres/)).toBeVisible();

    const next = `nueva-${crypto.randomUUID()}`;
    await submit(page, admin.password, next);
    await expect(page.getByText(/Listo, cambiaste tu contraseña/)).toBeVisible();
    await expect(page.getByLabel("Contraseña actual")).toHaveValue("");

    // Esta sesión sigue abierta; la otra, no.
    await open(page, "/admin/ajustes");
    await expect(page.getByRole("heading", { name: "Tu cuenta" })).toBeVisible();
    await otherPage.goto("/admin");
    await expect(otherPage).toHaveURL(/\/admin\/login/);

    // La vieja ya no entra; la nueva, sí.
    await page.getByRole("button", { name: "Salir" }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
    await logIn(page, admin.email, admin.password);
    await expect(page.getByText("Email o contraseña incorrectos.")).toBeVisible();
    await logIn(page, admin.email, next);
    await expect(page).toHaveURL(/\/admin$/);
  } finally {
    await other.close();
    await deleteTestAdmin(admin.userId);
  }
});
