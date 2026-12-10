import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { PROPOSAL_FIELDS, type ProposalInput } from "@/lib/proposals";
import { AdminShell } from "../../AdminShell";
import { DeleteProposal, ProposalForm } from "../ProposalForm";

export const metadata: Metadata = {
  title: "Editar propuesta · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EditProposalPage({ params }: PageProps<"/admin/propuestas/[id]">) {
  return (
    <AdminShell active="proposals">
      <Link href="/admin/propuestas" className="mb-2 inline-flex min-h-11 items-center text-azul underline">
        ← Volver a propuestas
      </Link>
      <Suspense fallback={<p className="text-gris">Cargando propuesta…</p>}>
        <ProposalEditor params={params} />
      </Suspense>
    </AdminShell>
  );
}

type Row = ProposalInput & { id: string; outings: { count: number }[] };

async function ProposalEditor({ params }: { params: PageProps<"/admin/propuestas/[id]">["params"] }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("proposals")
    .select(`id, ${PROPOSAL_FIELDS.join(", ")}, outings(count)`)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar la propuesta. Recargá la página.
      </p>
    );
  }
  if (!data) notFound();

  const row = data as unknown as Row;
  const initial = Object.fromEntries(
    PROPOSAL_FIELDS.map((f) => [f, row[f] ?? ""]),
  ) as ProposalInput;
  const outingCount = row.outings[0]?.count ?? 0;

  return (
    <>
      <h1 className="mb-4 font-titulo text-2xl text-azul">{row.title}</h1>
      <ProposalForm id={row.id} initial={initial} />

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
