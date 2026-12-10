import Link from "next/link";
import { formatDayMonth, formatOutingDate, formatPrice } from "@/lib/format";
import { availabilityText, moreDatesText, type Listing } from "@/lib/listings";

const PILL: Record<"plenty" | "few" | "full" | "closed", string> = {
  plenty: "bg-[#E2EEFA] text-azul",
  few: "bg-[#FFF0C2] text-[#7A5300]",
  full: "bg-[#FBE0DC] text-rojo-osc",
  closed: "bg-linea text-tinta",
};

/** Tarjeta de la cartelera (cartel con sombra azul y óvalo de fecha, como en la maqueta). */
export function ListingCard({ listing, coverUrl }: { listing: Listing; coverUrl: string | null }) {
  const { day, month } = formatDayMonth(listing.next.startsAt);
  const more = moreDatesText(listing.moreDates);
  const tone =
    listing.state === "full"
      ? "full"
      : listing.state === "closed"
        ? "closed"
        : listing.next.available <= 5
          ? "few"
          : "plenty";

  return (
    <Link
      href={`/propuestas/${listing.proposalId}`}
      className="ml-1.5 block overflow-hidden rounded-2xl border-[2.5px] border-azul bg-white shadow-cartel transition-[transform,box-shadow] duration-150 hover:translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[-8px_8px_0_var(--color-azul)]"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-rojo">
        <div
          aria-hidden="true"
          className="absolute top-3 left-3 z-10 grid h-[84px] w-[66px] place-content-center rounded-[50%] border-[3px] border-azul bg-oro text-center leading-none text-azul"
        >
          <b className="font-titulo text-[26px] font-normal">{day}</b>
          <small className="font-titulo text-[14px] tracking-wide uppercase">{month}</small>
        </div>
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- fotos ya achicadas al subirlas
          <img src={coverUrl} alt="" loading="lazy" className="block h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca */}
            <img src="/brand/bridge.svg" alt="" className="w-[72%] opacity-95" />
          </div>
        )}
      </div>
      <div className="grid min-w-0 gap-2 px-4 pt-3.5 pb-4">
        <h3 className="font-titulo text-[22px] leading-[1.1] text-azul">{listing.title}</h3>
        <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-[15px] text-gris">
          <span>{formatOutingDate(listing.next.startsAt)}</span>
          {more ? <span>{more}</span> : null}
        </p>
        {listing.summary ? <p>{listing.summary}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span className="font-titulo text-[17px] text-rojo tabular-nums">
            {listing.price === null
              ? null
              : listing.price.kind === "free"
                ? "Gratuita"
                : `${listing.price.from ? "desde " : ""}${formatPrice(listing.price.amount)}`}
          </span>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[14px] font-bold whitespace-nowrap ${PILL[tone]}`}
          >
            {availabilityText(listing.state, listing.next.available)}
          </span>
        </div>
      </div>
    </Link>
  );
}
