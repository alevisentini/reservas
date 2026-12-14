// Aviso por WhatsApp (P6): link a wa.me con un mensaje armado para el Chimi, y el código corto de
// la reserva que va en el mensaje (el admin lo busca en la bandeja). Lógica pura.
import { formatOutingDate } from "./format";

/** Código corto de una reserva: los primeros 8 caracteres del id, en mayúsculas ("1A2B3C4D"). */
export function bookingCode(bookingId: string): string {
  return bookingId.slice(0, 8).toUpperCase();
}

/**
 * Lo que escribe el admin en el buscador: el código (con o sin #, espacios o guiones) o el id
 * entero. Devuelve los 8 caracteres en minúsculas, como empieza el id, o null si no es un código.
 */
export function parseBookingCode(input: string): string | null {
  const clean = input.trim().replace(/^#/, "").replace(/[\s-]/g, "").toLowerCase();
  if (/^[0-9a-f]{32}$/.test(clean)) return clean.slice(0, 8);
  return /^[0-9a-f]{8}$/.test(clean) ? clean : null;
}

/** Link que abre WhatsApp con el texto escrito. Null si no hay un número válido (solo números). */
export function whatsappLink(phone: string, text: string): string | null {
  if (!/^\d{8,15}$/.test(phone)) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export type WhatsappBooking = {
  bookingId: string;
  contactName: string;
  people: number;
  outing: { title: string; startsAt: string };
};

/** Mensaje de quien reservó para el Chimi. Sin DNI, teléfonos ni otros datos sensibles. */
export function bookingWhatsappText(b: WhatsappBooking): string {
  const people = b.people === 1 ? "1 persona" : `${b.people} personas`;
  return (
    `¡Hola Chimi! Soy ${b.contactName}. Te escribo por mi reserva para ${b.outing.title}, ` +
    `${formatOutingDate(b.outing.startsAt)} (${people}). Código de reserva: ${bookingCode(b.bookingId)}.`
  );
}

/** Mensaje cuando no se encuentra la reserva (otro navegador): sin datos de la reserva. */
export const GENERIC_WHATSAPP_TEXT = "¡Hola Chimi! Tengo una consulta sobre mi reserva.";
