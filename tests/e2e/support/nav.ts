import { expect, type Page } from "@playwright/test";

/**
 * Navega a una ruta y espera, con una aserción web-first, a que React haya hidratado la página
 * (marca <html data-hydrated> de HydrationMark). Sin esto, el test puede escribir o tocar antes
 * de tiempo: React vuelve a dibujar los campos vacíos o el click hace un envío nativo.
 * Solo hace falta al cargar la página entera (goto, reload): al seguir un link dentro de la app
 * la página ya está hidratada y alcanza con `expect(page).toHaveURL(...)`.
 */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "");
}
