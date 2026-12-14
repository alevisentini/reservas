import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { signOut } from "./actions";

const TABS = [
  { key: "outings", href: "/admin", label: "Salidas" },
  { key: "proposals", href: "/admin/propuestas", label: "Propuestas" },
  { key: "bookings", href: "/admin/reservas", label: "Reservas" },
  { key: "settings", href: "/admin/ajustes", label: "Ajustes" },
] as const;

export type AdminTab = (typeof TABS)[number]["key"];

/** Banda con "Salir" y solapas del panel. Estático: no lee la sesión (eso va dentro de <Suspense>). */
export function AdminShell({ active, children }: { active: AdminTab; children: React.ReactNode }) {
  return (
    <>
      {/* Al imprimir (lista de asistentes) solo va el contenido. */}
      <div className="contents print:hidden">
        <SiteHeader
          nav={
            <form action={signOut}>
              <button
                type="submit"
                className="min-h-11 rounded-full border-2 border-crema px-3 font-titulo text-[14px] tracking-wide text-crema"
              >
                Salir
              </button>
            </form>
          }
        />
      </div>
      <main className="mx-auto w-full max-w-[780px] px-4 py-5 print:max-w-none print:p-0">
        <nav aria-label="Secciones del panel" className="mb-5 flex flex-wrap gap-2 print:hidden">
          {TABS.map((t) => {
            const current = t.key === active;
            return (
              <Link
                key={t.key}
                href={t.href}
                aria-current={current ? "page" : undefined}
                className={
                  "flex min-h-11 items-center rounded-full border-2 border-azul px-4 font-titulo text-[14px] tracking-wide " +
                  (current ? "bg-azul text-crema" : "bg-white text-azul")
                }
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        {children}
      </main>
    </>
  );
}
