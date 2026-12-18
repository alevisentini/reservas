import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate } from "@/lib/format";
import { OUTING_STATUS_LABEL, type OutingStatus } from "@/lib/outings";
import { PROPOSAL_FIELDS, type ProposalInput } from "@/lib/proposals";
import { AdminShell } from "../../AdminShell";
import { NotFoundNote } from "../../NotFoundNote";
import { PhotoManager, type ManagedPhoto } from "../PhotoManager";
import { DeleteProposal, ProposalForm } from "../ProposalForm";

export const metadata: Metadata = {
  title: "Editar propuesta · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EditProposalPage({
  params,
  searchParams,
}: PageProps<"/admin/propuestas/[id]">) {
  return (
    <AdminShell active="proposals">
      <Link href="/admin/propuestas" className="mb-2 inline-flex min-h-11 items-center text-azul underline">
        ← Volver a propuestas
      </Link>
      <Suspense fallback={<p className="text-gris">Cargando propuesta…</p>}>
        <ProposalEditor params={params} searchParams={searchParams} />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

type Row = ProposalInput & {
  id: string;
  cover_photo_path: string | null;
  manual_free_approval: boolean;
  outings: { id: string; starts_at: string; status: OutingStatus; capacity: number }[];
  proposal_photos: { id: string; path: string; position: number; created_at: string }[];
};

async function ProposalEditor({
  params,
  searchParams,
}: Pick<PageProps<"/admin/propuestas/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  // ?copias=N: vuelve de duplicar una salida.
  const rawCopies = (await searchParams).copias;
  const copies = typeof rawCopies === "string" && /^\d{1,2}$/.test(rawCopies) ? Number(rawCopies) : 0;
  const { supabase } = await requireAdmin();
  const notFound = (
    <NotFoundNote what="la propuesta" backHref="/admin/propuestas" backLabel="Ir a propuestas" />
  );
  if (!UUID_RE.test(id)) return notFound;

  const { data, error } = await supabase
    .from("proposals")
    .select(
      `id, ${PROPOSAL_FIELDS.join(", ")}, manual_free_approval, cover_photo_path, outings(id, starts_at, status, capacity), proposal_photos(id, path, position, created_at)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar la propuesta. Recargá la página.
      </p>
    );
  }
  if (!data) return notFound;

  const row = data as unknown as Row;
  const initial = Object.fromEntries(
    PROPOSAL_FIELDS.map((f) => [f, row[f] ?? ""]),
  ) as ProposalInput;
  const outings = [...row.outings].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const outingCount = outings.length;
  const photos: ManagedPhoto[] = [...row.proposal_photos]
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    .map((p) => ({
      id: p.id,
      url: supabase.storage.from("photos").getPublicUrl(p.path).data.publicUrl,
      isCover: p.path === row.cover_photo_path,
    }));

  return (
    <>
      <h1 className="mb-4 font-titulo text-2xl text-azul">{row.title}</h1>
      {copies > 0 ? (
        <p role="status" className="mb-4 rounded-xl bg-[#DDF1E5] px-4 py-3 text-[15px] text-ok">
          {copies === 1 ? "Se creó 1 salida" : `Se crearon ${copies} salidas`} en borrador.
          Revisalas y publicalas cuando estén listas.
        </p>
      ) : null}

      <section className="mb-8">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-titulo text-lg text-azul">Salidas</h2>
          <Link
            href={`/admin/salidas/nueva?propuesta=${row.id}`}
            className="flex min-h-11 items-center rounded-xl border-[2.5px] border-azul bg-rojo px-4 font-titulo text-[14px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)]"
          >
            + Nueva salida
          </Link>
        </div>
        {outings.length ? (
          <ul className="grid gap-2">
            {outings.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/salidas/${o.id}`}
                  className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] border-2 border-linea bg-white px-3 py-2 hover:border-celeste"
                >
                  <span className="font-semibold text-azul">{formatOutingDate(o.starts_at)}</span>
                  <span className="text-[14px] text-gris">
                    {OUTING_STATUS_LABEL[o.status]} · cupo {o.capacity}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-gris">
            Todavía no tiene salidas. Creá la primera con fecha, cupo y tarifas.
          </p>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-2 font-titulo text-lg text-azul">Fotos</h2>
        <PhotoManager proposalId={row.id} photos={photos} />
      </section>

      <h2 className="mb-2 font-titulo text-lg text-azul">Textos</h2>
      <ProposalForm id={row.id} initial={initial} initialManualFreeApproval={row.manual_free_approval} />

      <section className="mt-8 border-t-2 border-linea pt-5">
        <h2 className="mb-2 font-titulo text-lg text-azul">Borrar</h2>
        {outingCount === 0 ? (
          <DeleteProposal id={row.id} title={row.title} />
        ) : (
          <p className="text-[15px] text-gris">
            Tiene {outingCount === 1 ? "1 salida" : `${outingCount} salidas`}: no se puede borrar.
            Si no se va a hacer, cancelá sus salidas.
          </p>
        )}
      </section>
    </>
  );
}
