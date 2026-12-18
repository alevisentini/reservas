"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { bookingPath } from "@/lib/booking-cookie";
import {
  NAME_MAX,
  NOTES_MAX,
  bookingTotal,
  formatBirthDateInput,
  minorIndexes,
  type BookingDraft,
  type BookingFare,
  type GuardianChoice,
  type ParticipantDraft,
} from "@/lib/booking-form";
import { formatPrice } from "@/lib/format";
import { createBooking, type BookingState } from "./actions";

type Row = ParticipantDraft & { key: string };

const inputClass =
  "w-full min-h-11 rounded-[10px] border-2 border-linea bg-white px-3 py-2.5 text-base focus:border-celeste focus:outline-none aria-[invalid=true]:border-rojo";
const labelClass = "text-[14px] font-semibold text-gris";
const sectionTitle =
  "mb-3 flex items-center gap-2.5 font-titulo text-[14px] tracking-[0.06em] text-rojo after:h-0.5 after:flex-1 after:bg-linea";

export function BookingForm({
  outingId,
  fares,
  outingDate,
  maxParticipants,
  cancellationPolicy,
  manualFreeApproval,
}: {
  outingId: string;
  fares: BookingFare[];
  outingDate: string;
  maxParticipants: number;
  cancellationPolicy: string;
  /** Las reservas sin cargo esperan la aprobación del Chimi (si no, se confirman al enviarlas). */
  manualFreeApproval: boolean;
}) {
  const [state, formAction, pending] = useActionState<BookingState, FormData>(
    createBooking.bind(null, outingId),
    null,
  );

  // Reserva creada: ir a su página (una sola vez; Next conserva este componente oculto y al
  // volver atrás el efecto corre de nuevo).
  const router = useRouter();
  const navigatedTo = useRef<string | null>(null);
  useEffect(() => {
    if (state?.bookingId && navigatedTo.current !== state.bookingId) {
      navigatedTo.current = state.bookingId;
      router.push(bookingPath(state.bookingId));
    }
  }, [state, router]);
  // "Hacer otra reserva" descarta la ya enviada y vuelve a mostrar el formulario vacío.
  const [dismissed, setDismissed] = useState<string | null>(null);

  const nextKey = useRef(1);
  const newRow = (fareId: string): Row => ({
    key: `p${nextKey.current++}`,
    fareId,
    fullName: "",
    dni: "",
    birthDate: "",
    notes: "",
  });

  const [rows, setRows] = useState<Row[]>(() => [
    { key: "p0", fareId: fares[0]?.id ?? "", fullName: "", dni: "", birthDate: "", notes: "" },
  ]);
  const [contact, setContact] = useState({ name: "", phone: "", email: "" });
  const [guardianKey, setGuardianKey] = useState<string | null>(null); // key de una fila u "other"
  const [otherDni, setOtherDni] = useState("");
  const [consent, setConsent] = useState(false);

  // Los errores del servidor se ocultan a medida que se corrige cada campo.
  const [seenState, setSeenState] = useState(state);
  const [edited, setEdited] = useState<Set<string>>(new Set());
  if (state !== seenState) {
    setSeenState(state);
    setEdited(new Set());
  }
  const errorOf = (field: string) => (edited.has(field) ? undefined : state?.errors[field]);
  const touch = (field: string) => setEdited((s) => (s.has(field) ? s : new Set(s).add(field)));
  // Al sumar o sacar personas cambian los números de fila: los errores por persona ya no
  // corresponden a la fila que marcan, así que se ocultan todos.
  const touchParticipants = () =>
    setEdited((s) => {
      const next = new Set(s).add("participants");
      for (const key of Object.keys(state?.errors ?? {})) {
        if (key.startsWith("participants.")) next.add(key);
      }
      return next;
    });

  // Al volver con errores, llevar el foco al primer campo marcado.
  useEffect(() => {
    if (state?.errors && Object.keys(state.errors).length > 0) {
      document.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus();
    }
  }, [state]);

  const fareIndex = new Map(fares.map((f, i) => [f.id, i]));
  const fareById = new Map(fares.map((f) => [f.id, f]));
  const minors = new Set(minorIndexes(rows, outingDate));
  const adults = rows.flatMap((r, i) => (minors.has(i) ? [] : [{ row: r, index: i }]));
  const total = bookingTotal(rows, fares);
  const full = rows.length >= maxParticipants;

  const add = (fareId: string) => {
    if (full) return;
    setRows((rs) =>
      [...rs, newRow(fareId)].sort((a, b) => fareIndex.get(a.fareId)! - fareIndex.get(b.fareId)!),
    );
    touchParticipants();
  };
  const remove = (fareId: string) => {
    if (rows.length === 1) return;
    const last = rows.map((r) => r.fareId).lastIndexOf(fareId);
    if (last === -1) return;
    if (guardianKey === rows[last].key) setGuardianKey(null);
    setRows(rows.filter((_, i) => i !== last));
    touchParticipants();
  };
  const update = (index: number, field: keyof ParticipantDraft, value: string) => {
    setRows((rs) => rs.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
    touch(`participants.${index}.${field}`);
  };

  const guardianIndex = rows.findIndex((r) => r.key === guardianKey);
  const guardian: GuardianChoice =
    guardianKey === "other"
      ? { kind: "other", dni: otherDni }
      : guardianIndex >= 0
        ? { kind: "participant", index: guardianIndex }
        : { kind: "none" };

  const draft: BookingDraft = {
    contactName: contact.name,
    contactPhone: contact.phone,
    contactEmail: contact.email,
    participants: rows.map(({ fareId, fullName, dni, birthDate, notes }) => ({
      fareId,
      fullName,
      dni,
      birthDate,
      notes,
    })),
    guardian,
    consent,
  };

  // Ya enviada (se ve al volver atrás desde la reserva): no dejar mandarla de nuevo.
  if (state?.bookingId && dismissed !== state.bookingId) {
    const sentId = state.bookingId;
    const startOver = () => {
      setRows([newRow(fares[0]?.id ?? "")]);
      setContact({ name: "", phone: "", email: "" });
      setGuardianKey(null);
      setOtherDni("");
      setConsent(false);
      setDismissed(sentId);
    };
    return (
      <div className="grid gap-3 rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center">
        <p className="font-titulo text-lg text-azul">Ya enviaste esta reserva</p>
        <Link
          href={bookingPath(sentId)}
          className="mx-auto inline-flex min-h-11 items-center font-semibold text-azul underline"
        >
          Ver mi reserva
        </Link>
        <button
          type="button"
          onClick={startOver}
          className="mx-auto min-h-11 rounded-xl border-[2.5px] border-azul bg-white px-4 font-titulo text-[15px] text-azul"
        >
          Hacer otra reserva
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} noValidate className="grid gap-7">
      <input type="hidden" name="payload" value={JSON.stringify(draft)} />

      {/* 1. Cuántos van */}
      <section aria-labelledby="cuantos">
        <h2 id="cuantos" className={sectionTitle}>
          ¿Cuántos van?
        </h2>
        <ul className="overflow-hidden rounded-[14px] border-[2.5px] border-azul bg-white">
          {fares.map((fare, i) => {
            const count = rows.filter((r) => r.fareId === fare.id).length;
            return (
              <li
                key={fare.id}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${i > 0 ? "border-t-[1.5px] border-linea" : ""}`}
              >
                <span>
                  <span className="block font-semibold">{fare.name}</span>
                  <span className="font-titulo text-[15px] text-rojo tabular-nums">
                    {formatPrice(fare.price)}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  <StepButton
                    label={`Sacar una persona de ${fare.name}`}
                    disabled={count === 0 || rows.length === 1}
                    onClick={() => remove(fare.id)}
                  >
                    −
                  </StepButton>
                  <output
                    aria-label={`Personas con tarifa ${fare.name}`}
                    className="w-8 text-center font-titulo text-[18px] tabular-nums"
                  >
                    {count}
                  </output>
                  <StepButton
                    label={`Sumar una persona con tarifa ${fare.name}`}
                    disabled={full}
                    onClick={() => add(fare.id)}
                  >
                    +
                  </StepButton>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[14px] text-gris">
          {full
            ? maxParticipants === 1
              ? "Queda 1 lugar: no se pueden sumar más personas."
              : `Llegaste al máximo de ${maxParticipants} personas por reserva.`
            : `Podés reservar hasta ${maxParticipants === 1 ? "1 lugar" : `${maxParticipants} lugares`}.`}
        </p>
        <FieldError id="participants-error" message={errorOf("participants")} />
      </section>

      {/* 2. Participantes */}
      <section aria-labelledby="participantes">
        <h2 id="participantes" className={sectionTitle}>
          Quiénes van
        </h2>
        <ol className="grid gap-4">
          {rows.map((row, i) => {
            const id = (field: string) => `${row.key}-${field}`;
            const fare = fareById.get(row.fareId);
            return (
              <li key={row.key} className="grid gap-3 rounded-[14px] border-[1.5px] border-linea bg-white p-4">
                <p className="flex flex-wrap items-center gap-2 font-titulo text-[16px] text-azul">
                  Persona {i + 1}
                  <span className="font-body text-[15px] font-semibold text-gris">
                    · {fare?.name ?? "Sin tarifa"}
                  </span>
                  {minors.has(i) ? (
                    <span className="rounded-full bg-[#FFF0C2] px-2.5 py-0.5 font-body text-[14px] font-bold text-[#7A5300]">
                      Menor el día de la salida
                    </span>
                  ) : null}
                </p>
                <Field id={id("name")} label="Nombre y apellido" error={errorOf(`participants.${i}.fullName`)}>
                  {(props) => (
                    <input
                      {...props}
                      type="text"
                      autoComplete="off"
                      maxLength={NAME_MAX}
                      value={row.fullName}
                      onChange={(e) => update(i, "fullName", e.target.value)}
                    />
                  )}
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field id={id("dni")} label="DNI" error={errorOf(`participants.${i}.dni`)}>
                    {(props) => (
                      <input
                        {...props}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={12}
                        value={row.dni}
                        onChange={(e) => update(i, "dni", e.target.value)}
                      />
                    )}
                  </Field>
                  <Field
                    id={id("birth")}
                    label="Nacimiento"
                    hint="dd/mm/aaaa"
                    error={errorOf(`participants.${i}.birthDate`)}
                  >
                    {(props) => (
                      <input
                        {...props}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={10}
                        value={row.birthDate}
                        onChange={(e) => update(i, "birthDate", formatBirthDateInput(e.target.value))}
                      />
                    )}
                  </Field>
                </div>
                <Field
                  id={id("notes")}
                  label="Aclaraciones (opcional)"
                  hint="Alimentación, salud o movilidad: lo que nos sirva saber para cuidarte."
                  error={errorOf(`participants.${i}.notes`)}
                >
                  {(props) => (
                    <textarea
                      {...props}
                      rows={2}
                      maxLength={NOTES_MAX}
                      value={row.notes}
                      onChange={(e) => update(i, "notes", e.target.value)}
                      className={`${props.className} resize-y`}
                    />
                  )}
                </Field>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. Adulto responsable (solo con menores) */}
      {minors.size > 0 ? (
        <section aria-labelledby="responsable">
          <h2 id="responsable" className={sectionTitle}>
            Adulto responsable
          </h2>
          <fieldset
            aria-describedby={errorOf("guardian") ? "guardian-error" : undefined}
            className="grid gap-2 rounded-[14px] border-[1.5px] border-linea bg-white p-4"
          >
            <legend className="sr-only">Adulto responsable</legend>
            <p className="text-[15px]">
              Como va un menor, necesitamos el DNI de un adulto responsable. Puede ser alguien que va
              o alguien que no viaja.
            </p>
            {adults.map(({ row, index }) => (
              <label key={row.key} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name="guardian"
                  className="size-5 accent-azul"
                  checked={guardianKey === row.key}
                  data-invalid={errorOf("guardian") ? true : undefined}
                  onChange={() => {
                    setGuardianKey(row.key);
                    touch("guardian");
                  }}
                />
                <span>{row.fullName.trim() || `Persona ${index + 1}`}</span>
              </label>
            ))}
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="guardian"
                className="size-5 accent-azul"
                checked={guardianKey === "other"}
                data-invalid={errorOf("guardian") ? true : undefined}
                onChange={() => {
                  setGuardianKey("other");
                  touch("guardian");
                }}
              />
              <span>Otro adulto que no viaja</span>
            </label>
            {guardianKey === "other" ? (
              <Field id="guardian-dni" label="DNI del adulto responsable">
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={12}
                    value={otherDni}
                    onChange={(e) => {
                      setOtherDni(e.target.value);
                      touch("guardian");
                    }}
                  />
                )}
              </Field>
            ) : null}
            <FieldError id="guardian-error" message={errorOf("guardian")} />
          </fieldset>
        </section>
      ) : null}

      {/* 4. Contacto */}
      <section aria-labelledby="contacto">
        <h2 id="contacto" className={sectionTitle}>
          Tus datos de contacto
        </h2>
        <div className="grid gap-3">
          <Field id="contact-name" label="Nombre y apellido" error={errorOf("contactName")}>
            {(props) => (
              <input
                {...props}
                type="text"
                autoComplete="name"
                maxLength={NAME_MAX}
                value={contact.name}
                onChange={(e) => {
                  setContact((c) => ({ ...c, name: e.target.value }));
                  touch("contactName");
                }}
              />
            )}
          </Field>
          <Field
            id="contact-phone"
            label="WhatsApp"
            hint="Con código de área. Por acá te escribe el Chimi si hace falta."
            error={errorOf("contactPhone")}
          >
            {(props) => (
              <input
                {...props}
                type="tel"
                autoComplete="tel"
                maxLength={25}
                value={contact.phone}
                onChange={(e) => {
                  setContact((c) => ({ ...c, phone: e.target.value }));
                  touch("contactPhone");
                }}
              />
            )}
          </Field>
          <Field
            id="contact-email"
            label="Email"
            hint="Te mandamos la confirmación de la reserva y, si se cancela la salida, el aviso."
            error={errorOf("contactEmail")}
          >
            {(props) => (
              <input
                {...props}
                type="email"
                autoComplete="email"
                maxLength={254}
                value={contact.email}
                onChange={(e) => {
                  setContact((c) => ({ ...c, email: e.target.value }));
                  touch("contactEmail");
                }}
              />
            )}
          </Field>
        </div>
      </section>

      {/* 5. Total, privacidad y envío */}
      <section aria-labelledby="resumen" className="grid gap-3">
        <h2 id="resumen" className={sectionTitle}>
          Resumen
        </h2>
        <div className="flex items-baseline justify-between gap-3 rounded-[14px] border-[2.5px] border-azul bg-white px-4 py-3">
          <span>
            {rows.length === 1 ? "1 persona" : `${rows.length} personas`}
          </span>
          <span className="font-titulo text-[20px] text-rojo tabular-nums">
            {total === 0 ? "Sin cargo" : `Total ${formatPrice(total)}`}
          </span>
        </div>
        <p className="rounded-xl bg-[#E2EEFA] px-4 py-3 text-[15px] text-azul">
          {total === 0
            ? manualFreeApproval
              ? "Esta reserva no se paga. Tu lugar queda confirmado cuando el Chimi apruebe tu inscripción."
              : "Esta reserva no se paga. Tu lugar queda confirmado al enviarla."
            : "Después de enviar la reserva pagás con Mercado Pago. Tu lugar queda confirmado cuando se acredite tu pago."}
        </p>

        {cancellationPolicy ? (
          <section
            aria-labelledby="cancellation-policy"
            className="rounded-[14px] border-[1.5px] border-linea bg-white px-4 py-3 text-[15px]"
          >
            <h3 id="cancellation-policy" className="mb-1 font-semibold text-azul">
              Política de cancelación
            </h3>
            <p className="whitespace-pre-line">{cancellationPolicy}</p>
          </section>
        ) : null}
        <PrivacyNotice />
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-5 flex-none accent-azul"
            checked={consent}
            aria-invalid={errorOf("consent") ? true : undefined}
            aria-describedby={errorOf("consent") ? "consent-error" : undefined}
            onChange={(e) => {
              setConsent(e.target.checked);
              touch("consent");
            }}
          />
          <span className="text-[15px]">
            Leí cómo se usan los datos y la política de cancelación, y acepto que los datos se usen
            para esta reserva, incluidas las aclaraciones de salud.
          </span>
        </label>
        <FieldError id="consent-error" message={errorOf("consent")} />

        <div aria-live="polite">
          {state?.formError ? (
            <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
              {state.formError}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={pending}
          className="ml-1 min-h-12 w-[calc(100%-4px)] rounded-xl border-[2.5px] border-azul bg-rojo px-5 font-titulo text-[16px] tracking-wide text-crema shadow-[-4px_4px_0_var(--color-azul)] active:translate-x-[-2px] active:translate-y-[2px] active:shadow-[-2px_2px_0_var(--color-azul)] disabled:opacity-55"
        >
          {pending ? "Enviando…" : "Enviar reserva"}
        </button>
      </section>
    </form>
  );
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-11 place-items-center rounded-full border-[2.5px] border-azul bg-white font-titulo text-[22px] leading-none text-azul disabled:border-linea disabled:text-linea"
    >
      {children}
    </button>
  );
}

type FieldProps = {
  id: string;
  className: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
};

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: (props: FieldProps) => React.ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <div className="grid content-start gap-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {children({
        id,
        className: inputClass,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy || undefined,
      })}
      {hint ? (
        <span id={`${id}-hint`} className="text-[14px] text-gris">
          {hint}
        </span>
      ) : null}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <span id={id} className="text-[14px] font-medium text-rojo-osc">
      {message}
    </span>
  );
}

/** Aviso de privacidad (Ley 25.326), revisado con el Chimi el 15/12/2026. */
function PrivacyNotice() {
  return (
    <details className="rounded-[14px] border-[1.5px] border-linea bg-white px-4 py-3 text-[15px]">
      <summary className="min-h-11 cursor-pointer content-center font-semibold text-azul">
        Cómo usamos tus datos
      </summary>
      <div className="grid gap-2 pt-1 pb-1">
        <p>
          Los datos de esta reserva (nombres, DNI, fechas de nacimiento, teléfono, email y
          aclaraciones) los usa El Chimi Santafesino solo para gestionar tu reserva y la salida:
          confirmar los lugares, armar la lista de asistentes y contactarte si hace falta.
        </p>
        <p>
          Las aclaraciones de salud son datos sensibles: son opcionales y las pedimos solo para
          cuidarte durante la salida. Nada de esto se publica ni se comparte con terceros, y solo lo
          ve el Chimi. Los datos quedan guardados en los servicios que usa la app para funcionar (la
          base de datos y el alojamiento de la página), que no los usan para otra cosa.
        </p>
        <p>
          Guardamos los datos de tus reservas para llevar el registro de las salidas, salvo que nos
          pidas borrarlos. Los mails de la reserva (la confirmación y, si se cancela la salida, el
          aviso) te llegan desde la cuenta de Gmail del Chimi.
        </p>
        <p>
          El pago lo hacés en Mercado Pago, que trata tus datos de pago según sus propias políticas. A
          Mercado Pago le pasamos solo el número de reserva, la salida y el total; nosotros nunca vemos
          ni guardamos datos de tarjetas.
        </p>
        <p>
          Podés pedir ver, corregir o borrar tus datos escribiéndonos por WhatsApp. La Agencia de
          Acceso a la Información Pública, órgano de control de la Ley 25.326, atiende las denuncias y
          reclamos sobre el uso de datos personales.
        </p>
      </div>
    </details>
  );
}
