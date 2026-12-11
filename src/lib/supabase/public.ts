import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv } from "./env";

/**
 * Cliente para las páginas públicas: clave anon y sin la sesión de las cookies.
 * Ve exactamente lo que ve cualquier visitante, aunque el admin esté logueado en el mismo navegador.
 */
export function createPublicClient() {
  const { url, anonKey } = supabaseEnv();
  return createSupabaseClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
