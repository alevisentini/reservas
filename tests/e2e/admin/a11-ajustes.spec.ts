import { expect, test } from "@playwright/test";
import { service } from "../support/env";
import { open } from "../support/nav";
import { setBookingsEnabled } from "../support/seed";

// A11. Ajustes: abrir y cerrar las reservas, WhatsApp e Instagram (docs/flujos.md).
// Tocan app_config, la única fila de ajustes: cada test la deja como estaba.

async function readConfig() {
  const { data, error } = await service()
    .from("app_config")
    .select("bookings_enabled, whatsapp, instagram")
    .eq("id", 1)
    .single();
  if (error) throw error;
  return data as { bookings_enabled: boolean; whatsapp: string; instagram: string };
}

test("A11 · abrir y cerrar las reservas", async ({ page }) => {
  await setBookingsEnabled(false);
  try {
    // Si Mercado Pago no está configurado, abrir también pide confirmación; cerrar, siempre.
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.accept();
    });

    await open(page, "/admin");
    await page.getByRole("link", { name: "Ajustes", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/ajustes$/);
    await expect(page.getByText("Cerradas", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Abrir reservas" }).click();
    await expect(page.getByText("Abiertas", { exact: true })).toBeVisible();
    await expect.poll(async () => (await readConfig()).bookings_enabled).toBe(true);

    await page.getByRole("button", { name: "Cerrar reservas" }).click();
    await expect(page.getByText("Cerradas", { exact: true })).toBeVisible();
    await expect.poll(async () => (await readConfig()).bookings_enabled).toBe(false);
    expect(dialogs.at(-1)).toMatch(/¿Cerrar las reservas\?/);
  } finally {
    await setBookingsEnabled(false);
  }
});

test("A11 · guardar WhatsApp e Instagram, normalizados y validados", async ({ page }) => {
  const before = await readConfig();
  try {
    await open(page, "/admin/ajustes");
    const whatsapp = page.getByLabel("WhatsApp");
    const instagram = page.getByLabel("Instagram");

    await whatsapp.fill("342-abc");
    await instagram.fill("no vale");
    await page.getByRole("button", { name: "Guardar contacto" }).click();
    await expect(page.getByText(/Escribí el número con código de país/)).toBeVisible();
    await expect(page.getByText(/Escribí el usuario de Instagram/)).toBeVisible();
    await expect(whatsapp).toHaveAttribute("aria-invalid", "true");
    expect((await readConfig()).whatsapp).toBe(before.whatsapp);

    await whatsapp.fill("+54 9 (342) 512-3456");
    await instagram.fill("https://www.instagram.com/chimi.prueba/");
    await page.getByRole("button", { name: "Guardar contacto" }).click();
    await expect(page.getByText("Cambios guardados.")).toBeVisible();
    await expect(whatsapp).toHaveValue("5493425123456");
    await expect(instagram).toHaveValue("chimi.prueba");
    expect(await readConfig()).toMatchObject({ whatsapp: "5493425123456", instagram: "chimi.prueba" });

    // Sin código de país: guarda, pero avisa.
    await whatsapp.fill("3425123456");
    await page.getByRole("button", { name: "Guardar contacto" }).click();
    await expect(page.getByText(/no empieza con 54/)).toBeVisible();
  } finally {
    const { error } = await service()
      .from("app_config")
      .update({ whatsapp: before.whatsapp, instagram: before.instagram })
      .eq("id", 1);
    if (error) throw error;
  }
});
