import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AvailabilityPill } from "@/components/AvailabilityPill";
import { HydrationMark } from "@/components/HydrationMark";
import { SiteHeader } from "@/components/SiteHeader";
import { formatOutingDate } from "@/lib/format";
import { BookingForm } from "./BookingForm";
import { loadBookableOuting } from "./booking-data";

export const metadata: Metadata = {
  title: "Reservá tu lugar · CHIMITUR",
  // Formulario con datos personales: no indexar.
  robots: { index: false, follow: false },
};

export default function BookingPage({ params }: PageProps<"/reservar/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-[640px] px-4 pt-5 pb-16">
        <Suspense fallback={<p className="text-gris">Cargando…</p>}>
          <Booking params={params} />
          <HydrationMark />
        </Suspense>
      </main>
    </>
  );
}

const backLink = "mb-3 inline-flex min-h-11 items-center font-semibold text-gris hover:text-azul";

async function Booking({ params }: { params: PageProps<"/reservar/[id]">["params"] }) {
  const { id } = await params;
  const result = await loadBookableOuting(id);

  if (result.status === "error") {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar la salida. Recargá la página en un ratito.
      </p>
    );
  }
  if (result.status === "missing") {
    return (
      <>
        <Link href="/" className={backLink}>
          ← Todas las salidas
        </Link>
        <Notice title="Esta salida ya no está disponible">
          Fijate en la cartelera las próximas que se vienen.
        </Notice>
      </>
    );
  }
  if (result.status === "unavailable") {
    const message =
      result.reason === "bookings-closed"
        ? "Muy pronto vas a poder reservar tu lugar desde acá."
        : result.reason === "full"
          ? "Se completó el cupo de esta fecha. Fijate si hay otra fecha disponible."
          : "La inscripción para esta fecha está cerrada. Fijate si hay otra fecha disponible.";
    return (
      <>
        <Link href={`/propuestas/${result.proposalId}`} className={backLink}>
          ← Volver a {result.title}
        </Link>
        <Notice title={result.reason === "bookings-closed" ? "Reservas en camino" : "No se puede reservar"}>
          {message}
        </Notice>
      </>
    );
  }

  const o = result.outing;
  return (
    <>
      <Link href={`/propuestas/${o.proposalId}`} className={backLink}>
        ← Volver a la salida
      </Link>
      <header className="mb-6">
        <p className="font-mano text-[24px] leading-none text-rojo">Reservá tu lugar</p>
        <h1 className="mt-1 font-titulo text-[clamp(24px,6.5vw,34px)] leading-[1.08] text-azul">
          {o.title}
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="font-semibold">{formatOutingDate(o.startsAt)}</span>
          <AvailabilityPill state="open" available={o.available} />
        </p>
      </header>
      <BookingForm
        outingId={o.outingId}
        fares={o.fares}
        outingDate={o.outingDate}
        maxParticipants={o.maxParticipants}
        cancellationPolicy={o.cancellationPolicy}
        manualFreeApproval={o.manualFreeApproval}
      />
    </>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
      <strong className="mb-1 block font-titulo text-lg font-normal text-azul">{title}</strong>
      {children}
    </div>
  );
}
