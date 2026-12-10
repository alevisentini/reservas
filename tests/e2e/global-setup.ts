import { assertLocalSupabase, createTestAdmin, saveAdmin } from "./support/env";

/** Verifica que la base sea la local y crea un admin de prueba propio de esta corrida. */
export default async function globalSetup() {
  assertLocalSupabase();
  saveAdmin(await createTestAdmin());
}
