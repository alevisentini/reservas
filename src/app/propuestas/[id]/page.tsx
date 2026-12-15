import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AvailabilityPill } from "@/components/AvailabilityPill";
import { HydrationMark } from "@/components/HydrationMark";
import { SiteHeader } from "@/components/SiteHeader";
import { formatOutingDate, formatPrice } from "@/lib/format";
import type { OutingDate } from "@/lib/proposal-detail";
import { loadProposalDetail, loadProposalTitle } from "./detail-data";

export async function generateMetadata({ params }: PageProps<"/propuestas/[id]">): Promise<Metadata> {
  const title = await loadProposalTitle((await params).id);
  return { title: title ? `${title} · CHIMITUR` : "Salida · CHIMITUR" };
}

// Detalle de una propuesta con sus próximas fechas. Todo se resuelve en cada pedido.
export default function ProposalPage({ params }: PageProps<"/propuestas/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-[780px] px-4 pt-5 pb-16">
        <Link
          href="/"
          className="mb-3 inline-flex min-h-11 items-center font-semibold text-gris hover:text-azul"
        >
          ← Todas las salidas
        </Link>
        <Suspense fallback={<p className="text-gris">Cargando salida…</p>}>
          <Detail params={params} />
          <HydrationMark />
        </Suspense>
      </main>
    </>
  );
}

const label =
  "mb-2 flex items-center gap-2.5 font-titulo text-[14px] tracking-[0.06em] text-rojo after:h-0.5 after:flex-1 after:bg-linea";

async function Detail({ params }: { params: PageProps<"/propuestas/[id]">["params"] }) {
  const { id } = await params;
  const result = await loadProposalDetail(id);

  if (result.status === "error") {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar esta salida. Recargá la página en un ratito.
      </p>
    );
  }
  if (result.status === "missing") {
    return (
      <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
        <strong className="mb-1 block font-titulo text-lg font-normal text-azul">
          Esta salida ya no está disponible
        </strong>
        Fijate en la cartelera las próximas que se vienen.
      </div>
    );
  }

  const d = result.detail;
  return (
    <article>
      <Gallery urls={d.photoUrls} title={d.title} />

      <h1 className="mt-[18px] mb-2 font-titulo text-[clamp(28px,7.5vw,44px)] leading-[1.04] text-azul">
        {d.title}
      </h1>
      {d.shortDescription ? <p className="text-[18px]">{d.shortDescription}</p> : null}

      {d.meetingPoint ? (
        <div className="my-[18px] rounded-xl border-[1.5px] border-linea bg-white px-3 py-2.5">
          <b className="block font-titulo text-[14px] font-normal tracking-[0.06em] text-rojo">
            DÓNDE NOS VEMOS
          </b>
          {d.meetingPoint}
        </div>
      ) : null}

      {d.longDescription ? <p className="max-w-[65ch] whitespace-pre-line">{d.longDescription}</p> : null}

      <InfoBox title="Qué incluye" text={d.includes} />
      <InfoBox title="Qué llevar" text={d.whatToBring} />
      <InfoBox title="Para tener en cuenta" text={d.notes} />
      <InfoBox title="Política de cancelación" text={d.cancellationPolicy} />

      <section aria-labelledby="fechas" className="mt-7">
        <h2 id="fechas" className={label}>
          {d.dates.length === 1 ? "Fecha y tarifas" : "Elegí tu fecha"}
        </h2>
        {!d.bookingsEnabled ? (
          <p className="mb-3 rounded-xl bg-[#FFF0C2] px-4 py-3 text-[15px] text-[#5C3F00]">
            Muy pronto vas a poder reservar tu lugar desde acá.
          </p>
        ) : null}
        <ul className="grid gap-4">
          {d.dates.map((date) => (
            <li key={date.outingId}>
              <DateCard date={date} canBook={d.bookingsEnabled && date.state === "open"} />
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}

function Gallery({ urls, title }: { urls: string[]; title: string }) {
  if (urls.length === 0) {
    return (
      <div className="grid aspect-video place-items-center overflow-hidden rounded-2xl border-[2.5px] border-azul bg-rojo">
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca */}
        <img src="/brand/bridge.svg" alt="" className="w-[72%] opacity-95" />
      </div>
    );
  }
  return (
    <div>
      <ul
        aria-label={`Fotos de ${title}`}
        className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto [scrollbar-width:thin]"
      >
        {urls.map((url, i) => (
          <li
            key={url}
            className="aspect-video w-full flex-none snap-center overflow-hidden rounded-2xl border-[2.5px] border-azul bg-rojo"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- fotos ya achicadas al subirlas */}
            <img
              src={url}
              alt={urls.length > 1 ? `Foto ${i + 1} de ${urls.length}` : `Foto de ${title}`}
              loading={i === 0 ? "eager" : "lazy"}
              className="h-full w-full object-cover"
            />
          </li>
        ))}
      </ul>
      {urls.length > 1 ? (
        <p className="mt-1.5 text-[14px] text-gris">
          {urls.length} fotos · deslizá para ver más
        </p>
      ) : null}
    </div>
  );
}

function InfoBox({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <section className="mt-4 rounded-[14px] border-[1.5px] border-linea bg-white p-4">
      <h2 className={label}>{title}</h2>
      <p className="max-w-[65ch] whitespace-pre-line">{text}</p>
    </section>
  );
}

function DateCard({ date, canBook }: { date: OutingDate; canBook: boolean }) {
  return (
    <div className="ml-1 overflow-hidden rounded-[14px] border-[2.5px] border-azul bg-white shadow-[-4px_4px_0_var(--color-azul)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
        <b className="font-titulo text-[17px] font-normal text-azul">{formatOutingDate(date.startsAt)}</b>
        <AvailabilityPill state={date.state} available={date.available} />
      </div>
      <dl>
        {date.fares.map((fare) => (
          <div
            key={fare.id}
            className="flex justify-between gap-2.5 border-t-[1.5px] border-linea px-3.5 py-2.5"
          >
            <dt>{fare.name}</dt>
            <dd className="font-titulo text-rojo tabular-nums">{formatPrice(fare.price)}</dd>
          </div>
        ))}
      </dl>
      {canBook ? (
        <div className="border-t-[1.5px] border-linea p-3.5">
          <Link
            href={`/reservar/${date.outingId}`}
            className="ml-1 flex min-h-11 w-[calc(100%-4px)] items-center justify-center rounded-xl border-[2.5px] border-azul bg-rojo px-4 font-titulo text-[15px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] active:translate-x-[-2px] active:translate-y-[2px] active:shadow-[-2px_2px_0_var(--color-azul)]"
          >
            Reservar este día
          </Link>
        </div>
      ) : null}
    </div>
  );
}
