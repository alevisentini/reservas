// Ayudas para los tests del formulario de reserva (P3): completar campos y leer lo que quedó en la base.
import { expect, type Page } from "@playwright/test";
import { E2E_PREFIX, service } from "./env";

export type Person = { name: string; dni: string; birth: string; notes?: string };

/** Persona adulta con nombre y DNI únicos (el nombre lleva el prefijo E2E). */
let seq = 0;
export function adult(extra: Partial<Person> = {}): Person {
  seq++;
  return {
    name: `Ana Prueba ${seq}`,
    dni: String(30_000_000 + Math.floor(Math.random() * 9_000_000)),
    birth: "10/03/1985",
    ...extra,
  };
}

/** Nombre de contacto único, para encontrar la reserva en la base. */
export const contactName = () => `${E2E_PREFIX}Contacto ${crypto.randomUUID().slice(0, 8)}`;

export const peopleSection = (page: Page) => page.getByRole("region", { name: "Quiénes van" });
export const person = (page: Page, index: number) => peopleSection(page).getByRole("listitem").nth(index);
export const contactSection = (page: Page) => page.getByRole("region", { name: "Tus datos de contacto" });
export const guardianSection = (page: Page) => page.getByRole("region", { name: "Adulto responsable" });

export async function fillPerson(page: Page, index: number, p: Person): Promise<void> {
  const block = person(page, index);
  await block.getByLabel("Nombre y apellido").fill(p.name);
  await block.getByLabel("DNI").fill(p.dni);
  await block.getByLabel("Nacimiento").fill(p.birth);
  if (p.notes) await block.getByLabel("Aclaraciones (opcional)").fill(p.notes);
}

export async function fillContact(
  page: Page,
  c: { name: string; phone?: string; email?: string },
): Promise<void> {
  const section = contactSection(page);
  await section.getByLabel("Nombre y apellido").fill(c.name);
  await section.getByLabel("WhatsApp").fill(c.phone ?? "342 512-3456");
  // Obligatorio: por defecto, una dirección de prueba (en la PC los mails van a Mailpit).
  await section.getByLabel("Email").fill(c.email ?? "e2e-reserva@example.test");
}

export const plus = (page: Page, fare: string) =>
  page.getByRole("button", { name: `Sumar una persona con tarifa ${fare}` });
export const minus = (page: Page, fare: string) =>
  page.getByRole("button", { name: `Sacar una persona de ${fare}` });
export const countOf = (page: Page, fare: string) => page.getByLabel(`Personas con tarifa ${fare}`);

export const acceptPrivacy = (page: Page) =>
  page.getByRole("checkbox", { name: /Leí cómo se usan los datos/ }).check();

export const submit = (page: Page) => page.getByRole("button", { name: "Enviar reserva" }).click();

/**
 * Después de enviar bien: la página de la reserva recibida. Devuelve su id. Una reserva sin
 * cargo que se confirmó sola ya muestra "Tu reserva" (como cualquier confirmada).
 */
export async function expectBookingCreated(page: Page, heading = "Recibimos tu reserva"): Promise<string> {
  await expect(page).toHaveURL(/\/reserva\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
  return page.url().split("/").pop()!;
}

/** Deja en el navegador la cookie de una reserva, como si se hubiera hecho desde ahí. */
export async function giveBookingCookie(page: Page, bookingId: string, token: string): Promise<void> {
  await page.context().addCookies([
    {
      name: "chimi_reserva",
      value: token,
      domain: "localhost",
      path: `/reserva/${bookingId}`,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

export type StoredBooking = {
  id: string;
  outing_id: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string | null;
  status: string;
  total_amount: number;
  guardian_dni: string | null;
  participants: { full_name: string; dni: string; fare_id: string; birth_date: string; notes: string }[];
};

export async function bookingById(id: string): Promise<StoredBooking> {
  const { data, error } = await service()
    .from("bookings")
    .select(
      "id, outing_id, contact_name, contact_phone, contact_email, status, total_amount, guardian_dni, participants(full_name, dni, fare_id, birth_date, notes, created_at)",
    )
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as unknown as StoredBooking;
}

/** Reservas de una salida (para verificar que un envío fallido no creó nada). */
export async function bookingsCount(outingId: string, contact?: string): Promise<number> {
  let q = service().from("bookings").select("id", { count: "exact", head: true }).eq("outing_id", outingId);
  if (contact) q = q.eq("contact_name", contact);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

/** AAAA-MM-DD → dd/mm/aaaa (como lo escribe la gente). */
export const toArgDate = (isoDate: string) => {
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
};

/** Suma días a una fecha AAAA-MM-DD. */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Misma fecha, `years` años antes (no usar con un 29/02). */
export function yearsBefore(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.split("-");
  return `${Number(y) - years}-${m}-${d}`;
}
