import Link from "next/link";
import { buildInbox, BOOKING_STATUS_LABEL, PAYMENT_STATUS_LABEL, type InboxItem } from "@/lib/admin-bookings";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate, formatPrice } from "@/lib/format";
import { loadInboxBookings } from "./bookings-data";
import { STATUS_PILL } from "./pills";

const SECTIONS = [
  {
    key: "review",
    title: "Para resolver",
    hint: "Pagaron y la reserva no quedó confirmada, o hay que revisar un pago.",
  },
  { key: "free", title: "Sin cargo, para aprobar", hint: "Total $0: no pasan por Mercado Pago." },
  { key: "unpaid", title: "Esperando el pago", hint: "Se confirman solas cuando se acredita el pago." },
  { key: "confirmed", title: "Confirmadas", hint: "De salidas que todavía no empezaron." },
] as const;

export async function BookingsInbox() {
  const { supabase } = await requireAdmin();
  const bookings = await loadInboxBookings(supabase);
  if (!bookings) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar las reservas. Recargá la página.
      </p>
    );
  }

  const inbox = buildInbox(bookings, new Date());
  if (SECTIONS.every((s) => inbox[s.key].length === 0)) {
    return (
      <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
        <strong className="mb-1 block font-titulo text-lg font-normal text-azul">No hay reservas activas</strong>
        Acá aparecen las reservas de las próximas salidas.
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      {SECTIONS.map((s) => {
        const items = inbox[s.key];
        if (items.length === 0) return null;
        return (
          <section key={s.key} aria-labelledby={`grupo-${s.key}`}>
            <h2 id={`grupo-${s.key}`} className="font-titulo text-lg text-azul">
              {s.title} ({items.length})
            </h2>
            <p className="mb-2 text-[15px] text-gris">{s.hint}</p>
            <ul className="grid gap-2.5">
              {items.map((b) => (
                <InboxRow key={b.id} booking={b} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function InboxRow({ booking: b }: { booking: InboxItem }) {
  const last = b.payments.find((p) => p.status === "approved") ?? b.payments.at(-1);
  return (
    <li className="rounded-[14px] border-2 border-linea bg-white p-3">
      <Link
        href={`/admin/reservas/${b.id}`}
        className="flex min-h-11 items-center font-semibold text-azul underline-offset-2 hover:underline"
      >
        {b.contactName}
      </Link>
      <span className="block text-[15px] text-tinta">
        {b.outing.title} · {formatOutingDate(b.outing.startsAt)}
      </span>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[14px]">
        <span className={`rounded-full px-2.5 py-0.5 font-semibold ${STATUS_PILL[b.status]}`}>
          {BOOKING_STATUS_LABEL[b.status]}
        </span>
        <span className="text-tinta">
          {b.people} {b.people === 1 ? "persona" : "personas"} · {formatPrice(b.totalAmount)}
        </span>
        {last ? (
          <span className="text-gris">Pago: {PAYMENT_STATUS_LABEL[last.status] ?? last.status}</span>
        ) : null}
      </div>
      {b.todo ? (
        <p className="mt-2 rounded-lg bg-[#FFF0C2] px-3 py-2 text-[15px] text-[#5C3E00]">{b.todo}</p>
      ) : null}
    </li>
  );
}
