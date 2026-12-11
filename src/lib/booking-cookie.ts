/**
 * Cookie con el código secreto de una reserva. httpOnly y limitada a /reserva/<id>: solo viaja
 * a las páginas de esa reserva, no queda en la URL ni en el historial y no se filtra al compartir.
 */
export const BOOKING_COOKIE = "chimi_reserva";
export const BOOKING_COOKIE_DAYS = 60;

export const bookingPath = (bookingId: string) => `/reserva/${bookingId}`;
