import type { Metadata } from "next";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { AdminShell } from "../AdminShell";
import { BookingsInbox } from "./BookingsInbox";

export const metadata: Metadata = {
  title: "Reservas · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

export default function BookingsPage({ searchParams }: PageProps<"/admin/reservas">) {
  return (
    <AdminShell active="bookings">
      <h1 className="mb-4 font-titulo text-2xl text-azul">Reservas</h1>
      <Suspense fallback={<p className="text-gris">Cargando reservas…</p>}>
        <BookingsInbox searchParams={searchParams} />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}
