import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { BOOKING_STATUS_LABEL, PAYMENT_STATUS_LABEL, bookingTodo } from "@/lib/admin-bookings";
import { requireAdmin } from "@/lib/auth";
import { cancellationEmailView } from "@/lib/cancellation-email";
import { confirmationEmailView, type EmailRecord } from "@/lib/confirmation-email";
import { isMinorOn } from "@/lib/booking-form";
import { formatOutingDate, formatPrice } from "@/lib/format";
import { toArgentinaFields } from "@/lib/outing-form";
import { bookingCode } from "@/lib/whatsapp";
import { AdminShell } from "../../AdminShell";
import { NotFoundNote } from "../../NotFoundNote";
import { AdminNotes, BookingActions, ResendEmailButton } from "../BookingActions";
import { loadBookingDetail } from "../bookings-data";
import { STATUS_PILL } from "../pills";

export const metadata: Metadata = {
  title: "Reserva · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function BookingPage({ params }: PageProps<"/admin/reservas/[id]">) {
  return (
    <AdminShell active="bookings">
      <Suspense fallback={<p className="text-gris">Cargando reserva…</p>}>
        <BookingDetailView params={params} />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

/** "12/3/1990" a partir de "1990-03-12". */
function formatBirth(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d}/${m}/${y}`;
}

const MAIL_TONE = {
  ok: "bg-[#DDF1E5] text-ok",
  wait: "bg-[#FFF0C2] text-[#5C3E00]",
  bad: "bg-[#FBE0DC] text-rojo-osc",
  muted: "bg-white text-gris",
} as const;

/** Estado del mail de confirmación a la hora de este pedido (la página se arma en cada pedido). */
function mailView(b: { status: string; contactEmail: string | null; confirmationEmail: EmailRecord }) {
  return confirmationEmailView({ status: b.status, contactEmail: b.contactEmail, email: b.confirmationEmail }, Date.now());
}

/** Estado del aviso de cancelación de la salida (solo si la salida está cancelada). */
function noticeView(b: {
  status: string;
  contactEmail: string | null;
  outing: { status: string; startsAt: string };
  cancellationEmail: EmailRecord;
}) {
  return cancellationEmailView(
    {
      status: b.status,
      contactEmail: b.contactEmail,
      outingCancelled: b.outing.status === "cancelled",
      outingStartsAt: b.outing.startsAt,
      email: b.cancellationEmail,
    },
    Date.now(),
  );
}

// Nunca "$0" en pantalla (ESPECIFICACION 9 bis): las tarifas dicen "Gratuita" y el total "Sin cargo".
const amount = formatPrice;

async function BookingDetailView({ params }: { params: PageProps<"/admin/reservas/[id]">["params"] }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const notFound = <NotFoundNote what="la reserva" backHref="/admin/reservas" backLabel="Ir a reservas" />;
  if (!UUID_RE.test(id)) return notFound;

  const b = await loadBookingDetail(supabase, id.toLowerCase());
  if (b === null) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar la reserva. Recargá la página.
      </p>
    );
  }
  if (b === "missing") return notFound;

  const outingDate = formatOutingDate(b.outing.startsAt);
  const outingDay = toArgentinaFields(b.outing.startsAt).date;
  const todo = bookingTodo(b);
  const paid = b.payments.some((p) => p.status === "approved");
  const phone = b.contactPhone;
  const mail = mailView(b);
  const notice = noticeView(b);

  return (
    <>
      <Link href="/admin/reservas" className="mb-2 inline-flex min-h-11 items-center text-azul underline">
        ← Volver a reservas
      </Link>
      <h1 className="font-titulo text-2xl text-azul">{b.contactName}</h1>
      <p className="text-[17px] text-tinta">
        <Link href={`/admin/salidas/${b.outing.id}`} className="inline-flex min-h-11 items-center text-azul underline">
          {b.outing.title}
        </Link>{" "}
        · {outingDate}
        {b.outing.status === "cancelled" ? " · salida cancelada" : ""}
      </p>
      <p className="mb-3 text-[15px] text-gris">
        Reservó el {formatOutingDate(b.createdAt)} · Código {bookingCode(b.id)}
      </p>

      <section className="mb-6 grid gap-3 rounded-[14px] border-2 border-linea bg-white p-3">
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <span className={`rounded-full px-2.5 py-0.5 font-semibold ${STATUS_PILL[b.status]}`}>
            {BOOKING_STATUS_LABEL[b.status]}
          </span>
          <span className="text-tinta">{b.totalAmount === 0 ? "Sin cargo" : `Total ${amount(b.totalAmount)}`}</span>
          {b.confirmedAt ? (
            <span className="text-gris">
              Confirmada el {formatOutingDate(b.confirmedAt)}
              {b.confirmedHow === "payment"
                ? " por el pago"
                : b.confirmedHow === "auto"
                  ? " al reservar (sin cargo)"
                  : " por el admin"}
            </span>
          ) : null}
        </div>
        {b.rejectionReason ? (
          <p className="text-[15px] text-tinta">
            <strong>Motivo del rechazo:</strong> {b.rejectionReason}
          </p>
        ) : null}
        {todo ? (
          <p className="rounded-lg bg-[#FFF0C2] px-3 py-2 text-[15px] text-[#5C3E00]">{todo}</p>
        ) : null}
        <BookingActions
          bookingId={b.id}
          status={b.status}
          label={`${b.contactName} (${b.outing.title}, ${outingDate})`}
          paid={paid}
        />
      </section>

      <section aria-labelledby="contacto" className="mb-6">
        <h2 id="contacto" className="mb-2 font-titulo text-lg text-azul">
          Contacto
        </h2>
        <dl className="grid gap-1 text-[15px] text-tinta">
          <div>
            <dt className="inline font-semibold">Teléfono: </dt>
            <dd className="inline">
              <a href={`tel:${phone}`} className="text-azul underline">
                {phone}
              </a>
            </dd>
          </div>
          {b.contactEmail ? (
            <div>
              <dt className="inline font-semibold">Email: </dt>
              <dd className="inline">
                <a href={`mailto:${b.contactEmail}`} className="text-azul underline">
                  {b.contactEmail}
                </a>
              </dd>
            </div>
          ) : null}
          {mail ? (
            <div className={`mt-1 rounded-lg px-3 py-2 ${MAIL_TONE[mail.tone]}`}>
              <dt className="sr-only">Mail de confirmación</dt>
              <dd className="grid gap-2">
                <span>{mail.text}</span>
                {mail.button ? <ResendEmailButton bookingId={b.id} label={mail.button} /> : null}
              </dd>
            </div>
          ) : null}
          {notice ? (
            <div className={`mt-1 rounded-lg px-3 py-2 ${MAIL_TONE[notice.tone]}`}>
              <dt className="sr-only">Aviso de cancelación de la salida</dt>
              <dd className="grid gap-2">
                <span>{notice.text}</span>
                {notice.button ? (
                  <ResendEmailButton bookingId={b.id} label={notice.button} kind="cancellation" />
                ) : null}
              </dd>
            </div>
          ) : null}
          {b.guardianDni ? (
            <div>
              <dt className="inline font-semibold">DNI del adulto responsable: </dt>
              <dd className="inline">{b.guardianDni}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section aria-labelledby="participantes" className="mb-6">
        <h2 id="participantes" className="mb-2 font-titulo text-lg text-azul">
          Participantes ({b.participants.length})
        </h2>
        <ol className="grid gap-2">
          {b.participants.map((p) => (
            <li key={p.id} className="rounded-[12px] border-2 border-linea bg-white p-2.5 text-[15px] text-tinta">
              <span className="font-semibold">{p.fullName}</span>
              {isMinorOn(p.birthDate, outingDay) ? (
                <span className="ml-2 rounded-full bg-[#FFF0C2] px-2 py-0.5 text-[14px] font-semibold text-[#7A5300]">
                  Menor
                </span>
              ) : null}
              <span className="block">
                DNI {p.dni} · nació el {formatBirth(p.birthDate)}
              </span>
              <span className="block text-gris">
                {p.fare} · {amount(p.price)}
              </span>
              {p.notes ? <span className="mt-1 block">Aclaraciones: {p.notes}</span> : null}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="pagos" className="mb-6">
        <h2 id="pagos" className="mb-2 font-titulo text-lg text-azul">
          Pagos de Mercado Pago
        </h2>
        {b.paymentList.length ? (
          <ul className="grid gap-2">
            {b.paymentList.map((p) => (
              <li
                key={p.mpPaymentId}
                className="rounded-[12px] border-2 border-linea bg-white p-2.5 text-[15px] text-tinta"
              >
                <span className="font-semibold">{PAYMENT_STATUS_LABEL[p.status] ?? p.status}</span> ·{" "}
                {p.currency === "ARS" ? amount(p.amount) : `${p.amount} ${p.currency}`}
                <span className="block text-gris">
                  N.º {p.mpPaymentId}
                  {p.method ? ` · ${p.method}` : ""}
                  {p.statusDetail ? ` · ${p.statusDetail}` : ""}
                </span>
                <span className="block text-gris">
                  {p.approvedAt ? `Aprobado el ${formatOutingDate(p.approvedAt)}` : `Registrado el ${formatOutingDate(p.createdAt)}`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-gris">
            {b.totalAmount === 0 ? "Sin cargo: no pasa por Mercado Pago." : "Todavía no hay pagos."}
          </p>
        )}
      </section>

      <section className="border-t-2 border-linea pt-5">
        <AdminNotes bookingId={b.id} notes={b.adminNotes} />
      </section>
    </>
  );
}
