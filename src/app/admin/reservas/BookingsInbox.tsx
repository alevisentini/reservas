import Form from "next/form";
import Link from "next/link";
import {
  buildInbox,
  classify,
  BOOKING_STATUS_LABEL,
  PAYMENT_STATUS_LABEL,
  type InboxBooking,
  type InboxItem,
} from "@/lib/admin-bookings";
import { requireAdmin } from "@/lib/auth";
import { formatOutingDate, formatPrice } from "@/lib/format";
import { bookingCode, parseBookingCode } from "@/lib/whatsapp";
import { loadBookingsByCode, loadInboxBookings } from "./bookings-data";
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

export async function BookingsInbox({ searchParams }: { searchParams: PageProps<"/admin/reservas">["searchParams"] }) {
  const { supabase } = await requireAdmin();
  const raw = (await searchParams).codigo;
  const query = typeof raw === "string" ? raw.slice(0, 100).trim() : "";
  if (query) {
    // Buscando: solo los resultados (no hace falta leer toda la bandeja).
    const code = parseBookingCode(query);
    const found = code ? await loadBookingsByCode(supabase, code) : [];
    return (
      <div className="grid gap-6">
        <CodeSearch query={query} />
        <SearchResults code={code} found={found} now={new Date()} />
      </div>
    );
  }

  const bookings = await loadInboxBookings(supabase);
  if (!bookings) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar las reservas. Recargá la página.
      </p>
    );
  }

  const now = new Date();
  const inbox = buildInbox(bookings, now);
  const empty = SECTIONS.every((s) => inbox[s.key].length === 0);

  return (
    <div className="grid gap-6">
      <CodeSearch query={query} />
      {empty ? (
        <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
          <strong className="mb-1 block font-titulo text-lg font-normal text-azul">No hay reservas activas</strong>
          Acá aparecen las reservas de las próximas salidas.
        </div>
      ) : null}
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

/** Buscador por el código que viene en el mensaje de WhatsApp de quien reservó (P6). */
function CodeSearch({ query }: { query: string }) {
  return (
    <Form action="/admin/reservas" className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-[15px] text-tinta">
        Buscar por código de reserva
        <input
          name="codigo"
          defaultValue={query}
          maxLength={100}
          autoComplete="off"
          placeholder="1A2B3C4D"
          className="min-h-11 w-44 rounded-xl border-2 border-linea bg-white px-3 uppercase"
        />
      </label>
      <button
        type="submit"
        className="min-h-11 rounded-full border-2 border-azul bg-white px-4 font-titulo text-[14px] tracking-wide text-azul"
      >
        Buscar
      </button>
    </Form>
  );
}

function SearchResults({ code, found, now }: { code: string | null; found: InboxBooking[] | null; now: Date }) {
  return (
    <section aria-labelledby="busqueda">
      <h2 id="busqueda" className="font-titulo text-lg text-azul">
        Búsqueda
      </h2>
      {found === null ? (
        <p role="alert" className="text-[15px] text-rojo-osc">
          No pudimos buscar la reserva. Probá de nuevo.
        </p>
      ) : !code ? (
        <p role="alert" className="text-[15px] text-rojo-osc">
          Escribí el código de 8 letras y números que viene en el mensaje (por ejemplo, 1A2B3C4D).
        </p>
      ) : found.length === 0 ? (
        <p className="text-[15px] text-tinta">No hay reservas con el código {code.toUpperCase()}.</p>
      ) : (
        <ul className="mt-2 grid gap-2.5">
          {found.map((b) => (
            <InboxRow key={b.id} booking={classify(b, now)} />
          ))}
        </ul>
      )}
      <Link href="/admin/reservas" className="inline-flex min-h-11 items-center text-azul underline">
        Limpiar búsqueda
      </Link>
    </section>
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
        <span className="text-gris">Código {bookingCode(b.id)}</span>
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
