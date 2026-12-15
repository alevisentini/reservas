// Validación de los textos de una propuesta. Lógica pura: la usa la Server Action y se testea aparte.
// Los límites coinciden con los CHECK de la tabla proposals (char_length cuenta caracteres, no bytes).

export const PROPOSAL_LIMITS = {
  title: 120,
  short_description: 300,
  long_description: 5000,
  meeting_point: 300,
  includes: 1000,
  what_to_bring: 1000,
  notes: 2000,
  cancellation_policy: 2000,
} as const;

/** Texto con el que arranca una propuesta nueva (y el que quedó en las existentes). */
export const DEFAULT_CANCELLATION_POLICY =
  "Si cancelás hasta 24 horas antes de la salida, te devolvemos el 100 %. Después, no hay devolución. Para cancelar, escribile al Chimi por WhatsApp con tu código de reserva.";

export type ProposalField = keyof typeof PROPOSAL_LIMITS;
export type ProposalInput = Record<ProposalField, string>;
export type ProposalErrors = Partial<Record<ProposalField, string>>;

export const PROPOSAL_FIELDS = Object.keys(PROPOSAL_LIMITS) as ProposalField[];

/** Campos de una sola línea: los saltos de línea se reemplazan por espacios. */
const SINGLE_LINE: ProposalField[] = ["title", "meeting_point"];

// Caracteres de control salvo salto de línea y tabulación.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function clean(value: unknown, singleLine: boolean): string {
  if (typeof value !== "string") return "";
  let s = value.replace(/\r\n?/g, "\n").replace(CONTROL, "");
  if (singleLine) s = s.replace(/\s*\n\s*/g, " ");
  return s.trim();
}

const charCount = (s: string) => [...s].length;

export function parseProposal(
  get: (field: ProposalField) => unknown,
): { ok: true; data: ProposalInput } | { ok: false; errors: ProposalErrors; values: ProposalInput } {
  const values = Object.fromEntries(
    PROPOSAL_FIELDS.map((f) => [f, clean(get(f), SINGLE_LINE.includes(f))]),
  ) as ProposalInput;

  const errors: ProposalErrors = {};
  if (values.title === "") errors.title = "Poné un título.";
  if (values.cancellation_policy === "") {
    errors.cancellation_policy = "Escribí la política de cancelación.";
  }
  for (const f of PROPOSAL_FIELDS) {
    const max = PROPOSAL_LIMITS[f];
    if (!errors[f] && charCount(values[f]) > max) {
      errors[f] = `Máximo ${max.toLocaleString("es-AR")} caracteres.`;
    }
  }

  return Object.keys(errors).length ? { ok: false, errors, values } : { ok: true, data: values };
}
