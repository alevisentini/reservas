// Mailpit de Supabase local: los mails que manda la app en la PC (ver .env.example).
// API: https://mailpit.axllent.org/docs/api-v1/
const MAILPIT = "http://127.0.0.1:54324/api/v1";

export type MailpitMessage = { ID: string; Subject: string; To: { Address: string }[] };

/** Dirección única por test: así cada test busca solo sus mails. */
export const testEmail = (what: string) => `e2e-${what}-${crypto.randomUUID().slice(0, 8)}@example.test`;

/** Mensajes recibidos por esa dirección, del más nuevo al más viejo. */
export async function messagesTo(address: string): Promise<MailpitMessage[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  if (!res.ok) throw new Error(`Mailpit respondió ${res.status}. ¿Está levantado Supabase local?`);
  const body = (await res.json()) as { messages: MailpitMessage[] };
  return body.messages;
}

/** Texto plano de un mensaje. */
export async function messageText(id: string): Promise<string> {
  const res = await fetch(`${MAILPIT}/message/${id}`);
  if (!res.ok) throw new Error(`Mailpit respondió ${res.status}`);
  return ((await res.json()) as { Text: string }).Text;
}

/** El link "Ver mi reserva" del mail. */
export function bookingLinkIn(text: string): string {
  const link = text.match(/Ver tu reserva: (\S+)/)?.[1];
  if (!link) throw new Error("El mail no trae el link a la reserva");
  return link;
}
