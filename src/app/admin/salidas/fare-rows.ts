import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Tarifa como la muestra el formulario: precio como texto y cuántos participantes ya la eligieron. */
export type FareRow = { id?: string; name: string; price: string; used: number };

export async function loadFareRows(supabase: SupabaseClient, outingId: string): Promise<FareRow[]> {
  const { data } = await supabase
    .from("fares")
    .select("id, name, price, position, participants(count)")
    .eq("outing_id", outingId)
    .order("position");
  return (
    (data ?? []) as unknown as {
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
