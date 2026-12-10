import { deleteTestAdmin, E2E_PREFIX, loadAdmin, service } from "./support/env";

/**
 * Borra lo que crearon los tests (propuestas con el prefijo E2E, sus salidas, fotos y registros)
 * y el admin de prueba. Usa la service_role local: nunca corre contra producción (global-setup lo frena).
 */
export default async function globalTeardown() {
  const db = service();
  const { data: proposals } = await db
    .from("proposals")
    .select("id, proposal_photos(path), outings(id)")
    .like("title", `${E2E_PREFIX}%`);

  for (const p of (proposals ?? []) as {
    id: string;
    proposal_photos: { path: string }[];
    outings: { id: string }[];
  }[]) {
    const outingIds = p.outings.map((o) => o.id);
    if (outingIds.length) {
      await db.from("outings").delete().in("id", outingIds);
      await db.from("outing_audit").delete().in("outing_id", outingIds);
    }
    const paths = p.proposal_photos.map((ph) => ph.path);
    if (paths.length) await db.storage.from("photos").remove(paths);
    await db.from("proposals").delete().eq("id", p.id);
  }

  try {
    await deleteTestAdmin(loadAdmin().userId);
  } catch {
    // global-setup no llegó a crear el admin
  }
}
