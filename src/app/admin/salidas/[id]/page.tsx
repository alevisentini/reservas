import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate } from "@/lib/format";
import { toArgentinaFields } from "@/lib/outing-form";
import { hasStarted, OUTING_STATUS_LABEL, statusActions, type OutingStatus } from "@/lib/outings";
import { AdminShell } from "../../AdminShell";
import { NotFoundNote } from "../../NotFoundNote";
import { OutingStatusActions } from "../../OutingStatusActions";
import { loadFareRows } from "../fare-rows";
import { DeleteOuting, OutingForm } from "../OutingForm";

export const metadata: Metadata = {
  title: "Editar salida · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PILL: Record<OutingStatus, string> = {
  draft: "bg-linea text-tinta",
  published: "bg-[#DDF1E5] text-ok",
  closed: "bg-[#FFF0C2] text-[#7A5300]",
  cancelled: "bg-[#FBE0DC] text-rojo-osc",
};

export default function EditOutingPage({ params }: PageProps<"/admin/salidas/[id]">) {
  return (
    <AdminShell active="outings">
      <Suspense fallback={<p className="text-gris">Cargando salida…</p>}>
        <OutingEditor params={params} />
      </Suspense>
    </AdminShell>
  );
}

type Row = {
  id: string;
  proposal_id: string;
  starts_at: string;
  capacity: number;
  status: OutingStatus;
  proposal: { title: string } | null;
  bookings: { count: number }[];
};

async function OutingEditor({ params }: { params: PageProps<"/admin/salidas/[id]">["params"] }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const notFound = <NotFoundNote what="la salida" backHref="/admin" backLabel="Ir a salidas" />;
  if (!UUID_RE.test(id)) return notFound;

  const [outingRes, confirmedRes, fares] = await Promise.all([
    supabase
      .from("outings")
      .select("id, proposal_id, starts_at, capacity, status, proposal:proposals(title), bookings(count)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("bookings")
      .select("participants(count)")
      .eq("outing_id", id)
      .eq("status", "confirmed"),
    loadFareRows(supabase, id),
  ]);
  if (outingRes.error || confirmedRes.error) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar la salida. Recargá la página.
      </p>
    );
  }
  if (!outingRes.data) return notFound;

  const o = outingRes.data as unknown as Row;
  const confirmed = (confirmedRes.data as unknown as { participants: { count: number }[] }[]).reduce(
    (n, b) => n + (b.participants[0]?.count ?? 0),
    0,
  );
  const title = o.proposal?.title ?? "Propuesta";
  const date = formatOutingDate(o.starts_at);
  const isPast = hasStarted(o.starts_at);
  const fields = toArgentinaFields(o.starts_at);
  const bookingCount = o.bookings[0]?.count ?? 0;

  return (
    <>
      <Link
        href={`/admin/propuestas/${o.proposal_id}`}
        className="mb-2 inline-flex min-h-11 items-center text-azul underline"
      >
        ← Volver a {title}
      </Link>
      <h1 className="font-titulo text-2xl text-azul">{title}</h1>
      <p className="mb-2 text-[17px] text-tinta">{date}</p>

      <section className="mb-6 rounded-[14px] border-2 border-linea bg-white p-3">
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <span className={`rounded-full px-2.5 py-0.5 font-semibold ${PILL[o.status]}`}>
            {OUTING_STATUS_LABEL[o.status]}
          </span>
          <span className="text-gris">
            {confirmed}/{o.capacity} confirmados
          </span>
        </div>
        <OutingStatusActions
          outingId={o.id}
          actions={statusActions(o.status, isPast, fares.length > 0)}
          label={`${title} (${date})`}
          confirmed={confirmed}
        />
      </section>

      <OutingForm
        outingId={o.id}
        proposalId={o.proposal_id}
        initial={{ ...fields, capacity: String(o.capacity), fares }}
        confirmed={confirmed}
      />

      <section className="mt-8 border-t-2 border-linea pt-5">
        <h2 className="mb-2 font-titulo text-lg text-azul">Borrar</h2>
        {o.status === "draft" && bookingCount === 0 ? (
          <DeleteOuting outingId={o.id} label={`${title} (${date})`} />
        ) : (
          <p className="text-[15px] text-gris">
            Solo se borran salidas en borrador y sin reservas. Si no se va a hacer, cancelala.
          </p>
        )}
      </section>
    </>
  );
}
