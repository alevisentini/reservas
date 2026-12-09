import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = {
  title: "Ingreso al panel · CHIMITUR",
  robots: { index: false, follow: false },
};

export default async function LoginPage({ searchParams }: PageProps<"/admin/login">) {
  const { error } = await searchParams;
  const initialError =
    error === "permiso" ? "Esta cuenta no tiene permiso para entrar al panel." : undefined;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-[420px] px-4 py-8">
        <h1 className="mb-6 font-titulo text-2xl text-azul">Panel del Chimi</h1>
        <div className="rounded-2xl border-[2.5px] border-azul bg-white p-5 shadow-cartel">
          <LoginForm initialError={initialError} />
        </div>
      </main>
    </>
  );
}
