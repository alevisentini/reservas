// Datos de partida para los smoke tests, cargados directo en la base local.
// Así cada test prueba su flujo sin depender de otro. Todo lleva el prefijo E2E (se borra al final).
import { toArgentinaFields } from "../../../src/lib/outing-form";
import { E2E_PREFIX, service } from "./env";

/** Título único por test, con el prefijo que limpia global-teardown. */
export const uniqueTitle = (what: string) => `${E2E_PREFIX}${what} ${crypto.randomUUID().slice(0, 8)}`;

/** Fecha de Argentina (AAAA-MM-DD) dentro de `days` días. */
export function futureDate(days: number): string {
  return toArgentinaFields(new Date(Date.now() + days * 86_400_000).toISOString()).date;
}

export async function seedProposal(title: string): Promise<string> {
  const { data, error } = await service().from("proposals").insert({ title }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

export async function seedOuting(
  proposalId: string,
  opts: { date: string; time?: string; capacity?: number; fares?: { name: string; price: number }[] },
): Promise<string> {
  const db = service();
  const { data, error } = await db
    .from("outings")
    .insert({
      proposal_id: proposalId,
      starts_at: `${opts.date}T${opts.time ?? "21:00"}:00-03:00`,
      capacity: opts.capacity ?? 20,
    })
    .select("id")
    .single();
  if (error) throw error;
  const fares = (opts.fares ?? [{ name: "Adulto", price: 7000 }]).map((f, position) => ({
    outing_id: data.id,
    name: f.name,
    price: f.price,
    position,
  }));
  if (fares.length) {
    const { error: faresError } = await db.from("fares").insert(fares);
    if (faresError) throw faresError;
  }
  return data.id as string;
}
