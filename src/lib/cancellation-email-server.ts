import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildCancellationEmail, parseCancellationClaim } from "./cancellation-email";
import { bookingLinkUrl, mailConfig } from "./confirmation-email";
import { deliver, loadWhatsapp } from "./confirmation-email-server";
import { normalizeSiteUrl } from "./payment-preference";
import { bookingCode } from "./whatsapp";

export type CancellationOutcome =
  | "sent"
  | "failed"
  | "not_configured"
  | "already_sent"
  | "in_progress"
  | "outing_not_cancelled"
  | "not_active"
  | "no_email"
  | "unknown_booking";

/**
 * Manda el aviso de cancelación de la salida a una reserva, una sola vez (la base lo "toma" con
 * claim_cancellation_email). `client`: el del admin logueado. Nunca lanza.
 */
export async function sendCancellationEmail(
  client: SupabaseClient,
  bookingId: string,
  opts: { resend?: boolean; whatsapp?: string } = {},
): Promise<CancellationOutcome> {
  const code = bookingCode(bookingId);
  const config = mailConfig(process.env);
  const site = normalizeSiteUrl(process.env.SITE_URL);
  if (!config || !site) {
    console.warn(`Aviso de cancelación de ${code} sin enviar: falta configurar el mail (ver Ajustes).`);
    return "not_configured";
  }

  // Código nuevo para el link del mail. La base guarda solo su hash.
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");

  try {
    const { data, error } = await client.rpc("claim_cancellation_email", {
      p_booking_id: bookingId,
      p_link_token_hash: tokenHash,
      p_resend: opts.resend ?? false,
    });
    if (error) {
      console.error(`Aviso de cancelación de ${code}: claim falló (${error.code})`);
      return "failed";
    }
    const claim = parseCancellationClaim(data);
    if (claim.result === "invalid") {
      console.error(`Aviso de cancelación de ${code}: respuesta inesperada de la base`);
      return "failed";
    }
    if (claim.result !== "claimed") return claim.result;

    const mail = buildCancellationEmail({
      bookingId,
      data: claim.data,
      link: bookingLinkUrl(site, bookingId, token),
      whatsapp: opts.whatsapp ?? (await loadWhatsapp()),
    });

    let sent = false;
    try {
      await deliver(config, mail);
      sent = true;
    } catch (e) {
      // Sin la dirección de quien reservó en el log: solo el código de la reserva.
      console.error(`Aviso de cancelación de ${code} no salió:`, e instanceof Error ? e.message : "error");
    }

    const { error: finishError } = await client.rpc("finish_cancellation_email", {
      p_booking_id: bookingId,
      p_link_token_hash: tokenHash,
      p_sent: sent,
    });
    if (finishError) console.error(`Aviso de cancelación de ${code}: finish falló (${finishError.code})`);
    return sent ? "sent" : "failed";
  } catch (e) {
    console.error(`Aviso de cancelación de ${code}:`, e instanceof Error ? e.message : "error");
    return "failed";
  }
}

export type NotifyResult = {
  /** Reservas activas con email (a las que había que avisar). */
  total: number;
  sent: number;
  failed: number;
  notConfigured: boolean;
};

/**
 * Avisa a las reservas pendientes y confirmadas con email de una salida recién cancelada.
 * De a una (el Gmail del Chimi no es para mandar en masa). null si no se pudieron leer las reservas.
 */
export async function notifyOutingCancelled(client: SupabaseClient, outingId: string): Promise<NotifyResult | null> {
  const { data, error } = await client
    .from("bookings")
    .select("id")
    .eq("outing_id", outingId)
    .in("status", ["pending", "confirmed"])
    .not("contact_email", "is", null)
    .order("created_at");
  if (error || !data) return null;

  const result: NotifyResult = { total: data.length, sent: 0, failed: 0, notConfigured: false };
  if (data.length === 0) return result;
  if (!mailConfig(process.env) || !normalizeSiteUrl(process.env.SITE_URL)) {
    return { ...result, notConfigured: true };
  }

  const whatsapp = await loadWhatsapp();
  for (const { id } of data as { id: string }[]) {
    const outcome = await sendCancellationEmail(client, id, { whatsapp });
    if (outcome === "sent" || outcome === "already_sent") result.sent++;
    else if (outcome === "failed" || outcome === "not_configured") result.failed++;
  }
  return result;
}
