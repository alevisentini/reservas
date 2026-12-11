"use client";

import { useActionState } from "react";
import { PAYMENT_LINK_MINUTES } from "@/lib/payment-preference";
import { payBooking, type PayState } from "./actions";

/** Botón "Pagar con Mercado Pago". El servidor revisa todo de nuevo antes de mandar a pagar. */
export function PayButton({ bookingId, total }: { bookingId: string; total: string }) {
  const [state, formAction, pending] = useActionState<PayState>(payBooking.bind(null, bookingId), null);

  return (
    <form action={formAction} className="grid gap-2">
      <button
        type="submit"
        disabled={pending}
        className="ml-1 min-h-12 w-[calc(100%-4px)] rounded-xl border-[2.5px] border-azul bg-rojo px-5 font-titulo text-[16px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] active:translate-x-[-2px] active:translate-y-[2px] active:shadow-[-2px_2px_0_var(--color-azul)] disabled:opacity-55"
      >
        {pending ? "Abriendo Mercado Pago…" : `Pagar ${total} con Mercado Pago`}
      </button>
      {state?.error ? (
        <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
          {state.error}
        </p>
      ) : null}
      <p className="text-[14px] text-gris">
        Pagás en Mercado Pago (no se aceptan pagos en efectivo) y volvés a esta página. El link de pago
        dura {PAYMENT_LINK_MINUTES} minutos; si vence, generás otro desde acá.
      </p>
    </form>
  );
}
