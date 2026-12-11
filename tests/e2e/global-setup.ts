import { assertLocalSupabase, createTestAdmin, saveAdmin, service } from "./support/env";

/**
 * Verifica que la base sea la local y crea un admin de prueba propio de esta corrida.
 * Anota si las reservas del público estaban abiertas: los tests las abren y cierran, y
 * global-teardown deja el valor que había (corre en este mismo proceso).
 */
export default async function globalSetup() {
  assertLocalSupabase();
  const { data, error } = await service().from("app_config").select("bookings_enabled").eq("id", 1).single();
  if (error) throw error;
  process.env.E2E_BOOKINGS_ENABLED_BEFORE = String(data.bookings_enabled === true);
  saveAdmin(await createTestAdmin());
}
