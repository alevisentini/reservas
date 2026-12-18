// Aviso por mail cuando el admin cancela una salida (ESPECIFICACION 6 quater): motivo, lectura de
// lo que devuelve claim_cancellation_email, estado en la ficha y armado del mail. Lógica pura
// (el envío está en cancellation-email-server.ts).
import { escapeHtml, type ConfirmationEmail, type EmailRecord } from "./confirmation-email";
import { formatOutingDate } from "./format";
import { bookingCode, whatsappLink } from "./whatsapp";

export const CANCELLATION_REASON_MAX = 300;

/** Motivo de la cancelación: opcional, en una línea, hasta 300 caracteres. */
export function parseCancellationReason(
  raw: unknown,
): { ok: true; reason: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, reason: null };
  if (typeof raw !== "string") return { ok: false, error: "Pedido inválido. Recargá la página y probá de nuevo." };
  const reason = raw.replace(/\s+/g, " ").trim();
  if (reason === "") return { ok: true, reason: null };
  if (reason.length > CANCELLATION_REASON_MAX) {
    return { ok: false, error: `El motivo puede tener hasta ${CANCELLATION_REASON_MAX} caracteres.` };
  }
  return { ok: true, reason };
}

const reservas = (n: number) => (n === 1 ? "1 reserva" : `${n} reservas`);

/**
 * Qué le dice el panel al admin después de cancelar la salida. `ok: false` si algún aviso no
 * salió (se muestra como alerta). `result` null: no se pudieron leer las reservas.
 */
export function cancelOutcomeMessage(
  result: { total: number; sent: number; failed: number; notConfigured: boolean } | null,
  started: boolean,
): { ok: boolean; text: string } {
  if (started) return { ok: true, text: "Salida cancelada. Como ya empezó, no se mandaron avisos." };
  if (!result) {
    return {
      ok: false,
      text: "Salida cancelada, pero no pudimos leer sus reservas para avisarles. Mandá los avisos desde la ficha de cada reserva.",
    };
  }
  if (result.total === 0) return { ok: true, text: "Salida cancelada. No había reservas con email para avisar." };
  if (result.notConfigured) {
    return { ok: false, text: "Salida cancelada. Los avisos no salieron: falta configurar el mail (ver Ajustes)." };
  }
  if (result.sent === result.total) {
    return { ok: true, text: `Salida cancelada. Avisamos por mail a ${reservas(result.total)}.` };
  }
  return {
    ok: false,
    text: `Salida cancelada. Avisamos por mail a ${result.sent} de ${reservas(result.total)}: los que no salieron, reenvialos desde la ficha de cada reserva.`,
  };
}

// ---------------------------------------------------------------------------
// Lo que devuelve claim_cancellation_email
// ---------------------------------------------------------------------------

export type CancellationData = {
  email: string;
  contactName: string;
  startsAt: string;
  title: string;
  /** Motivo que escribió el admin ("" si no escribió). */
  reason: string;
  people: number;
  /** Tiene un pago aprobado: el Chimi le devuelve el dinero. */
  paid: boolean;
};

const OTHER_RESULTS = [
  "already_sent",
  "in_progress",
  "outing_not_cancelled",
  "not_active",
  "no_email",
  "unknown_booking",
] as const;

export type CancellationClaim =
  | { result: "claimed"; data: CancellationData }
  | { result: (typeof OTHER_RESULTS)[number] | "invalid" };

const EMAIL_RE = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;

export function parseCancellationClaim(raw: unknown): CancellationClaim {
  if (typeof raw !== "object" || raw === null) return { result: "invalid" };
  const r = raw as Record<string, unknown>;
  const other = OTHER_RESULTS.find((v) => v === r.result);
  if (other) return { result: other };
  if (r.result !== "claimed") return { result: "invalid" };
  const people = Number(r.people);
  if (
    typeof r.email !== "string" ||
    !EMAIL_RE.test(r.email) ||
    typeof r.contact_name !== "string" ||
    typeof r.starts_at !== "string" ||
    Number.isNaN(Date.parse(r.starts_at)) ||
    typeof r.title !== "string" ||
    !Number.isInteger(people) ||
    people < 1
  ) {
    return { result: "invalid" };
  }
  return {
    result: "claimed",
    data: {
      email: r.email,
      contactName: r.contact_name,
      startsAt: r.starts_at,
      title: r.title,
      reason: typeof r.reason === "string" ? r.reason.trim() : "",
      people,
      paid: r.paid === true,
    },
  };
}

// ---------------------------------------------------------------------------
// Estado del aviso en la ficha del panel
// ---------------------------------------------------------------------------

/**
 * Qué dice la ficha sobre el aviso de cancelación y qué botón ofrece (null: ninguno).
 * Solo para reservas de una salida cancelada. Sin registro, ofrece mandarlo si la reserva está
 * activa, tiene email y la salida no había empezado. `now` en milisegundos.
 */
export function cancellationEmailView(
  b: {
    status: string;
    contactEmail: string | null;
    outingCancelled: boolean;
    outingStartsAt: string;
    email: EmailRecord;
  },
  now: number,
): { text: string; tone: "ok" | "wait" | "bad" | "muted"; button: "Enviar aviso" | "Reenviar aviso" | null } | null {
  if (!b.outingCancelled) return null;
  const { email } = b;
  if (!email) {
    const active = b.status === "pending" || b.status === "confirmed";
    if (!active || Date.parse(b.outingStartsAt) <= now) return null;
    if (!b.contactEmail) {
      return { text: "No dejó email: no recibe el aviso de la cancelación.", tone: "muted", button: null };
    }
    return { text: "El aviso de la cancelación no se mandó.", tone: "bad", button: "Enviar aviso" };
  }
  if (email.status === "sent") {
    return {
      text: `Aviso de la cancelación enviado el ${formatOutingDate(email.sentAt ?? email.updatedAt)}.`,
      tone: "ok",
      button: b.contactEmail ? "Reenviar aviso" : null,
    };
  }
  if (email.status === "sending" && now - Date.parse(email.updatedAt) < 2 * 60 * 1000) {
    return { text: "El aviso de la cancelación se está mandando.", tone: "wait", button: null };
  }
  return {
    text: "No se pudo mandar el aviso de la cancelación.",
    tone: "bad",
    button: b.contactEmail ? "Reenviar aviso" : null,
  };
}

// ---------------------------------------------------------------------------
// El mail
// ---------------------------------------------------------------------------

/** Saca saltos de línea: el asunto va en una cabecera del mail. */
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

/**
 * Mail para quien reservó: la salida que se canceló, el motivo, qué pasa con la plata, el código
 * y el link a la reserva. Nunca DNI, teléfonos, fechas de nacimiento ni aclaraciones.
 * Los textos vienen del admin y de quien reservó: en el HTML van escapados.
 */
export function buildCancellationEmail(opts: {
  bookingId: string;
  data: CancellationData;
  link: string;
  whatsapp: string;
}): ConfirmationEmail {
  const { bookingId, data, link } = opts;
  const code = bookingCode(bookingId);
  const date = formatOutingDate(data.startsAt);
  const title = oneLine(data.title);
  const reason = oneLine(data.reason);
  const people = data.people === 1 ? "1 persona" : `${data.people} personas`;
  const firstName = oneLine(data.contactName).split(" ")[0] || oneLine(data.contactName);
  const wa = whatsappLink(
    opts.whatsapp,
    `¡Hola Chimi! Te escribo por mi reserva para ${title}, ${date}, que se canceló. Código de reserva: ${code}.`,
  );

  const subject = `Se canceló la salida: ${title}, ${date}`;
  const intro = `Te escribimos porque el Chimi canceló la salida ${title} del ${date}.`;
  const money = data.paid
    ? "Como ya pagaste, el Chimi te devuelve el dinero por Mercado Pago."
    : "No tenés que pagar nada.";

  const rows: [string, string][] = [
    ["Salida", title],
    ["Era el", `${date} (hora de Argentina)`],
    ...(reason ? [["Motivo", reason] as [string, string]] : []),
    ["Personas", people],
    ["Código de reserva", code],
  ];

  const text = [
    `¡Hola, ${firstName}!`,
    "",
    intro,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    money,
    "",
    `Ver tu reserva: ${link}`,
    "",
    wa ? `¿Dudas? Escribile al Chimi por WhatsApp: ${wa}` : "¿Dudas? Escribile al Chimi por WhatsApp.",
    "",
    "El Chimi Santafesino · CHIMITUR",
  ].join("\n");

  const cell = "padding:6px 0;vertical-align:top;font-size:15px;line-height:1.4";
  const html = `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:0;background:#FFF8EE;font-family:Rubik,Arial,Helvetica,sans-serif;color:#1B1A33">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<p style="margin:0 0 4px;font-size:22px;font-weight:700;color:#C8281C">¡Hola, ${escapeHtml(firstName)}!</p>
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;color:#1A1F7A">Se canceló la salida</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.4">${escapeHtml(intro)}</p>
<table role="presentation" style="width:100%;border-collapse:collapse;background:#FFFFFF;border:2px solid #1A1F7A;border-radius:12px">
<tr><td style="padding:12px 16px">
<table role="presentation" style="width:100%;border-collapse:collapse">
${rows
  .map(
    ([k, v]) =>
      `<tr><td style="${cell};color:#5E5C73;width:40%">${escapeHtml(k)}</td><td style="${cell};font-weight:600">${escapeHtml(v)}</td></tr>`,
  )
  .join("\n")}
</table>
</td></tr>
</table>
<p style="margin:16px 0 0;font-size:15px;line-height:1.4;font-weight:600">${escapeHtml(money)}</p>
<p style="margin:24px 0">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#C8281C;color:#FCEFDD;text-decoration:none;font-weight:700;border-radius:10px;border:2px solid #1A1F7A">Ver mi reserva</a>
</p>
<p style="margin:0 0 8px;font-size:15px;color:#1B1A33">${
    wa
      ? `¿Dudas? <a href="${escapeHtml(wa)}" style="color:#1A1F7A">Escribile al Chimi por WhatsApp</a>.`
      : "¿Dudas? Escribile al Chimi por WhatsApp."
  }</p>
<p style="margin:24px 0 0;font-size:14px;color:#5E5C73">El Chimi Santafesino · CHIMITUR</p>
</div>
</body>
</html>`;

  return { to: data.email, subject: oneLine(subject), text, html };
}
