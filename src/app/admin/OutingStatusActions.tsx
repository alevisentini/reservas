"use client";

import { useActionState, useState } from "react";
import { CANCELLATION_REASON_MAX } from "@/lib/cancellation-email";
import type { StatusAction } from "@/lib/outings";
import { changeOutingStatus, type StatusFormState } from "./outing-actions";

const initial: StatusFormState = { error: null, done: null };

const btn =
  "min-h-11 rounded-[10px] border-2 border-azul bg-white px-3.5 font-titulo text-[14px] tracking-wide text-azul shadow-[-3px_3px_0_var(--color-azul)] disabled:opacity-55";
const dangerBtn =
  "min-h-11 rounded-[10px] border-2 border-rojo bg-white px-3.5 font-titulo text-[14px] tracking-wide text-rojo-osc shadow-[-3px_3px_0_var(--color-rojo)] disabled:opacity-55";

const reservas = (n: number) => (n === 1 ? "la reserva" : `las ${n} reservas`);

export function OutingStatusActions({
  outingId,
  actions,
  label,
  confirmed,
  notify,
  started,
}: {
  outingId: string;
  actions: StatusAction[];
  /** Propuesta y fecha, para el mensaje de confirmación. */
  label: string;
  /** Lugares confirmados. */
  confirmed: number;
  /** Reservas pendientes y confirmadas con email: las que reciben el aviso si se cancela. */
  notify: number;
  /** La salida ya empezó: si se cancela, no se mandan avisos. */
  started: boolean;
}) {
  const [state, action, pending] = useActionState(changeOutingStatus, initial);
  const [showCancel, setShowCancel] = useState(false);
  // Después de cancelar no quedan acciones, pero el resultado de los avisos se sigue mostrando.
  if (actions.length === 0 && !state.error && !state.done) return null;
  const panelId = `cancelar-${outingId}`;
  const reasonId = `motivo-${outingId}`;

  return (
    <div className="mt-2 grid gap-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) =>
          a.to === "cancelled" ? (
            <button
              key={a.to}
              type="button"
              disabled={pending}
              className={dangerBtn}
              aria-expanded={showCancel}
              aria-controls={panelId}
              onClick={() => setShowCancel((v) => !v)}
            >
              {a.label}
            </button>
          ) : (
            <form key={a.to} action={action}>
              <input type="hidden" name="outingId" value={outingId} />
              <input type="hidden" name="to" value={a.to} />
              <button type="submit" disabled={pending} className={btn}>
                {a.label}
              </button>
            </form>
          ),
        )}
      </div>

      {showCancel && actions.some((a) => a.to === "cancelled") ? (
        <form
          id={panelId}
          action={action}
          aria-label={`Cancelar ${label}`}
          className="grid gap-2 rounded-[14px] border-2 border-rojo bg-white p-3 text-[15px] text-tinta"
        >
          <input type="hidden" name="outingId" value={outingId} />
          <input type="hidden" name="to" value="cancelled" />
          <p className="font-semibold">¿Cancelar {label}?</p>
          <p>Sale de la cartelera y no se puede deshacer.</p>
          <label htmlFor={reasonId} className="font-semibold">
            Motivo <span className="font-normal text-gris">(opcional; lo ven quienes reservaron)</span>
          </label>
          <textarea
            id={reasonId}
            name="reason"
            maxLength={CANCELLATION_REASON_MAX}
            rows={2}
            placeholder="Por ejemplo: por lluvia"
            className="rounded-[10px] border-2 border-linea px-3 py-2 text-[16px]"
          />
          <p>
            {started
              ? "Como ya empezó, no se manda ningún aviso."
              : notify > 0
                ? `Les vamos a mandar un mail a ${reservas(notify)} pendientes y confirmadas con email.`
                : "No hay reservas con email para avisar."}
          </p>
          {confirmed > 0 ? (
            <p className="text-rojo-osc">
              Tiene {confirmed} {confirmed === 1 ? "lugar confirmado" : "lugares confirmados"}: las reservas las
              cancelás aparte, y devolvés el dinero desde Mercado Pago.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={dangerBtn}>
              {pending ? "Cancelando…" : "Cancelar salida"}
            </button>
            <button type="button" disabled={pending} className={btn} onClick={() => setShowCancel(false)}>
              Volver
            </button>
          </div>
        </form>
      ) : null}

      {state.error ? (
        <p role="alert" className="rounded-lg bg-[#FBE0DC] px-3 py-2 text-[15px] text-rojo-osc">
          {state.error}
        </p>
      ) : null}
      {state.done ? (
        <p role="status" className="rounded-lg bg-[#DDF1E5] px-3 py-2 text-[15px] text-ok">
          {state.done}
        </p>
      ) : null}
    </div>
  );
}
