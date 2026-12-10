import { expect, test, type Page } from "@playwright/test";
import { createTestAdmin, deleteTestAdmin, loadAdmin } from "../support/env";
import { open } from "../support/nav";

// A1. Ingresar y salir del panel (docs/flujos.md). Sin la sesión guardada: el login es lo que se prueba.
test.use({ storageState: { cookies: [], origins: [] } });

test("A1 · sin sesión, el panel lleva al login", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole("heading", { name: "Panel del Chimi" })).toBeVisible();
});

test("A1 · contraseña equivocada muestra el error", async ({ page }) => {
  const { email } = loadAdmin();
  // Esperar la hidratación: si no, el click hace un envío nativo y la página se recarga vacía.
  await open(page, "/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("no-es-la-contraseña");
  await page.getByRole("button", { name: "Entrar" }).click();
  // Por texto: Next agrega su propio role="alert" (el anunciador de navegación).
  await expect(page.getByText("Email o contraseña incorrectos.")).toBeVisible();
});

test("A1 · el admin entra y sale", async ({ page }) => {
  // "Salir" cierra la sesión del usuario en Supabase: con un admin propio, la sesión
  // compartida del resto de los tests sigue viva.
  const admin = await createTestAdmin();
  try {
    await enterAndLeave(page, admin.email, admin.password);
  } finally {
    await deleteTestAdmin(admin.userId);
  }
});

async function enterAndLeave(page: Page, email: string, password: string) {
  await open(page, "/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Salidas" })).toBeVisible();

  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
}
