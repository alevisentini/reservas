import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Exige un admin logueado. Valida el usuario contra Supabase Auth (getUser, no la cookie sola)
 * y pregunta a la base si está en la tabla admins. Si no, redirige al login.
 */
export async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");

  const { data: isAdmin, error } = await supabase.rpc("is_admin");
  if (error || isAdmin !== true) redirect("/admin/login?error=permiso");

  return { supabase, user };
}
