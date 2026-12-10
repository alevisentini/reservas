import type { Metadata } from "next";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { SiteHeader } from "@/components/SiteHeader";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = {
  title: "Ingreso al panel · CHIMITUR",
  robots: { index: false, follow: false },
};

// searchParams se lee dentro de <Suspense> (Cache Components): el resto de la página es estático.
export default function LoginPage({ searchParams }: PageProps<"/admin/login">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-[420px] px-4 py-8">
        <h1 className="mb-6 font-titulo text-2xl text-azul">Panel del Chimi</h1>
        <div className="rounded-2xl border-[2.5px] border-azul bg-white p-5 shadow-cartel">
          <Suspense fallback={<LoginForm />}>
            <LoginFormWithError searchParams={searchParams} />
            <HydrationMark />
          </Suspense>
        </div>
      </main>
    </>
  );
}

async function LoginFormWithError({
  searchParams,
}: {
  searchParams: PageProps<"/admin/login">["searchParams"];
}) {
  const { error } = await searchParams;
  const initialError =
    error === "permiso" ? "Esta cuenta no tiene permiso para entrar al panel." : undefined;
  return <LoginForm initialError={initialError} />;
}
