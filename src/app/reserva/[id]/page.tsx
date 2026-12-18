import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { bookingPath } from "@/lib/booking-cookie";
import { HydrationMark } from "@/components/HydrationMark";
import { SiteHeader } from "@/components/SiteHeader";
import { bookingStatusView, payBlockMessage, type StatusTone } from "@/lib/booking-summary";
import { PayButton } from "./PayButton";
import { formatOutingDate, formatPrice } from "@/lib/format";
import { GENERIC_WHATSAPP_TEXT, bookingWhatsappText } from "@/lib/whatsapp";
import { loadBookingSummary, loadContactWhatsapp } from "./summary-data";
import { WhatsappButton } from "./WhatsappButton";

export const metadata: Metadata = {
  title: "Tu reserva · CHIMITUR",
  // Página privada de quien reservó: no indexar.
  robots: { index: false, follow: false },
};

// Reserva recibida. Solo la ve el navegador que tiene la cookie con el código de la reserva.
export default function BookingSummaryPage({ params }: PageProps<"/reserva/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-[640px] px-4 pt-5 pb-16">
        <Suspense fallback={<p className="text-gris">Cargando tu reserva…</p>}>
          <Summary params={params} />
          <HydrationMark />
        </Suspense>
      </main>
    </>
  );
}

const label =
  "mb-2 flex items-center gap-2.5 font-titulo text-[14px] tracking-[0.06em] text-rojo after:h-0.5 after:flex-1 after:bg-linea";
const homeLink = "inline-flex min-h-11 items-center font-semibold text-gris hover:text-azul";

const TONE: Record<StatusTone, string> = {
  wait: "bg-[#FFF0C2] text-[#5C3F00]",
  ok: "bg-[#DDF0E5] text-ok",
  bad: "bg-[#FBE0DC] text-rojo-osc",
};

async function Summary({ params }: { params: PageProps<"/reserva/[id]">["params"] }) {
  const { id } = await params;
  // La cookie está en la ruta en minúsculas (como la devuelve la base) y el navegador compara
  // la ruta distinguiendo mayúsculas: sin esto, /reserva/3F2A… no recibiría la cookie.
  if (id !== id.toLowerCase()) redirect(bookingPath(id.toLowerCase()));
  const [result, whatsapp] = await Promise.all([loadBookingSummary(id), loadContactWhatsapp()]);

  if (result.status === "error") {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar tu reserva. Recargá la página en un ratito.
      </p>
    );
  }
  if (result.status === "missing") {
    return (
      <>
        <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
          <h1 className="mb-1 font-titulo text-lg font-normal text-azul">No encontramos esta reserva</h1>
          Una reserva solo se puede ver desde el navegador donde se hizo o con el link del mail de confirmación.
          Si tenés dudas, escribile al Chimi.
        </div>
        <div className="mt-4">
          <WhatsappButton phone={whatsapp} text={GENERIC_WHATSAPP_TEXT} />
        </div>
        <Link href="/" className={`mt-3 ${homeLink}`}>
          ← Ver todas las salidas
        </Link>
      </>
    );
  }

  const s = result.summary;
  const view = bookingStatusView(s);
  const isNew = s.status === "pending" && !s.payment;
  const blockMessage = payBlockMessage(s.payBlock);
  const people = s.participants.length;

  return (
    <article className="grid gap-5">
      <header>
        {isNew ? <p className="font-mano text-[26px] leading-none text-rojo">¡Listo!</p> : null}
        <h1 className="mt-1 font-titulo text-[clamp(24px,6.5vw,34px)] leading-[1.08] text-azul">
          {isNew ? "Recibimos tu reserva" : "Tu reserva"}
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-gris">Estado:</span>
          <span className={`rounded-full px-2.5 py-0.5 text-[14px] font-bold ${TONE[view.tone]}`}>
            {view.label}
          </span>
        </p>
      </header>

      <div role="status" className={`rounded-xl px-4 py-3 text-[15px] ${TONE[view.tone]}`}>
        <p>{view.next}</p>
        {s.status === "rejected" && s.rejectionReason ? (
          <p className="mt-1">
            <b>Motivo:</b> {s.rejectionReason}
          </p>
        ) : null}
      </div>

      {s.payBlock === null ? (
        <PayButton bookingId={s.bookingId} total={formatPrice(s.totalAmount)} />
      ) : blockMessage && s.status === "pending" ? (
        <p className="rounded-xl bg-[#E2EEFA] px-4 py-3 text-[15px] text-azul">{blockMessage}</p>
      ) : null}

      {s.outing.cancelled && s.status !== "cancelled" ? (
        <p className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
          Esta salida se canceló{s.outing.cancellationReason ? `: ${s.outing.cancellationReason}` : "."}
        </p>
      ) : null}

      <section
        aria-labelledby="salida"
        className="ml-1 overflow-hidden rounded-[14px] border-[2.5px] border-azul bg-white shadow-[-4px_4px_0_var(--color-azul)]"
      >
        <div className="px-4 py-3">
          <h2 id="salida" className="font-titulo text-[19px] leading-tight font-normal text-azul">
            <Link href={`/propuestas/${s.outing.proposalId}`} className="hover:underline">
              {s.outing.title}
            </Link>
          </h2>
          <p className="mt-1 font-semibold">{formatOutingDate(s.outing.startsAt)}</p>
          {s.outing.meetingPoint ? (
            <p className="mt-2 text-[15px]">
              <b className="font-titulo text-[14px] font-normal tracking-[0.06em] text-rojo">DÓNDE NOS VEMOS</b>
              <br />
              {s.outing.meetingPoint}
            </p>
          ) : null}
        </div>
        <div className="border-t-[1.5px] border-linea px-4 py-3">
          <h3 className={label}>{people === 1 ? "Quién va" : `Quiénes van (${people})`}</h3>
          <ul aria-label="Participantes" className="grid gap-1">
            {s.participants.map((p, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>{p.fullName}</span>
                <span className="text-gris">{p.fareName}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t-[1.5px] border-linea px-4 py-3">
          <span>A nombre de {s.contactName}</span>
          <span className="font-titulo text-[20px] whitespace-nowrap text-rojo tabular-nums">
            {s.totalAmount === 0 ? "Sin cargo" : `Total ${formatPrice(s.totalAmount)}`}
          </span>
        </div>
      </section>

      {s.cancellationPolicy ? (
        <section
          aria-labelledby="cancelacion"
          className="rounded-[14px] border-[1.5px] border-linea bg-white px-4 py-3 text-[15px]"
        >
          <h2 id="cancelacion" className={label}>
            Política de cancelación
          </h2>
          <p className="whitespace-pre-line">{s.cancellationPolicy}</p>
        </section>
      ) : null}

      <WhatsappButton
        phone={whatsapp}
        text={bookingWhatsappText({ bookingId: s.bookingId, contactName: s.contactName, people, outing: s.outing })}
      />

      <p className="text-[15px] text-gris">
        Guardá esta página en favoritos: la podés volver a abrir desde este mismo navegador para ver cómo
        sigue tu reserva.
      </p>

      <Link href="/" className={homeLink}>
        ← Ver todas las salidas
      </Link>
    </article>
  );
}
