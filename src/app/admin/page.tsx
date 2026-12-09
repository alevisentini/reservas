import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { requireAdmin } from "@/lib/auth";
import { signOut } from "./actions";

export const metadata: Metadata = {
  title: "Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

// Panel provisorio (fase 1). Propuestas, salidas y tarifas llegan en la fase 2.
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
      <main className="mx-auto w-full max-w-[780px] px-4 py-8">
        <h1 className="font-titulo text-2xl text-azul">¡Hola, Chimi!</h1>
        <Suspense fallback={<p className="mt-2 text-gris">Cargando…</p>}>
          <AdminWelcome />
        </Suspense>
      </main>
    </>
  );
}

async function AdminWelcome() {
  const { user } = await requireAdmin();
  return (
    <p className="mt-2 text-gris">
      Entraste como <span className="font-medium text-tinta">{user.email}</span>. Acá vas a cargar
      propuestas, salidas y revisar reservas.
    </p>
  );
}
