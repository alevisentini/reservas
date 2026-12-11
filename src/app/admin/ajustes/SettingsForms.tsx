"use client";

import { useActionState } from "react";
import { whatsappWarning, type ContactFields } from "@/lib/settings";
import { saveContact, setBookingsOpen, type ContactState, type SwitchState } from "./actions";

const inputClass =
  "w-full min-h-11 rounded-[10px] border-2 border-linea bg-white px-3 py-2.5 text-base focus:border-celeste focus:outline-none aria-[invalid=true]:border-rojo";

/** Interruptor de reservas. Al cerrar, o al abrir sin Mercado Pago listo, pide confirmación. */
export function BookingsSwitch({ open, paymentsReady }: { open: boolean; paymentsReady: boolean }) {
  const [state, action, pending] = useActionState<SwitchState, FormData>(setBookingsOpen, { error: null });

  return (
    <form
      action={action}
      className="grid gap-2"
      onSubmit={(e) => {
        const message = open
          ? "¿Cerrar las reservas?\n\nNadie va a poder reservar ni pagar las reservas pendientes hasta que las vuelvas a abrir."
          : paymentsReady
            ? null
            : "Mercado Pago todavía no está configurado: las reservas con costo no se van a poder pagar.\n\n¿Abrir las reservas igual?";
        if (message && !window.confirm(message)) e.preventDefault();
      }}
    >
      <input type="hidden" name="open" value={open ? "false" : "true"} />
      <button
        type="submit"
        disabled={pending}
        className={
          "min-h-11 justify-self-start rounded-[10px] border-2 bg-white px-3.5 font-titulo text-[14px] tracking-wide disabled:opacity-55 " +
          (open
            ? "border-rojo text-rojo-osc shadow-[-3px_3px_0_var(--color-rojo)]"
            : "border-azul text-azul shadow-[-3px_3px_0_var(--color-azul)]")
        }
      >
        {open ? "Cerrar reservas" : "Abrir reservas"}
      </button>
      {state.error ? (
        <p role="alert" className="rounded-lg bg-[#FBE0DC] px-3 py-2 text-[15px] text-rojo-osc">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

const FIELDS: { name: keyof ContactFields; label: string; hint: string; inputMode?: "tel" }[] = [
  {
    name: "whatsapp",
    label: "WhatsApp",
    hint: "Con código de país y de área, sin el 15: 549 + área + número. Lo usa el botón de aviso por WhatsApp.",
    inputMode: "tel",
  },
  {
    name: "instagram",
    label: "Instagram",
    hint: "El usuario (con o sin @) o el link del perfil. Aparece en la portada cuando no hay salidas.",
  },
];

export function ContactForm({ initial }: { initial: ContactFields }) {
  const [state, action, pending] = useActionState<ContactState, FormData>(saveContact, {
    values: initial,
    errors: {},
    error: null,
    saved: false,
  });
  const warning = state.saved ? whatsappWarning(state.values.whatsapp) : whatsappWarning(initial.whatsapp);

  return (
    <form action={action} className="grid gap-4" noValidate>
      {FIELDS.map((f) => {
        const error = state.errors[f.name];
        return (
          <div key={f.name} className="grid gap-1">
            <label htmlFor={f.name} className="text-[14px] font-semibold text-gris">
              {f.label}
            </label>
            <input
              id={f.name}
              name={f.name}
              type="text"
              inputMode={f.inputMode}
              autoComplete="off"
              maxLength={200}
              defaultValue={state.values[f.name]}
              // Al guardar, el valor normalizado reemplaza lo escrito.
              key={state.saved ? `saved-${state.values[f.name]}` : f.name}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${f.name}-hint${error ? ` ${f.name}-error` : ""}`}
              className={inputClass}
            />
            <span id={`${f.name}-hint`} className="text-[14px] text-gris">
              {f.hint}
            </span>
            {error ? (
              <span id={`${f.name}-error`} className="text-[14px] font-medium text-rojo-osc">
                {error}
              </span>
            ) : null}
          </div>
        );
      })}

      <div aria-live="polite" className="grid gap-2">
        {state.error ? (
          <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
            {state.error}
          </p>
        ) : state.saved && !pending ? (
          <p className="rounded-xl bg-[#DDF1E5] px-4 py-3 text-[15px] text-ok">Cambios guardados.</p>
        ) : null}
        {warning ? (
          <p className="rounded-xl bg-[#FFF0C2] px-4 py-3 text-[15px] text-[#5C3E00]">{warning}</p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="min-h-11 justify-self-start rounded-xl border-[2.5px] border-azul bg-rojo px-5 font-titulo text-[15px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] disabled:opacity-55"
      >
        {pending ? "Guardando…" : "Guardar contacto"}
      </button>
    </form>
  );
}
