import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Tarifa como la muestra el formulario: precio como texto y cuántos participantes ya la eligieron. */
export type FareRow = { id?: string; name: string; price: string; used: number };

/**
 * Tarifas de una salida. Devuelve null si la lectura falla: nunca una lista vacía en ese caso,
 * porque guardar el formulario con la lista vacía borraría las tarifas reales.
 */
export async function loadFareRows(
  supabase: SupabaseClient,
  outingId: string,
): Promise<FareRow[] | null> {
  const { data, error } = await supabase
    .from("fares")
    .select("id, name, price, position, participants(count)")
    .eq("outing_id", outingId)
    .order("position");
  if (error || !data) return null;
  return (
    data as unknown as {
      id: string;
      name: string;
      price: number;
      participants: { count: number }[];
    }[]
  ).map((f) => ({
    id: f.id,
    name: f.name,
    price: String(f.price),
    used: f.participants[0]?.count ?? 0,
  }));
}
