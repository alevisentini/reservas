// Mail de confirmación de la reserva: configuración, lectura de lo que devuelve
// claim_confirmation_email y armado del mail. Lógica pura (el envío está en
// confirmation-email-server.ts).
import { formatOutingDate, formatPrice } from "./format";
import { normalizeSiteUrl } from "./payment-preference";
import { bookingCode, whatsappLink } from "./whatsapp";

// ---------------------------------------------------------------------------
// Configuración (variables de entorno del servidor)
// ---------------------------------------------------------------------------

export type MailConfig = {
  host: string;
  port: number;
  /** Vacíos: servidor sin usuario (Mailpit, en la PC). */
  user: string;
  password: string;
  /** Remitente tal como va en el mail: "El Chimi Santafesino <elchimi@gmail.com>". */
  from: string;
};

const EMAIL_RE = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;

/** Lee SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD y MAIL_FROM. null si falta algo. */
export function mailConfig(env: Record<string, string | undefined>): MailConfig | null {
  const host = env.SMTP_HOST?.trim() ?? "";
  const port = Number(env.SMTP_PORT?.trim());
  const user = env.SMTP_USER?.trim() ?? "";
  // Google muestra la contraseña de aplicación en grupos de 4 con espacios: se aceptan.
  const password = (env.SMTP_PASSWORD ?? "").replace(/\s+/g, "");
  const from = env.MAIL_FROM?.trim() ?? "";
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (Boolean(user) !== Boolean(password)) return null;
  if (!mailFromAddress(from)) return null;
  return { host, port, user, password, from };
}

/** La dirección de MAIL_FROM ("Nombre <dir@x.com>" o "dir@x.com"), o null si no es válida. */
export function mailFromAddress(from: string): string | null {
  const m = from.match(/^(?:[^<>]*<([^<>]+)>|([^<>\s]+))$/);
  const address = (m?.[1] ?? m?.[2] ?? "").trim();
  return EMAIL_RE.test(address) ? address : null;
}

/** Qué falta para mandar los mails. Solo nombres de variables, nunca sus valores. */
export function mailSetupMissing(env: Record<string, string | undefined>): string[] {
  const missing: string[] = [];
  if (!env.SMTP_HOST?.trim()) missing.push("SMTP_HOST");
  const port = Number(env.SMTP_PORT?.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) missing.push("SMTP_PORT");
  const user = env.SMTP_USER?.trim();
  const password = env.SMTP_PASSWORD?.trim();
  if (user && !password) missing.push("SMTP_PASSWORD");
  if (password && !user) missing.push("SMTP_USER");
  if (!mailFromAddress(env.MAIL_FROM?.trim() ?? "")) missing.push("MAIL_FROM");
  if (!normalizeSiteUrl(env.SITE_URL)) missing.push("SITE_URL");
  return missing;
}

// ---------------------------------------------------------------------------
// Lo que devuelve claim_confirmation_email
// ---------------------------------------------------------------------------

export type ConfirmationData = {
  email: string;
  contactName: string;
  totalAmount: number;
  startsAt: string;
  title: string;
  meetingPoint: string;
  /** Política de cancelación de la reserva ("" si es anterior a la política). */
  cancellationPolicy: string;
  people: number;
};

export type ClaimResult =
  | { result: "claimed"; data: ConfirmationData }
  | { result: "already_sent" | "in_progress" | "not_confirmed" | "no_email" | "unknown_booking" | "invalid" };

const OTHER_RESULTS = ["already_sent", "in_progress", "not_confirmed", "no_email", "unknown_booking"] as const;

export function parseClaim(raw: unknown): ClaimResult {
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
    typeof r.total_amount !== "number" ||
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
      totalAmount: r.total_amount,
      startsAt: r.starts_at,
      title: r.title,
      meetingPoint: typeof r.meeting_point === "string" ? r.meeting_point : "",
      cancellationPolicy: typeof r.cancellation_policy === "string" ? r.cancellation_policy : "",
      people,
    },
  };
}

// ---------------------------------------------------------------------------
// Estado del mail en la ficha del panel
// ---------------------------------------------------------------------------

export type EmailRecord = { status: "sending" | "sent" | "failed"; sentAt: string | null; updatedAt: string } | null;

/**
 * Qué dice la ficha sobre el mail y qué botón ofrece (null: ninguno). `now` en milisegundos:
 * un "enviando" de hace más de 2 minutos quedó trabado (igual que en la base) y se puede reenviar.
 */
export function confirmationEmailView(
  b: { status: string; contactEmail: string | null; email: EmailRecord },
  now: number,
): { text: string; tone: "ok" | "wait" | "bad" | "muted"; button: "Enviar mail" | "Reenviar mail" | null } | null {
  const { email } = b;
  if (!b.contactEmail) {
    return b.status === "confirmed" ? { text: "No dejó email: no recibe mail de confirmación.", tone: "muted", button: null } : null;
  }
  const canSend = b.status === "confirmed";
  if (!email) {
    return canSend
      ? { text: "El mail de confirmación no se mandó.", tone: "bad", button: "Enviar mail" }
      : null;
  }
  if (email.status === "sent") {
    return {
      text: `Mail de confirmación enviado el ${formatOutingDate(email.sentAt ?? email.updatedAt)}.`,
      tone: "ok",
      button: canSend ? "Reenviar mail" : null,
    };
  }
  if (email.status === "sending" && now - Date.parse(email.updatedAt) < 2 * 60 * 1000) {
    return { text: "El mail de confirmación se está mandando.", tone: "wait", button: null };
  }
  return {
    text: "No se pudo mandar el mail de confirmación.",
    tone: "bad",
    button: canSend ? "Reenviar mail" : null,
  };
}

// ---------------------------------------------------------------------------
// El mail
// ---------------------------------------------------------------------------

/** Link "Ver mi reserva": abre la reserva en cualquier navegador (deja la cookie y redirige). */
export function bookingLinkUrl(siteUrl: string, bookingId: string, token: string): string {
  return `${siteUrl}/reserva/${bookingId}/abrir?codigo=${token}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Saca saltos de línea: el asunto va en una cabecera del mail. */
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

export type ConfirmationEmail = { to: string; subject: string; text: string; html: string };

/**
 * Mail para quien reservó. Lleva salida, fecha, punto de encuentro, personas, total, código y el
 * link a la reserva. Nunca DNI, teléfonos, fechas de nacimiento ni aclaraciones.
 * Los textos vienen del admin y de quien reservó: en el HTML van escapados.
 */
export function buildConfirmationEmail(opts: {
  bookingId: string;
  data: ConfirmationData;
  link: string;
  whatsapp: string;
}): ConfirmationEmail {
  const { bookingId, data, link } = opts;
  const code = bookingCode(bookingId);
  const date = formatOutingDate(data.startsAt);
  const people = data.people === 1 ? "1 persona" : `${data.people} personas`;
  const total = data.totalAmount === 0 ? "Sin cargo" : formatPrice(data.totalAmount);
  const firstName = oneLine(data.contactName).split(" ")[0] || oneLine(data.contactName);
  const wa = whatsappLink(
    opts.whatsapp,
    `¡Hola Chimi! Te escribo por mi reserva para ${oneLine(data.title)}, ${date}. Código de reserva: ${code}.`,
  );

  const policy = data.cancellationPolicy.replace(/\r\n?/g, "\n").trim();

  const subject = oneLine(`Reserva confirmada: ${data.title}, ${date}`);

  const rows: [string, string][] = [
    ["Salida", oneLine(data.title)],
    ["Cuándo", `${date} (hora de Argentina)`],
    ...(data.meetingPoint.trim() ? [["Dónde nos vemos", data.meetingPoint.trim()] as [string, string]] : []),
    ["Personas", people],
    // "Total", no "Total pagado": el admin también puede aprobar una pendiente sin pago.
    ["Total", total],
    ["Código de reserva", code],
  ];

  const text = [
    `¡Hola, ${firstName}!`,
    "",
    "Tu reserva está confirmada. Te esperamos.",
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Ver tu reserva: ${link}`,
    "",
    ...(policy ? ["Política de cancelación:", policy, ""] : []),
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
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.2;color:#1A1F7A">Tu reserva está confirmada</h1>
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
<p style="margin:24px 0">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#C8281C;color:#FCEFDD;text-decoration:none;font-weight:700;border-radius:10px;border:2px solid #1A1F7A">Ver mi reserva</a>
</p>
${
    policy
      ? `<h2 style="margin:0 0 4px;font-size:16px;color:#1A1F7A">Política de cancelación</h2>
<p style="margin:0 0 16px;font-size:15px;line-height:1.4">${escapeHtml(policy).replace(/\n/g, "<br>")}</p>
`
      : ""
  }<p style="margin:0 0 8px;font-size:15px;color:#1B1A33">${
    wa
      ? `¿Dudas? <a href="${escapeHtml(wa)}" style="color:#1A1F7A">Escribile al Chimi por WhatsApp</a>.`
      : "¿Dudas? Escribile al Chimi por WhatsApp."
  }</p>
<p style="margin:24px 0 0;font-size:14px;color:#5E5C73">El Chimi Santafesino · CHIMITUR</p>
</div>
</body>
</html>`;

  return { to: data.email, subject, text, html };
}
