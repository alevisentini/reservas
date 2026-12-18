"use client";

import { useActionState, useState } from "react";
import { NOTES_MAX } from "@/lib/admin-bookings";
import type { BookingStatus } from "@/lib/booking-summary";
import {
  approveBooking,
  cancelBooking,
  rejectBooking,
  resendCancellationEmail,
  resendConfirmationEmail,
  saveAdminNotes,
  type BookingActionState,
} from "./actions";

const initial: BookingActionState = { error: null, done: null };

const btn =
  "min-h-11 rounded-[10px] border-2 border-azul bg-white px-3.5 font-titulo text-[14px] tracking-wide text-azul shadow-[-3px_3px_0_var(--color-azul)] disabled:opacity-55";
const dangerBtn =
  "min-h-11 rounded-[10px] border-2 border-rojo bg-white px-3.5 font-titulo text-[14px] tracking-wide text-rojo-osc shadow-[-3px_3px_0_var(--color-rojo)] disabled:opacity-55";

function Feedback({ state }: { state: BookingActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-lg bg-[#FBE0DC] px-3 py-2 text-[15px] text-rojo-osc">
        {state.error}
      </p>
    );
  }
  if (state.done) {
    return (
      <p role="status" className="rounded-lg bg-[#DDF1E5] px-3 py-2 text-[15px] text-ok">
        {state.done}
      </p>
    );
  }
  return null;
}

/** Aprobar, rechazar (con motivo) y cancelar. Solo muestra lo que el estado permite; la base vuelve a controlarlo. */
export function BookingActions({
  bookingId,
  status,
  label,
  paid,
}: {
  bookingId: string;
  status: BookingStatus;
  /** Contacto y salida, para los mensajes de confirmación. */
  label: string;
  /** Tiene un pago aprobado: al cancelar hay que devolverlo. */
  paid: boolean;
}) {
  const [approveState, approve, approving] = useActionState(approveBooking, initial);
  const [rejectState, reject, rejecting] = useActionState(rejectBooking, initial);
  const [cancelState, cancel, cancelling] = useActionState(cancelBooking, initial);
  const [showReject, setShowReject] = useState(false);
  const busy = approving || rejecting || cancelling;

  const pending = status === "pending";
  if (!pending && status !== "confirmed") return null;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {pending ? (
          <form action={approve}>
            <input type="hidden" name="bookingId" value={bookingId} />
            <button type="submit" disabled={busy} className={btn}>
              Aprobar
            </button>
          </form>
        ) : null}
        {pending ? (
          <button
            type="button"
            disabled={busy}
            className={dangerBtn}
            aria-expanded={showReject}
            aria-controls="rechazar"
            onClick={() => setShowReject((v) => !v)}
          >
            Rechazar
          </button>
        ) : null}
        <form
          action={cancel}
          onSubmit={(e) => {
            const refund = paid ? "\n\nTiene un pago aprobado: devolvé el dinero desde Mercado Pago." : "";
            const ok = window.confirm(
              `¿Cancelar la reserva de ${label}?\n\nLibera sus lugares y no se puede deshacer.${refund}`,
            );
            if (!ok) e.preventDefault();
          }}
        >
          <input type="hidden" name="bookingId" value={bookingId} />
          <button type="submit" disabled={busy} className={dangerBtn}>
            Cancelar reserva
          </button>
        </form>
      </div>

      {pending && showReject ? (
        <form id="rechazar" action={reject} className="grid gap-2 rounded-[14px] border-2 border-linea bg-white p-3">
          <input type="hidden" name="bookingId" value={bookingId} />
          <label htmlFor="reason" className="font-semibold text-tinta">
            Motivo del rechazo <span className="font-normal text-gris">(lo ve quien reservó)</span>
          </label>
          <textarea
            id="reason"
            name="reason"
            required
            maxLength={500}
            rows={3}
            className="rounded-[10px] border-2 border-linea px-3 py-2 text-[16px]"
          />
          {paid ? (
            <p className="text-[15px] text-rojo-osc">Tiene un pago aprobado: devolvé el dinero desde Mercado Pago.</p>
          ) : null}
          <div>
            <button type="submit" disabled={busy} className={dangerBtn}>
              Rechazar reserva
            </button>
          </div>
        </form>
      ) : null}

      <Feedback state={approveState} />
      <Feedback state={rejectState} />
      <Feedback state={cancelState} />
    </div>
  );
}

/** "Reenviar" (o "Enviar", si nunca salió) el mail de confirmación o el aviso de cancelación. */
export function ResendEmailButton({
  bookingId,
  label,
  kind = "confirmation",
}: {
  bookingId: string;
  label: string;
  kind?: "confirmation" | "cancellation";
}) {
  const [state, action, sending] = useActionState(
    kind === "cancellation" ? resendCancellationEmail : resendConfirmationEmail,
    initial,
  );
  return (
    <div className="grid gap-2">
      <form action={action}>
        <input type="hidden" name="bookingId" value={bookingId} />
        <button type="submit" disabled={sending} className={btn}>
          {sending ? "Enviando…" : label}
        </button>
      </form>
      <Feedback state={state} />
    </div>
  );
}

export function AdminNotes({ bookingId, notes }: { bookingId: string; notes: string | null }) {
  const [state, action, saving] = useActionState(saveAdminNotes, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="bookingId" value={bookingId} />
      <label htmlFor="notes" className="font-semibold text-tinta">
        Notas internas <span className="font-normal text-gris">(solo las ves vos)</span>
      </label>
      <textarea
        id="notes"
        name="notes"
        defaultValue={notes ?? ""}
        maxLength={NOTES_MAX}
        rows={3}
        className="rounded-[10px] border-2 border-linea px-3 py-2 text-[16px]"
      />
      <div>
        <button type="submit" disabled={saving} className={btn}>
          Guardar notas
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}
