import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Saca archivos del bucket de fotos. Si falla, la foto ya no está en la galería: no se le muestra
 * error al admin, pero queda en el log del servidor (solo rutas, sin datos de personas) para limpiarlo.
 */
export async function removePhotoFiles(supabase: SupabaseClient, paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await supabase.storage.from("photos").remove(paths);
  if (error) console.error("No se pudieron borrar archivos del bucket de fotos:", paths, error.message);
}
