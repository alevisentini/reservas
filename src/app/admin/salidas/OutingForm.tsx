"use client";

import { useActionState, useId, useRef, useState } from "react";
import { formatPrice } from "@/lib/format";
import { MAX_FARES, parsePrice } from "@/lib/outing-form";
import { deleteOuting, saveOuting, type DeleteOutingState, type OutingFormState } from "./actions";
import type { FareRow } from "./fare-rows";

type Row = FareRow & { key: string; originalPrice?: string };
type RowError = { name?: string; price?: string };

const inputClass =
  "min-h-11 w-full rounded-[10px] border-2 border-linea bg-white px-3 py-2 text-base focus:border-celeste focus:outline-none aria-[invalid=true]:border-rojo";
const labelClass = "text-[14px] font-semibold text-gris";
const smallBtn =
  "min-h-11 min-w-11 rounded-[10px] border-2 border-azul bg-white px-2.5 font-titulo text-[14px] text-azul disabled:opacity-40";

/**
 * Claves estables entre servidor y navegador: las tarifas guardadas usan su id; las nuevas,
 * un contador propio del componente (no uno global, que en el servidor sigue contando entre pedidos).
 */
const toRows = (fares: FareRow[]): Row[] =>
  fares.map((f, i) => ({
    ...f,
    key: f.id ?? `i${i}`,
    originalPrice: f.id ? f.price : undefined,
  }));

export function OutingForm({
  outingId,
  proposalId,
  initial,
  confirmed,
}: {
  outingId: string | null;
  proposalId: string;
  initial: { date: string; time: string; capacity: string; fares: FareRow[] };
  confirmed: number;
}) {
  const [state, action, pending] = useActionState<OutingFormState, FormData>(saveOuting, {
    errors: {},
    error: null,
    saved: false,
    fares: null,
    needsReload: false,
  });
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [capacity, setCapacity] = useState(initial.capacity);
  const [rows, setRows] = useState<Row[]>(() => toRows(initial.fares));
  const newKey = useRef(0);
  // Errores de cada tarifa por su clave: si después se mueve o quita una fila, siguen en la suya.
  const [rowErrors, setRowErrors] = useState<Record<string, RowError>>({});

  // Al guardar, las tarifas nuevas reciben id en la base: el formulario se pone al día.
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    if (state.fares) setRows(toRows(state.fares));
    const byIndex = state.errors.fareRows ?? {};
    setRowErrors(
      Object.fromEntries(
        Object.entries(byIndex).flatMap(([i, e]) => (rows[Number(i)] ? [[rows[Number(i)].key, e]] : [])),
      ),
    );
  }

  const id = useId();
  const errors = state.errors;
  const dateChanged = date !== initial.date || time !== initial.time;
  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const next = [...rs];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  const faresJson = JSON.stringify(
    rows.map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name, price: r.price })),
  );

  return (
    <form action={action} className="grid gap-5" noValidate>
      {outingId ? <input type="hidden" name="outingId" value={outingId} /> : null}
      <input type="hidden" name="proposalId" value={proposalId} />
      <input type="hidden" name="fares" value={faresJson} />

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1">
          <label htmlFor={`${id}-date`} className={labelClass}>
            Fecha <span className="text-rojo-osc">*</span>
          </label>
          <input
            id={`${id}-date`}
            name="date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-invalid={errors.date ? true : undefined}
            className={inputClass}
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor={`${id}-time`} className={labelClass}>
            Hora <span className="text-rojo-osc">*</span>
          </label>
          <input
            id={`${id}-time`}
            name="time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            aria-invalid={errors.time ? true : undefined}
            className={inputClass}
          />
        </div>
        <p className="col-span-2 text-[14px] text-gris">Hora de Argentina.</p>
        {outingId && confirmed > 0 && dateChanged ? (
          <p className="col-span-2 rounded-lg bg-[#FFF0C2] px-3 py-2 text-[14px] text-[#7A5300]">
            Hay {confirmed} {confirmed === 1 ? "lugar confirmado" : "lugares confirmados"}: si cambiás
            la fecha o la hora, avisales. El cambio queda registrado.
          </p>
        ) : null}
        {errors.date || errors.time ? (
          <p className="col-span-2 text-[14px] font-medium text-rojo-osc">{errors.date ?? errors.time}</p>
        ) : null}
      </div>

      <div className="grid gap-1">
        <label htmlFor={`${id}-capacity`} className={labelClass}>
          Cupo <span className="text-rojo-osc">*</span>
        </label>
        <input
          id={`${id}-capacity`}
          name="capacity"
          type="number"
          inputMode="numeric"
          min={Math.max(1, confirmed)}
          max={10000}
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
          aria-invalid={errors.capacity ? true : undefined}
          className={`${inputClass} max-w-40`}
        />
        {outingId ? (
          <span className="text-[14px] text-gris">
            {confirmed === 0
              ? "Todavía no hay lugares confirmados."
              : `Hay ${confirmed} ${confirmed === 1 ? "lugar confirmado" : "lugares confirmados"}: el cupo no puede ser menor.`}
          </span>
        ) : null}
        {errors.capacity ? (
          <span className="text-[14px] font-medium text-rojo-osc">{errors.capacity}</span>
        ) : null}
      </div>

      <fieldset className="grid gap-3">
        <legend className="mb-1 font-titulo text-lg text-azul">Tarifas</legend>
        <p className="text-[14px] text-gris">
          Se pagan por participante. Con precio 0, la tarifa es gratuita.
        </p>

        {rows.map((r, i) => {
          const rowErr = rowErrors[r.key];
          const price = parsePrice(r.price);
          const priceChanged =
            r.originalPrice !== undefined && price !== parsePrice(r.originalPrice);
          return (
            <div key={r.key} className="grid gap-2 rounded-[14px] border-2 border-linea bg-white p-3">
              <div className="grid grid-cols-[1fr_8.5rem] gap-2">
                <div className="grid gap-1">
                  <label htmlFor={`${id}-fn-${r.key}`} className={labelClass}>
                    Nombre
                  </label>
                  <input
                    id={`${id}-fn-${r.key}`}
                    type="text"
                    maxLength={60}
                    placeholder="Adulto"
                    value={r.name}
                    onChange={(e) => update(r.key, { name: e.target.value })}
                    aria-invalid={rowErr?.name ? true : undefined}
                    className={inputClass}
                  />
                </div>
                <div className="grid gap-1">
                  <label htmlFor={`${id}-fp-${r.key}`} className={labelClass}>
                    Precio ($)
                  </label>
                  <input
                    id={`${id}-fp-${r.key}`}
                    type="text"
                    inputMode="numeric"
                    placeholder="7.000"
                    value={r.price}
                    onChange={(e) => update(r.key, { price: e.target.value })}
                    aria-invalid={rowErr?.price ? true : undefined}
                    className={inputClass}
                  />
                </div>
              </div>
              {price !== null ? (
                <span className="text-[14px] text-tinta">Se muestra: {formatPrice(price)}</span>
              ) : null}
              {rowErr?.name || rowErr?.price ? (
                <span className="text-[14px] font-medium text-rojo-osc">
                  {[rowErr.name, rowErr.price].filter(Boolean).join(" ")}
                </span>
              ) : null}
              {r.used > 0 ? (
                <span className="rounded-lg bg-[#FFF0C2] px-3 py-2 text-[14px] text-[#7A5300]">
                  Ya la {r.used === 1 ? "eligió 1 participante" : `eligieron ${r.used} participantes`}:
                  no se puede quitar.
                  {priceChanged ? " Cambiar el precio no modifica lo que ya reservaron." : ""}
                </span>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={smallBtn}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  aria-label={`Subir la tarifa ${r.name || i + 1}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className={smallBtn}
                  disabled={i === rows.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Bajar la tarifa ${r.name || i + 1}`}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="min-h-11 rounded-[10px] border-2 border-rojo bg-white px-2.5 font-titulo text-[14px] text-rojo-osc disabled:opacity-40"
                  disabled={r.used > 0}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  Quitar
                </button>
              </div>
            </div>
          );
        })}

        {rows.length === 0 ? (
          <p className="rounded-lg bg-[#FFF0C2] px-3 py-2 text-[14px] text-[#7A5300]">
            Sin tarifas, la salida no se puede publicar.
          </p>
        ) : null}
        {errors.fares ? (
          <p className="text-[14px] font-medium text-rojo-osc">{errors.fares}</p>
        ) : null}

        {rows.length < MAX_FARES ? (
          <button
            type="button"
            onClick={() =>
              setRows((rs) => [
                ...rs,
                { key: `n${newKey.current++}`, name: "", price: "", used: 0 },
              ])
            }
            className="min-h-11 justify-self-start rounded-xl border-[2.5px] border-dashed border-azul bg-white px-4 font-titulo text-[14px] text-azul"
          >
            + Agregar tarifa
          </button>
        ) : null}
      </fieldset>

      <div aria-live="polite">
        {state.error ? (
          <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
            {state.error}
          </p>
        ) : state.saved && !pending && !state.needsReload ? (
          <p className="rounded-xl bg-[#DDF1E5] px-4 py-3 text-[15px] text-ok">Cambios guardados.</p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={pending || state.needsReload}
        className="min-h-11 justify-self-start rounded-xl border-[2.5px] border-azul bg-rojo px-5 font-titulo text-[15px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] disabled:opacity-55"
      >
        {pending ? "Guardando…" : outingId ? "Guardar cambios" : "Crear salida"}
      </button>
    </form>
  );
}

export function DeleteOuting({ outingId, label }: { outingId: string; label: string }) {
  const [state, action, pending] = useActionState<DeleteOutingState, FormData>(deleteOuting, {
    error: null,
  });
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`¿Borrar la salida ${label}? No se puede deshacer.`)) e.preventDefault();
      }}
      className="grid gap-2"
    >
      <input type="hidden" name="outingId" value={outingId} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 justify-self-start rounded-[10px] border-2 border-rojo bg-white px-4 font-titulo text-[14px] tracking-wide text-rojo-osc shadow-[-3px_3px_0_var(--color-rojo)] disabled:opacity-55"
      >
        Borrar salida
      </button>
      {state.error ? (
        <p role="alert" className="text-[15px] text-rojo-osc">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
