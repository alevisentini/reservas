import { NextResponse } from "next/server";
import { attendeesCsv, attendeesFileName } from "@/lib/attendees";
import { getAdmin } from "@/lib/auth";
import { isUuid } from "@/lib/proposal-detail";
import { loadAttendees } from "../../../attendees-data";

// Datos personales: nunca en caché (ni del navegador ni de un proxy).
const PRIVATE = { "Cache-Control": "private, no-store" };

/** Lista de asistentes en CSV (A10). Solo admin: sin sesión de admin, 401. */
export async function GET(_request: Request, ctx: RouteContext<"/admin/salidas/[id]/asistentes/csv">) {
  const admin = await getAdmin();
  if (!admin) return new NextResponse("Ingresá al panel para descargar la lista.", { status: 401, headers: PRIVATE });

  const { id } = await ctx.params;
  if (!isUuid(id.toLowerCase())) return new NextResponse("No encontramos la salida.", { status: 404, headers: PRIVATE });

  const list = await loadAttendees(admin.supabase, id.toLowerCase());
  if (list === null) return new NextResponse("No pudimos armar la lista. Probá de nuevo.", { status: 500, headers: PRIVATE });
  if (list === "missing") return new NextResponse("No encontramos la salida.", { status: 404, headers: PRIVATE });

  return new NextResponse(attendeesCsv(list.rows), {
    headers: {
      ...PRIVATE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${attendeesFileName(list.outing.title, list.outing.day)}"`,
    },
  });
}
