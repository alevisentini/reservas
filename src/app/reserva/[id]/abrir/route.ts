import { NextResponse, type NextRequest } from "next/server";
import { BOOKING_COOKIE, BOOKING_COOKIE_DAYS, bookingPath } from "@/lib/booking-cookie";
import { isUuid } from "@/lib/proposal-detail";
import { createPublicClient } from "@/lib/supabase/public";
import { loadBookingSummary } from "../summary-data";

const TOKEN = /^[0-9a-f]{64}$/;

/**
 * Link "Ver mi reserva" del mail de confirmación: /reserva/<id>/abrir?codigo=<código del link>.
 * Si el código es de esta reserva, lo deja en la cookie de la reserva (como al reservar) y
 * redirige a su página sin el código en la dirección. Si este navegador ya tenía un código que
 * anda (el de la reserva), no lo pisa. Con un código que no anda, la página dice "No encontramos
 * esta reserva".
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/reserva/[id]/abrir">) {
  const { id: rawId } = await ctx.params;
  const id = rawId.toLowerCase();
  if (!isUuid(id)) return NextResponse.redirect(new URL("/", request.url), 303);

  const page = NextResponse.redirect(new URL(bookingPath(id), request.url), 303);
  page.headers.set("Cache-Control", "no-store");
  page.headers.set("Referrer-Policy", "no-referrer");

  const token = request.nextUrl.searchParams.get("codigo")?.trim().toLowerCase() ?? "";
  if (!TOKEN.test(token)) return page;

  const current = await loadBookingSummary(id);
  if (current.status === "ok") return page;

  const { data, error } = await createPublicClient().rpc("booking_summary", { p_booking_id: id, p_token: token });
  if (error || !data) return page;

  page.cookies.set(BOOKING_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: bookingPath(id),
    maxAge: BOOKING_COOKIE_DAYS * 24 * 60 * 60,
  });
  return page;
}
