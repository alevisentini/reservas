import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import { AdminShell } from "../AdminShell";

export const metadata: Metadata = {
  title: "Propuestas · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

export default function ProposalsPage() {
  return (
    <AdminShell active="proposals">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-titulo text-2xl text-azul">Propuestas</h1>
        <Link
          href="/admin/propuestas/nueva"
          className="flex min-h-11 items-center rounded-xl border-[2.5px] border-azul bg-rojo px-4 font-titulo text-[14px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)]"
        >
          + Nueva propuesta
        </Link>
      </div>
      <Suspense fallback={<p className="text-gris">Cargando propuestas…</p>}>
        <ProposalsList />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

type Row = {
  id: string;
  title: string;
  cover_photo_path: string | null;
  outings: { count: number }[];
};

async function ProposalsList() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("proposals")
    .select("id, title, cover_photo_path, outings(count)")
    .order("created_at", { ascending: false });

  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar las propuestas. Recargá la página.
      </p>
    );
  }

  const rows = data as unknown as Row[];
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
        <strong className="mb-1 block font-titulo text-lg font-normal text-azul">
          Todavía no hay propuestas
        </strong>
        Creá la primera: título, descripción y punto de encuentro.
      </div>
    );
  }

  return (
    <ul className="grid gap-2.5">
      {rows.map((p) => {
        const count = p.outings[0]?.count ?? 0;
        const cover = p.cover_photo_path
          ? supabase.storage.from("photos").getPublicUrl(p.cover_photo_path).data.publicUrl
          : null;
        return (
          <li key={p.id}>
            <Link
              href={`/admin/propuestas/${p.id}`}
              className="grid min-h-11 grid-cols-[64px_1fr] items-center gap-3 rounded-[14px] border-2 border-linea bg-white p-2.5 hover:border-celeste"
            >
              <span className="block h-12 w-16 overflow-hidden rounded-[9px] bg-rojo">
                {/* eslint-disable-next-line @next/next/no-img-element -- miniatura chica */}
                <img
                  src={cover ?? "/brand/bridge.svg"}
                  alt=""
                  className={cover ? "h-full w-full object-cover" : "h-full w-full object-contain p-1.5"}
                />
              </span>
              <span className="min-w-0">
                <b className="block truncate font-semibold text-azul">{p.title}</b>
                <span className="text-[14px] text-gris">
                  {count === 0 ? "Sin salidas" : count === 1 ? "1 salida" : `${count} salidas`}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
