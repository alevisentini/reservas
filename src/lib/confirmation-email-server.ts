import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import {
  bookingLinkUrl,
  buildConfirmationEmail,
  mailConfig,
  parseClaim,
  type ConfirmationEmail,
  type MailConfig,
} from "./confirmation-email";
import { normalizeSiteUrl } from "./payment-preference";
import { createPublicClient } from "./supabase/public";
import { bookingCode } from "./whatsapp";

export type EmailOutcome =
  | "sent"
  | "failed"
  | "not_configured"
  | "already_sent"
  | "in_progress"
  | "not_confirmed"
  | "no_email"
  | "unknown_booking";

/**
 * Manda el mail de confirmación de una reserva, una sola vez (la base lo "toma" con
 * claim_confirmation_email). Nunca lanza: si algo falla, la confirmación de la reserva no se
 * frena y queda "no se pudo enviar" en la ficha, con el botón Reenviar.
 *
 * `client`: el del admin logueado (aprobar, reenviar). Sin él, el público con la clave de pagos
 * del servidor (aviso y vuelta de Mercado Pago).
 */
export async function sendConfirmationEmail(
  bookingId: string,
  opts: { client?: SupabaseClient; resend?: boolean } = {},
): Promise<EmailOutcome> {
  const code = bookingCode(bookingId);
  const config = mailConfig(process.env);
  const site = normalizeSiteUrl(process.env.SITE_URL);
  if (!config || !site) {
    console.warn(`Mail de confirmación de ${code} sin enviar: falta configurar el mail (ver Ajustes).`);
    return "not_configured";
  }

  const client = opts.client ?? createPublicClient();
  const key = process.env.PAYMENT_SYNC_KEY?.trim() || null;
  // Código nuevo para el link del mail. La base guarda solo su hash.
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");

  try {
    const { data, error } = await client.rpc("claim_confirmation_email", {
      p_key: key,
      p_booking_id: bookingId,
      p_link_token_hash: tokenHash,
      p_resend: opts.resend ?? false,
    });
    if (error) {
      console.error(`Mail de confirmación de ${code}: claim falló (${error.code})`);
      return "failed";
    }
    const claim = parseClaim(data);
    if (claim.result === "invalid") {
      console.error(`Mail de confirmación de ${code}: respuesta inesperada de la base`);
      return "failed";
    }
    if (claim.result !== "claimed") return claim.result;

    const mail = buildConfirmationEmail({
      bookingId,
      data: claim.data,
      link: bookingLinkUrl(site, bookingId, token),
      whatsapp: await loadWhatsapp(),
    });

    let sent = false;
    try {
      await deliver(config, mail);
      sent = true;
    } catch (e) {
      // Sin la dirección de quien reservó en el log: solo el código de la reserva.
      console.error(`Mail de confirmación de ${code} no salió:`, e instanceof Error ? e.message : "error");
    }

    const { error: finishError } = await client.rpc("finish_confirmation_email", {
      p_key: key,
      p_booking_id: bookingId,
      p_link_token_hash: tokenHash,
      p_sent: sent,
    });
    if (finishError) console.error(`Mail de confirmación de ${code}: finish falló (${finishError.code})`);
    return sent ? "sent" : "failed";
  } catch (e) {
    console.error(`Mail de confirmación de ${code}:`, e instanceof Error ? e.message : "error");
    return "failed";
  }
}

/** Manda un mail por SMTP (Gmail del Chimi; Mailpit en la PC). Lanza si no sale. */
export async function deliver(config: MailConfig, mail: ConfirmationEmail): Promise<void> {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    // 465: TLS desde el principio (Gmail). Otro puerto: STARTTLS si el servidor lo ofrece.
    secure: config.port === 465,
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  await transport.sendMail({
    from: config.from,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
}

/** WhatsApp del Chimi (Ajustes) para el link del mail. Vacío si no está o si falla. */
export async function loadWhatsapp(): Promise<string> {
  const { data } = await createPublicClient().from("app_config").select("whatsapp").eq("id", 1).maybeSingle();
  return typeof data?.whatsapp === "string" ? data.whatsapp : "";
}
