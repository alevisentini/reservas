import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { signOut } from "./actions";
import { OutingsList } from "./OutingsList";

export const metadata: Metadata = {
  title: "Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

// La sesión se valida dentro de <Suspense> (Cache Components). Fuera solo queda la banda, sin datos.
export default function AdminPage() {
  return (
    <>
      <SiteHeader
        nav={
          <form action={signOut}>
            <button
              type="submit"
              className="min-h-11 rounded-full border-2 border-crema px-3 font-titulo text-[13px] tracking-wide text-crema"
            >
              Salir
            </button>
          </form>
        }
      />
      <main className="mx-auto w-full max-w-[780px] px-4 py-6">
        <h1 className="mb-4 font-titulo text-2xl text-azul">Salidas</h1>
        <Suspense fallback={<p className="text-gris">Cargando salidas…</p>}>
          <OutingsList />
        </Suspense>
      </main>
    </>
  );
}
