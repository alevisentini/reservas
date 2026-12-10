import type { Page } from "@playwright/test";

/**
 * Espera a que la página termine de cargar (incluido el JavaScript de React).
 * Sin esto, el test puede escribir o tocar antes de la hidratación: React vuelve a dibujar
 * los campos vacíos o el botón todavía no responde.
 */
export async function settled(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
}

/** Navega a una ruta y espera a que la página esté lista para usarse. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await settled(page);
}
