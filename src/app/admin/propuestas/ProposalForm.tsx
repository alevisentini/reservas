"use client";

import { useActionState } from "react";
import { PROPOSAL_LIMITS, type ProposalField, type ProposalInput } from "@/lib/proposals";
import {
  deleteProposal,
  saveProposal,
  type DeleteState,
  type ProposalFormState,
} from "./actions";

type FieldSpec = { name: ProposalField; label: string; hint?: string; rows?: number };

const FIELDS: FieldSpec[] = [
  { name: "title", label: "Título" },
  {
    name: "short_description",
    label: "Descripción corta",
    hint: "Aparece en la tarjeta de la cartelera.",
    rows: 2,
  },
  { name: "long_description", label: "Descripción larga", rows: 6 },
  { name: "meeting_point", label: "Punto de encuentro" },
  { name: "includes", label: "Qué incluye", rows: 3 },
  { name: "what_to_bring", label: "Qué llevar", rows: 3 },
  { name: "notes", label: "Observaciones", hint: "Por ejemplo: qué pasa si llueve.", rows: 3 },
  {
    name: "cancellation_policy",
    label: "Política de cancelación",
    hint: "La ve quien reserva y la acepta. Cada reserva guarda la que estaba al reservar: si la cambiás, las reservas hechas no cambian.",
    rows: 4,
  },
];

const REQUIRED: ProposalField[] = ["title", "cancellation_policy"];

const inputClass =
  "w-full rounded-[10px] border-2 border-linea bg-white px-3 py-2.5 text-base focus:border-celeste focus:outline-none aria-[invalid=true]:border-rojo";

export function ProposalForm({
  id,
  initial,
  initialManualFreeApproval,
}: {
  id: string | null;
  initial: ProposalInput;
  initialManualFreeApproval: boolean;
}) {
  const [state, action, pending] = useActionState<ProposalFormState, FormData>(saveProposal, {
    values: initial,
    manualFreeApproval: initialManualFreeApproval,
    errors: {},
    error: null,
    saved: false,
  });

  return (
    <form action={action} className="grid gap-4" noValidate>
      {id ? <input type="hidden" name="id" value={id} /> : null}

      {FIELDS.map((f) => {
        const error = state.errors[f.name];
        const describedBy = [f.hint ? `${f.name}-hint` : null, error ? `${f.name}-error` : null]
          .filter(Boolean)
          .join(" ");
        return (
          <div key={f.name} className="grid gap-1">
            <label htmlFor={f.name} className="text-[14px] font-semibold text-gris">
              {f.label}
              {REQUIRED.includes(f.name) ? <span className="text-rojo-osc"> *</span> : null}
            </label>
            {f.rows ? (
              <textarea
                id={f.name}
                name={f.name}
                rows={f.rows}
                required={REQUIRED.includes(f.name)}
                maxLength={PROPOSAL_LIMITS[f.name]}
                defaultValue={state.values[f.name]}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy || undefined}
                className={`${inputClass} resize-y`}
              />
            ) : (
              <input
                id={f.name}
                name={f.name}
                type="text"
                required={f.name === "title"}
                maxLength={PROPOSAL_LIMITS[f.name]}
                defaultValue={state.values[f.name]}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy || undefined}
                className={`${inputClass} min-h-11`}
              />
            )}
            {f.hint ? (
              <span id={`${f.name}-hint`} className="text-[14px] text-gris">
                {f.hint}
              </span>
            ) : null}
            {error ? (
              <span id={`${f.name}-error`} className="text-[14px] font-medium text-rojo-osc">
                {error}
              </span>
            ) : null}
          </div>
        );
      })}

      <div className="grid gap-1">
        <label className="flex min-h-11 items-start gap-3 text-[15px] font-semibold text-tinta">
          <input
            type="checkbox"
            name="manual_free_approval"
            defaultChecked={state.manualFreeApproval}
            aria-describedby="manual_free_approval-hint"
            className="mt-0.5 size-6 shrink-0 accent-rojo"
          />
          Aprobar las reservas sin cargo a mano
        </label>
        <span id="manual_free_approval-hint" className="text-[14px] text-gris">
          Si no la marcás, una reserva sin cargo se confirma sola al enviarla, si hay lugar. Marcala
          si querés revisar cada una (por ejemplo, para un cupo muy chico o una invitación especial).
        </span>
      </div>

      <div aria-live="polite">
        {state.error ? (
          <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
            {state.error}
          </p>
        ) : state.saved && !pending ? (
          <p className="rounded-xl bg-[#DDF1E5] px-4 py-3 text-[15px] text-ok">Cambios guardados.</p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="min-h-11 justify-self-start rounded-xl border-[2.5px] border-azul bg-rojo px-5 font-titulo text-[15px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] disabled:opacity-55"
      >
        {pending ? "Guardando…" : id ? "Guardar cambios" : "Crear propuesta"}
      </button>
    </form>
  );
}

export function DeleteProposal({ id, title }: { id: string; title: string }) {
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteProposal, {
    error: null,
  });
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`¿Borrar la propuesta "${title}"? No se puede deshacer.`)) {
          e.preventDefault();
        }
      }}
      className="grid gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 justify-self-start rounded-[10px] border-2 border-rojo bg-white px-4 font-titulo text-[14px] tracking-wide text-rojo-osc shadow-[-3px_3px_0_var(--color-rojo)] disabled:opacity-55"
      >
        Borrar propuesta
      </button>
      {state.error ? (
        <p role="alert" className="text-[15px] text-rojo-osc">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
