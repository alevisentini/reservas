"use client";

import { useActionState, useId, useMemo, useState } from "react";
import { formatOutingDate } from "@/lib/format";
import {
  endOfMonth,
  generateDates,
  MAX_DUPLICATES,
  WEEKDAY_LABELS,
  weekdayOf,
} from "@/lib/outing-dates";
import { toArgentinaInstant } from "@/lib/outing-form";
import { duplicateOuting, type DuplicateOutingState } from "./actions";

const inputClass =
  "min-h-11 w-full rounded-[10px] border-2 border-linea bg-white px-3 py-2 text-base focus:border-celeste focus:outline-none";
const labelClass = "text-[14px] font-semibold text-gris";

type Mode = "one" | "many";
type Candidate = { date: string; label: string; past: boolean; taken: boolean };

export function DuplicateOuting({
  outingId,
  sourceDate,
  sourceTime,
  today,
  now,
  taken,
}: {
  outingId: string;
  /** Fecha y hora de la salida original (Argentina). */
  sourceDate: string;
  sourceTime: string;
  /** Fecha de hoy en Argentina y el instante actual, calculados en el servidor. */
  today: string;
  now: number;
  /** Instantes (ms) de las salidas no canceladas de la misma propuesta. */
  taken: number[];
}) {
  const [state, action, pending] = useActionState<DuplicateOutingState, FormData>(
    duplicateOuting,
    { error: null },
  );
  const id = useId();
  const [mode, setMode] = useState<Mode>("one");
  const [time, setTime] = useState(sourceTime);
  const [oneDate, setOneDate] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => endOfMonth(today) ?? today);
  const [weekdays, setWeekdays] = useState<number[]>(() => {
    const d = weekdayOf(sourceDate);
    return d === null ? [] : [d];
  });
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());

  // Las fechas destildadas valen para la lista que se estaba viendo: al cambiar de modo o
  // de rango se vuelve a empezar, así una fecha no queda destildada sin que se vea por qué.
  const [listKey, setListKey] = useState("");
  const currentKey = `${mode}|${oneDate}|${from}|${to}|${weekdays.join(",")}`;
  if (currentKey !== listKey) {
    setListKey(currentKey);
    if (skipped.size) setSkipped(new Set());
  }

  const takenSet = useMemo(() => new Set(taken), [taken]);

  const generated = useMemo(
    () => (mode === "many" ? generateDates({ from, to, weekdays }) : null),
    [mode, from, to, weekdays],
  );

  const candidates: Candidate[] = useMemo(() => {
    const dates = mode === "one" ? (oneDate ? [oneDate] : []) : generated?.ok ? generated.dates : [];
    return dates.flatMap((date) => {
      const instant = toArgentinaInstant(date, time);
      if (!instant) return [];
      const ms = new Date(instant).getTime();
      return [{ date, label: formatOutingDate(instant), past: ms <= now, taken: takenSet.has(ms) }];
    });
  }, [mode, oneDate, generated, time, now, takenSet]);

  const chosen = candidates.filter((c) => !c.past && !skipped.has(c.date));
  const tooMany = chosen.length > MAX_DUPLICATES;

  const toggleWeekday = (d: number) =>
    setWeekdays((ws) => (ws.includes(d) ? ws.filter((x) => x !== d) : [...ws, d].sort()));
  const toggleSkip = (date: string) =>
    setSkipped((s) => {
      const next = new Set(s);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });

  const tab = (m: Mode, text: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => setMode(m)}
      className="min-h-11 flex-1 rounded-[10px] border-2 border-azul px-3 font-titulo text-[14px] tracking-wide aria-pressed:bg-azul aria-pressed:text-crema aria-[pressed=false]:bg-white aria-[pressed=false]:text-azul"
    >
      {text}
    </button>
  );

  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="outingId" value={outingId} />
      <input type="hidden" name="time" value={time} />
      <input type="hidden" name="dates" value={JSON.stringify(chosen.map((c) => c.date))} />

      <p className="text-[15px] text-tinta">
        Las copias nacen <strong>en borrador</strong>, con el mismo cupo y las mismas tarifas, y sin
        reservas. Después las publicás.
      </p>

      <div className="flex gap-2" role="group" aria-label="Cuántas fechas">
        {tab("one", "Una fecha")}
        {tab("many", "Varias fechas")}
      </div>

      {mode === "one" ? (
        <div className="grid gap-1">
          <label htmlFor={`${id}-one`} className={labelClass}>
            Fecha nueva
          </label>
          <input
            id={`${id}-one`}
            type="date"
            min={today}
            value={oneDate}
            onChange={(e) => setOneDate(e.target.value)}
            className={inputClass}
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <label htmlFor={`${id}-from`} className={labelClass}>
                Desde
              </label>
              <input
                id={`${id}-from`}
                type="date"
                min={today}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="grid gap-1">
              <label htmlFor={`${id}-to`} className={labelClass}>
                Hasta
              </label>
              <input
                id={`${id}-to`}
                type="date"
                min={from || today}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <fieldset className="grid gap-1">
            <legend className={`${labelClass} mb-1`}>Días de la semana</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_LABELS.map((label, d) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={weekdays.includes(d)}
                  onClick={() => toggleWeekday(d)}
                  className="min-h-11 min-w-11 rounded-[10px] border-2 border-azul px-2 text-[14px] font-semibold aria-pressed:bg-azul aria-pressed:text-crema aria-[pressed=false]:bg-white aria-[pressed=false]:text-azul"
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        </>
      )}

      <div className="grid gap-1">
        <label htmlFor={`${id}-time`} className={labelClass}>
          Hora
        </label>
        <input
          id={`${id}-time`}
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          className={`${inputClass} max-w-40`}
        />
        <span className="text-[14px] text-gris">Hora de Argentina.</span>
      </div>

      {mode === "many" && generated && !generated.ok ? (
        <p className="text-[14px] font-medium text-rojo-osc">{generated.error}</p>
      ) : null}

      {candidates.length > 0 ? (
        <fieldset className="grid gap-1.5">
          <legend className={`${labelClass} mb-1`}>
            {mode === "many" ? "Fechas que se van a crear (destildá las que no van)" : "Se va a crear"}
          </legend>
          <ul className="grid gap-1.5">
            {candidates.map((c) => (
              <li key={c.date}>
                <label className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] border-2 border-linea bg-white px-3 py-1.5">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-azul"
                    checked={!c.past && !skipped.has(c.date)}
                    disabled={c.past}
                    onChange={() => toggleSkip(c.date)}
                  />
                  <span className={c.past ? "text-gris line-through" : "font-semibold text-azul"}>
                    {c.label}
                  </span>
                  {c.past ? <span className="text-[14px] text-gris">ya pasó</span> : null}
                  {c.taken && !c.past ? (
                    <span className="rounded-full bg-[#FFF0C2] px-2.5 py-0.5 text-[14px] font-semibold text-[#7A5300]">
                      Ya hay una salida ese día y hora
                    </span>
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}

      {tooMany ? (
        <p className="text-[14px] font-medium text-rojo-osc">
          Son {chosen.length} fechas: podés crear hasta {MAX_DUPLICATES} por vez.
        </p>
      ) : null}

      <div aria-live="polite">
        {state.error ? (
          <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
            {state.error}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={pending || chosen.length === 0 || tooMany || !time}
        className="min-h-11 justify-self-start rounded-xl border-[2.5px] border-azul bg-rojo px-5 font-titulo text-[15px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] disabled:opacity-55"
      >
        {pending
          ? "Creando…"
          : chosen.length === 1
            ? "Crear 1 salida"
            : `Crear ${chosen.length} salidas`}
      </button>
    </form>
  );
}
