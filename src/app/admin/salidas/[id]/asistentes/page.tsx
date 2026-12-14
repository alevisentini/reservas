import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate } from "@/lib/format";
import { isUuid } from "@/lib/proposal-detail";
import { AdminShell } from "../../../AdminShell";
import { NotFoundNote } from "../../../NotFoundNote";
import { loadAttendees } from "../../attendees-data";
import { PrintButton } from "./PrintButton";

export const metadata: Metadata = {
  title: "Asistentes · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

export default function AttendeesPage({ params }: PageProps<"/admin/salidas/[id]/asistentes">) {
  return (
    <AdminShell active="outings">
      <Suspense fallback={<p className="text-gris">Cargando asistentes…</p>}>
        <AttendeesView params={params} />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

const MINOR_PILL = "rounded-full bg-[#FFF0C2] px-2 py-0.5 text-[14px] font-semibold text-[#7A5300]";

async function AttendeesView({ params }: { params: PageProps<"/admin/salidas/[id]/asistentes">["params"] }) {
  const { id: rawId } = await params;
  const id = rawId.toLowerCase();
  const { supabase } = await requireAdmin();
  const notFound = <NotFoundNote what="la salida" backHref="/admin" backLabel="Ir a salidas" />;
  if (!isUuid(id)) return notFound;

  const list = await loadAttendees(supabase, id);
  if (list === null) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar la lista. Recargá la página.
      </p>
    );
  }
  if (list === "missing") return notFound;

  const { outing, rows } = list;
  const date = formatOutingDate(outing.startsAt);
  const people = rows.length;

  return (
    <>
      <Link
        href={`/admin/salidas/${outing.id}`}
        className="mb-2 inline-flex min-h-11 items-center text-azul underline print:hidden"
      >
        ← Volver a la salida
      </Link>
      <h1 className="font-titulo text-2xl text-azul print:text-xl">Asistentes</h1>
      <p className="text-[17px] text-tinta print:text-[14px]">
        {outing.title} · {date}
      </p>
      <p className="mb-3 text-[15px] text-gris print:text-[14px]">
        {people === 1 ? "1 persona confirmada" : `${people} personas confirmadas`} de {outing.capacity} lugares
        {list.bookings > 0 ? ` · ${list.bookings === 1 ? "1 reserva" : `${list.bookings} reservas`}` : ""}
      </p>

      {outing.status === "cancelled" ? (
        <p className="mb-3 rounded-lg bg-[#FBE0DC] px-3 py-2 text-[15px] text-rojo-osc">La salida está cancelada.</p>
      ) : null}
      {list.pending > 0 ? (
        <p className="mb-3 rounded-lg bg-[#FFF0C2] px-3 py-2 text-[15px] text-[#5C3E00] print:hidden">
          {list.pending === 1 ? "Hay 1 reserva pendiente" : `Hay ${list.pending} reservas pendientes`}: no están en la
          lista hasta que se confirmen.{" "}
          <Link href="/admin/reservas" className="inline-flex min-h-11 items-center underline">
            Ver reservas
          </Link>
        </p>
      ) : null}

      {people === 0 ? (
        <p className="rounded-xl bg-linea px-4 py-3 text-[15px] text-tinta">Todavía no hay reservas confirmadas.</p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2 print:hidden">
            <PrintButton />
            <a
              href={`/admin/salidas/${outing.id}/asistentes/csv`}
              download
              className="flex min-h-11 items-center rounded-full border-2 border-azul bg-white px-4 font-titulo text-[14px] tracking-wide text-azul"
            >
              Descargar CSV
            </a>
          </div>

          {/* En pantalla: una tarjeta por persona (se lee bien en el celular). */}
          <ol aria-label="Participantes confirmados" className="grid gap-2 print:hidden">
            {rows.map((r) => (
              <li key={`${r.bookingId}-${r.n}`} className="rounded-[12px] border-2 border-linea bg-white p-2.5 text-[15px] text-tinta">
                <span className="font-semibold">
                  {r.n}. {r.fullName}
                </span>
                {r.minor ? <span className={`ml-2 ${MINOR_PILL}`}>Menor</span> : null}
                <span className="block">
                  DNI {r.dni} · {r.age} años · {r.fare}
                </span>
                {r.notes ? (
                  <span className="mt-1 block rounded-md bg-[#FFF0C2] px-2 py-1 text-[#5C3E00]">Aclaraciones: {r.notes}</span>
                ) : null}
                <span className="mt-1 block text-gris">
                  Reserva de{" "}
                  <Link href={`/admin/reservas/${r.bookingId}`} className="inline-flex min-h-11 items-center text-azul underline">
                    {r.contactName}
                  </Link>{" "}
                  ·{" "}
                  <a href={`tel:${r.contactPhone}`} className="inline-flex min-h-11 items-center text-azul underline">
                    {r.contactPhone}
                  </a>
                  {r.minor && r.guardianDni ? ` · DNI adulto responsable ${r.guardianDni}` : ""}
                </span>
              </li>
            ))}
          </ol>

          {/* En papel: una tabla con una columna para marcar quién llegó. */}
          <table className="hidden w-full border-collapse text-left text-[14px] leading-snug print:table">
            <thead>
              <tr>
                {["N.º", "Llegó", "Participante", "DNI", "Edad", "Tarifa", "Aclaraciones", "Reserva de", "Adulto resp."].map(
                  (h) => (
                    <th key={h} scope="col" className="border border-gris px-1 py-0.5 font-semibold">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.bookingId}-${r.n}`} className="break-inside-avoid">
                  <td className="border border-gris px-1 py-0.5">{r.n}</td>
                  <td className="border border-gris px-1 py-0.5">☐</td>
                  <td className="border border-gris px-1 py-0.5">
                    {r.fullName}
                    {r.minor ? " (menor)" : ""}
                  </td>
                  <td className="border border-gris px-1 py-0.5">{r.dni}</td>
                  <td className="border border-gris px-1 py-0.5">{r.age}</td>
                  <td className="border border-gris px-1 py-0.5">{r.fare}</td>
                  <td className="border border-gris px-1 py-0.5">{r.notes}</td>
                  <td className="border border-gris px-1 py-0.5">
                    {r.contactName} · {r.contactPhone}
                  </td>
                  <td className="border border-gris px-1 py-0.5">{r.minor ? r.guardianDni : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
