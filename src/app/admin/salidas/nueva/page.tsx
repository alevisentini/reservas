import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import { AdminShell } from "../../AdminShell";
import { NotFoundNote } from "../../NotFoundNote";
import { OutingForm } from "../OutingForm";

export const metadata: Metadata = {
  title: "Nueva salida · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function NewOutingPage({ searchParams }: PageProps<"/admin/salidas/nueva">) {
  return (
    <AdminShell active="outings">
      <Suspense fallback={<p className="text-gris">Cargando…</p>}>
        <NewOuting searchParams={searchParams} />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

async function NewOuting({
  searchParams,
}: {
  searchParams: PageProps<"/admin/salidas/nueva">["searchParams"];
}) {
  const { propuesta } = await searchParams;
  const { supabase } = await requireAdmin();
  const notFound = (
    <NotFoundNote what="la propuesta" backHref="/admin/propuestas" backLabel="Ir a propuestas" />
  );
  if (typeof propuesta !== "string" || !UUID_RE.test(propuesta)) return notFound;

  const { data: proposal } = await supabase
    .from("proposals")
    .select("id, title")
    .eq("id", propuesta)
    .maybeSingle<{ id: string; title: string }>();
  if (!proposal) return notFound;

  return (
    <>
      <Link
        href={`/admin/propuestas/${proposal.id}`}
        className="mb-2 inline-flex min-h-11 items-center text-azul underline"
      >
        ← Volver a {proposal.title}
      </Link>
      <h1 className="mb-1 font-titulo text-2xl text-azul">Nueva salida</h1>
      <p className="mb-4 text-gris">{proposal.title}. Se crea en borrador: la publicás cuando esté lista.</p>
      <OutingForm
        outingId={null}
        proposalId={proposal.id}
        initial={{ date: "", time: "", capacity: "", fares: [{ name: "", price: "", used: 0 }] }}
        confirmed={0}
      />
    </>
  );
}
