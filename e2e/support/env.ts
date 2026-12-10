// Entorno de los smoke tests: solo Supabase local, nunca producción.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localEnv, serviceClient } from "../../tests/db/helpers";

export const AUTH_DIR = join(__dirname, "..", ".auth");
export const STATE_FILE = join(AUTH_DIR, "state.json");
const ADMIN_FILE = join(AUTH_DIR, "admin.json");

/** Todo lo que crean los tests lleva este prefijo en el título, para limpiarlo al final. */
export const E2E_PREFIX = "E2E ";

export type TestAdmin = { email: string; password: string; userId: string };

const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/;

/**
 * La app que levanta Playwright lee .env.local. Si apunta a otra base que no sea la local,
 * los tests no corren: crearían y borrarían datos reales.
 */
export function assertLocalSupabase(): void {
  const envFile = join(__dirname, "..", "..", ".env.local");
  const text = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const appUrl = text.match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m)?.[1]?.trim().replace(/^"|"$/g, "") ?? "";
  if (!LOCAL_URL.test(appUrl)) {
    throw new Error(
      `Los tests e2e solo corren contra Supabase local. .env.local apunta a: "${appUrl || "(vacío)"}".`,
    );
  }
  // localEnv() también exige que la instancia local esté levantada (npx supabase start).
  localEnv();
}

export function service(): SupabaseClient {
  return serviceClient();
}

/** Crea un usuario de Auth local con permiso de admin. */
export async function createTestAdmin(): Promise<TestAdmin> {
  const db = service();
  const email = `e2e-${crypto.randomUUID()}@example.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const { error: adminError } = await db.from("admins").insert({ user_id: data.user.id });
  if (adminError) throw adminError;
  return { email, password, userId: data.user.id };
}

export async function deleteTestAdmin(userId: string): Promise<void> {
  await service().auth.admin.deleteUser(userId); // su fila de admins se borra en cascada
}

export function saveAdmin(admin: TestAdmin): void {
  mkdirSync(dirname(ADMIN_FILE), { recursive: true });
  writeFileSync(ADMIN_FILE, JSON.stringify(admin));
}

export function loadAdmin(): TestAdmin {
  return JSON.parse(readFileSync(ADMIN_FILE, "utf8")) as TestAdmin;
}
