import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type LocalEnv = { url: string; anonKey: string; serviceKey: string };

let cached: LocalEnv | null = null;

/**
 * Credenciales de la base local (`npx supabase start`).
 * Los tests de base de datos corren solo contra la instancia local, nunca contra producción.
 */
export function localEnv(): LocalEnv {
  if (cached) return cached;
  const out = execSync("npx supabase status -o env", { encoding: "utf8" });
  const vars = Object.fromEntries(
    out
      .split(/\r?\n/)
      .map((line) => line.match(/^([A-Z_]+)="?([^"]*)"?$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1], m[2]]),
  );
  const url = vars.API_URL;
  const anonKey = vars.ANON_KEY;
  const serviceKey = vars.SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceKey) {
    throw new Error("No se encontró Supabase local. Correr `npx supabase start`.");
  }
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error(`Los tests de base solo corren contra Supabase local (URL: ${url}).`);
  }
  cached = { url, anonKey, serviceKey };
  return cached;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function anonClient(): SupabaseClient {
  const { url, anonKey } = localEnv();
  return createClient(url, anonKey, noSession);
}

export function serviceClient(): SupabaseClient {
  const { url, serviceKey } = localEnv();
  return createClient(url, serviceKey, noSession);
}

/** Crea un usuario de Auth y devuelve un cliente con su sesión iniciada. */
export async function userClient(opts: { admin: boolean }) {
  const service = serviceClient();
  const email = `test-${crypto.randomUUID()}@example.test`;
  const password = `pw-${crypto.randomUUID()}`;
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  if (opts.admin) {
    const { error: e } = await service.from("admins").insert({ user_id: data.user.id });
    if (e) throw e;
  }
  const { url, anonKey } = localEnv();
  const client = createClient(url, anonKey, noSession);
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { client, userId: data.user.id };
}
