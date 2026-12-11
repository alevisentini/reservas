// Ajustes del sitio (fase 4, paso 6): datos de contacto de app_config y si los pagos están listos.
import { normalizePhone } from "./booking-form";
import { normalizeSiteUrl } from "./payment-preference";

export type ContactFields = { whatsapp: string; instagram: string };
export type ContactErrors = Partial<Record<keyof ContactFields, string>>;

/**
 * Usuario de Instagram: acepta "elchimi", "@elchimi" o el link del perfil. Instagram admite
 * letras, números, punto y guion bajo, hasta 30. "" si está vacío; null si no es válido.
 */
export function normalizeInstagram(value: string): string | null {
  let v = value.trim();
  if (!v) return "";
  const url = v.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i);
  if (url) v = url[1];
  v = v.replace(/^@/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(v) ? v : null;
}

/** Valida y normaliza el formulario de contacto. WhatsApp: solo números con código de país. */
export function validateContact(input: ContactFields):
  | { ok: true; value: ContactFields }
  | { ok: false; errors: ContactErrors } {
  const errors: ContactErrors = {};
  const rawPhone = input.whatsapp.trim();
  const whatsapp = rawPhone ? normalizePhone(rawPhone) : "";
  if (whatsapp === null) {
    errors.whatsapp = "Escribí el número con código de país y de área, solo números (p. ej. 5493425123456).";
  }
  const instagram = normalizeInstagram(input.instagram);
  if (instagram === null) {
    errors.instagram = "Escribí el usuario de Instagram (letras, números, punto o guion bajo; hasta 30).";
  }
  if (whatsapp === null || instagram === null) return { ok: false, errors };
  return { ok: true, value: { whatsapp, instagram } };
}

/** Aviso si el número no parece argentino con código de país (no bloquea: puede ser otro país). */
export function whatsappWarning(whatsapp: string): string | null {
  if (!whatsapp || whatsapp.startsWith("54")) return null;
  return "El número no empieza con 54 (Argentina). Para WhatsApp va con código de país: 549 + área + número.";
}

/** Qué falta para cobrar con Mercado Pago. Solo nombres de variables, nunca sus valores. */
export function paymentSetupMissing(env: Record<string, string | undefined>): string[] {
  const missing: string[] = [];
  if (!env.MP_ACCESS_TOKEN?.trim()) missing.push("MP_ACCESS_TOKEN");
  if (!env.MP_WEBHOOK_SECRET?.trim()) missing.push("MP_WEBHOOK_SECRET");
  if (!env.PAYMENT_SYNC_KEY?.trim()) missing.push("PAYMENT_SYNC_KEY");
  const site = normalizeSiteUrl(env.SITE_URL);
  if (!site || !site.startsWith("https://")) missing.push("SITE_URL (con https)");
  return missing;
}
