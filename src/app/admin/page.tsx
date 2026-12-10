import type { Metadata } from "next";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { AdminShell } from "./AdminShell";
import { OutingsList } from "./OutingsList";

export const metadata: Metadata = {
  title: "Salidas · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

// La sesión se valida dentro de <Suspense> (Cache Components). Fuera solo queda la banda, sin datos.
export default function AdminPage() {
  return (
    <AdminShell active="outings">
      <h1 className="mb-4 font-titulo text-2xl text-azul">Salidas</h1>
      <Suspense fallback={<p className="text-gris">Cargando salidas…</p>}>
        <OutingsList />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}
