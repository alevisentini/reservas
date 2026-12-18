import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate, formatPrice } from "@/lib/format";
import { argentinaNow } from "@/lib/outing-dates";
import { toArgentinaFields } from "@/lib/outing-form";
import { hasStarted, OUTING_STATUS_LABEL, statusActions, type OutingStatus } from "@/lib/outings";
import { AdminShell } from "../../AdminShell";
import { NotFoundNote } from "../../NotFoundNote";
import { OutingStatusActions } from "../../OutingStatusActions";
import { DuplicateOuting } from "../DuplicateOuting";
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
        <HydrationMark />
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
  cancellation_reason: string | null;
  proposal: { title: string } | null;
  bookings: { count: number }[];
};

async function OutingEditor({ params }: { params: PageProps<"/admin/salidas/[id]">["params"] }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const notFound = <NotFoundNote what="la salida" backHref="/admin" backLabel="Ir a salidas" />;
  if (!UUID_RE.test(id)) return notFound;

  const [outingRes, confirmedRes, notifyRes, fares] = await Promise.all([
    supabase
      .from("outings")
      .select(
        "id, proposal_id, starts_at, capacity, status, cancellation_reason, proposal:proposals(title), bookings(count)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("bookings")
      .select("participants(count)")
      .eq("outing_id", id)
      .eq("status", "confirmed"),
    // Reservas que reciben el aviso por mail si se cancela la salida.
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("outing_id", id)
      .in("status", ["pending", "confirmed"])
      .not("contact_email", "is", null),
    loadFareRows(supabase, id),
  ]);
  // Sin tarifas leídas no se muestra el formulario: guardarlo con la lista vacía las borraría.
  if (outingRes.error || confirmedRes.error || notifyRes.error || !fares) {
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

  // Salidas vigentes de la misma propuesta, para avisar si una copia cae el mismo día y hora.
  const { data: siblings } = await supabase
    .from("outings")
    .select("starts_at")
    .eq("proposal_id", o.proposal_id)
    .neq("status", "cancelled");
  const taken = (siblings ?? []).map((s) => new Date(s.starts_at as string).getTime());
  const { now, today } = argentinaNow();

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
        <Link
          href={`/admin/salidas/${o.id}/asistentes`}
          className="mt-2 inline-flex min-h-11 items-center font-semibold text-azul underline"
        >
          Lista de asistentes
        </Link>
        <OutingStatusActions
          outingId={o.id}
          actions={statusActions(o.status, isPast, fares.length > 0)}
          label={`${title} (${date})`}
          confirmed={confirmed}
          notify={notifyRes.count ?? 0}
          started={isPast}
        />
      </section>

      {o.status === "cancelled" || isPast ? (
        <section className="grid gap-2">
          <p className="rounded-xl bg-linea px-4 py-3 text-[15px] text-tinta">
            {o.status === "cancelled"
              ? "Está cancelada: no se edita. Para reprogramarla, duplicala a otra fecha."
              : "Ya pasó: no se edita. Para repetirla, duplicala a otra fecha."}
          </p>
          {o.status === "cancelled" && o.cancellation_reason ? (
            <p className="text-[15px] text-tinta">Motivo de la cancelación: {o.cancellation_reason}</p>
          ) : null}
          <p className="text-[15px] text-tinta">Cupo: {o.capacity}</p>
          {fares.length ? (
            <ul className="grid gap-1 text-[15px] text-tinta">
              {fares.map((f) => (
                <li key={f.id}>
                  {f.name}: {formatPrice(Number(f.price))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[15px] text-gris">Sin tarifas.</p>
          )}
        </section>
      ) : (
        <OutingForm
          outingId={o.id}
          proposalId={o.proposal_id}
          initial={{ ...fields, capacity: String(o.capacity), fares }}
          confirmed={confirmed}
        />
      )}

      <section id="duplicar" className="mt-8 scroll-mt-4 border-t-2 border-linea pt-5">
        <h2 className="mb-2 font-titulo text-lg text-azul">Duplicar</h2>
        <DuplicateOuting
          outingId={o.id}
          sourceDate={fields.date}
          sourceTime={fields.time}
          today={today}
          now={now}
          taken={taken}
        />
      </section>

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
