import { availabilityText, type ListingState } from "@/lib/listings";

const TONE = {
  plenty: "bg-[#E2EEFA] text-azul",
  few: "bg-[#FFF0C2] text-[#7A5300]",
  full: "bg-[#FBE0DC] text-rojo-osc",
  closed: "bg-linea text-tinta",
} as const;

/** "Quedan N lugares" / "Cupo completo" / "Inscripción cerrada". Amarilla si quedan 5 o menos. */
export function AvailabilityPill({ state, available }: { state: ListingState; available: number }) {
  const tone = state !== "open" ? state : available <= 5 ? "few" : "plenty";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[14px] font-bold whitespace-nowrap ${TONE[tone]}`}
    >
      {availabilityText(state, available)}
    </span>
  );
}
