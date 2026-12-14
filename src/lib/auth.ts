import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Para rutas que no son páginas (descargas): el cliente de Supabase si quien pide es admin, si no
 * null (la ruta responde 401 en vez de redirigir). Misma validación que requireAdmin.
 */
export async function getAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: isAdmin, error } = await supabase.rpc("is_admin");
  if (error || isAdmin !== true) return null;
  return { supabase, user };
}

/**
 * Exige un admin logueado. Valida el usuario contra Supabase Auth (getUser, no la cookie sola)
 * y pregunta a la base si está en la tabla admins. Si no, redirige al login.
 */
export async function requireAdmin() {
  // Todo lo del admin se resuelve en cada pedido, nunca en un prerender: Supabase lee el reloj
  // al validar la sesión (y las listas usan la hora actual). Ver docs de Next: io().
  await io();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");

  const { data: isAdmin, error } = await supabase.rpc("is_admin");
  if (error || isAdmin !== true) redirect("/admin/login?error=permiso");

  return { supabase, user };
}
