"use client";

import { useActionState } from "react";
import type { StatusAction } from "@/lib/outings";
import { changeOutingStatus, type StatusFormState } from "./outing-actions";

const initial: StatusFormState = { error: null };

export function OutingStatusActions({
  outingId,
  actions,
  label,
  confirmed,
}: {
  outingId: string;
  actions: StatusAction[];
  /** Propuesta y fecha, para el mensaje de confirmación. */
  label: string;
  confirmed: number;
}) {
  const [state, action, pending] = useActionState(changeOutingStatus, initial);
  if (actions.length === 0) return null;

  return (
    <div className="mt-2 grid gap-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => {
          const danger = a.to === "cancelled";
          return (
            <form
              key={a.to}
              action={action}
              onSubmit={(e) => {
                if (!danger) return;
                const extra =
                  confirmed > 0
                    ? `\n\nTiene ${confirmed} ${confirmed === 1 ? "lugar confirmado" : "lugares confirmados"}: esas reservas las gestionás aparte.`
                    : "";
                const ok = window.confirm(
                  `¿Cancelar ${label}?\n\nSale de la cartelera y no se puede deshacer.${extra}`,
                );
                if (!ok) e.preventDefault();
              }}
            >
              <input type="hidden" name="outingId" value={outingId} />
              <input type="hidden" name="to" value={a.to} />
              <button
                type="submit"
                disabled={pending}
                className={
                  "min-h-11 rounded-[10px] border-2 px-3.5 font-titulo text-[13px] tracking-wide disabled:opacity-55 " +
                  (danger
                    ? "border-rojo bg-white text-rojo-osc shadow-[-3px_3px_0_var(--color-rojo)]"
                    : "border-azul bg-white text-azul shadow-[-3px_3px_0_var(--color-azul)]")
                }
              >
                {a.label}
              </button>
            </form>
          );
        })}
      </div>
      {state.error ? (
        <p role="alert" className="rounded-lg bg-[#FBE0DC] px-3 py-2 text-[15px] text-rojo-osc">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}
