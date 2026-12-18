import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate } from "@/lib/format";
import { OUTING_STATUS_LABEL, statusActions, type OutingStatus } from "@/lib/outings";
import { loadAdminOutings, type AdminOuting } from "./outings-data";
import { OutingStatusActions } from "./OutingStatusActions";

const PILL: Record<OutingStatus, string> = {
  draft: "bg-linea text-tinta",
  published: "bg-[#DDF1E5] text-ok",
  closed: "bg-[#FFF0C2] text-[#7A5300]",
  cancelled: "bg-[#FBE0DC] text-rojo-osc",
};

const linkBtn =
  "inline-flex min-h-11 items-center rounded-[10px] border-2 border-azul bg-white px-3.5 font-titulo text-[14px] tracking-wide text-azul shadow-[-3px_3px_0_var(--color-azul)]";

export async function OutingsList() {
  const { supabase } = await requireAdmin();
  const outings = await loadAdminOutings(supabase);

  if (!outings) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar las salidas. Recargá la página.
      </p>
    );
  }

  const { upcoming, past } = outings;
  if (upcoming.length === 0 && past.length === 0) {
    return (
      <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
        <strong className="mb-1 block font-titulo text-lg font-normal text-azul">
          Todavía no hay salidas
        </strong>
        Se crean desde una propuesta, en la solapa Propuestas.
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <section aria-labelledby="proximas">
        <h2 id="proximas" className="mb-2 font-titulo text-lg text-azul">
          Próximas
        </h2>
        {upcoming.length ? (
          <ul className="grid gap-2.5">
            {upcoming.map((o) => (
              <OutingItem key={o.id} outing={o} />
            ))}
          </ul>
        ) : (
          <p className="text-gris">No hay salidas próximas.</p>
        )}
      </section>
      {past.length ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-titulo text-lg text-azul">
            Pasadas ({past.length})
          </summary>
          <ul className="mt-2 grid gap-2.5">
            {past.map((o) => (
              <OutingItem key={o.id} outing={o} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function OutingItem({ outing: o }: { outing: AdminOuting }) {
  const date = formatOutingDate(o.startsAt);
  return (
    <li className="grid grid-cols-[64px_1fr] gap-3 rounded-[14px] border-2 border-linea bg-white p-2.5">
      <div className="h-12 w-16 overflow-hidden rounded-[9px] bg-rojo">
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura chica, sin optimización */}
        <img
          src={o.coverUrl ?? "/brand/bridge.svg"}
          alt=""
          className={o.coverUrl ? "h-full w-full object-cover" : "h-full w-full object-contain p-1.5"}
        />
      </div>
      <div className="min-w-0">
        <Link
          href={`/admin/propuestas/${o.proposalId}`}
          className="block truncate font-semibold text-azul underline-offset-2 hover:underline"
        >
          {o.title}
        </Link>
        <span className="block text-[15px] text-tinta">{date}</span>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[14px]">
          <span className={`rounded-full px-2.5 py-0.5 font-semibold ${PILL[o.status]}`}>
            {OUTING_STATUS_LABEL[o.status]}
          </span>
          <span className="text-gris">
            {o.confirmed}/{o.capacity} confirmados
          </span>
          {o.fareCount === 0 ? (
            <span className="rounded-full bg-[#FFF0C2] px-2.5 py-0.5 font-semibold text-[#7A5300]">
              Sin tarifas
            </span>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href={`/admin/salidas/${o.id}`} className={linkBtn}>
            Editar
          </Link>
          <Link
            href={`/admin/salidas/${o.id}#duplicar`}
            className={linkBtn}
            aria-label={`Duplicar ${o.title} (${date})`}
          >
            Duplicar
          </Link>
        </div>
        <OutingStatusActions
          outingId={o.id}
          actions={statusActions(o.status, o.isPast, o.fareCount > 0)}
          label={`${o.title} (${date})`}
          confirmed={o.confirmed}
          notify={o.notify}
          started={o.isPast}
        />
      </div>
    </li>
  );
}
