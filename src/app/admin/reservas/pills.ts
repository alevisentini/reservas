import type { BookingStatus } from "@/lib/booking-summary";

export const STATUS_PILL: Record<BookingStatus, string> = {
  pending: "bg-[#FFF0C2] text-[#7A5300]",
  confirmed: "bg-[#DDF1E5] text-ok",
  rejected: "bg-[#FBE0DC] text-rojo-osc",
  cancelled: "bg-linea text-tinta",
};
