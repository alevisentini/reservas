import { deleteTestAdmin, E2E_PREFIX, loadAdmin, service } from "./support/env";

/**
 * Borra lo que crearon los tests (propuestas con el prefijo E2E, sus salidas, reservas, fotos y
 * registros), deja las reservas del público como estaban y borra el admin de prueba. Usa la service_role local: nunca corre contra producción (global-setup lo frena).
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
      // Las reservas impiden borrar la salida: primero ellas (los participantes van en cascada).
      const { data: bookings } = await db.from("bookings").select("id").in("outing_id", outingIds);
      const bookingIds = (bookings ?? []).map((b) => b.id as string);
      if (bookingIds.length) {
        // Los pagos impiden borrar la reserva (clave foránea restrict): primero ellos.
        await db.from("payments").delete().in("booking_id", bookingIds);
        await db.from("bookings").delete().in("id", bookingIds);
        await db.from("booking_audit").delete().in("booking_id", bookingIds);
      }
      await db.from("outings").delete().in("id", outingIds);
      await db.from("outing_audit").delete().in("outing_id", outingIds);
    }
    const paths = p.proposal_photos.map((ph) => ph.path);
    if (paths.length) await db.storage.from("photos").remove(paths);
    await db.from("proposals").delete().eq("id", p.id);
  }

  // Las reservas del público quedan como estaban antes de correr los tests (ver global-setup).
  await db
    .from("app_config")
    .update({ bookings_enabled: process.env.E2E_BOOKINGS_ENABLED_BEFORE === "true" })
    .eq("id", 1);

  try {
    await deleteTestAdmin(loadAdmin().userId);
  } catch {
    // global-setup no llegó a crear el admin
  }
}
