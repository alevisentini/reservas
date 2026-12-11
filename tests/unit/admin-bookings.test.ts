import { describe, expect, it } from "vitest";
import { buildInbox, classify, bookingTodo, type InboxBooking } from "../../src/lib/admin-bookings";

const NOW = new Date("2026-12-11T13:00:00Z");
const FUTURE = "2027-01-10T21:00:00Z";
const PAST = "2026-12-01T21:00:00Z";

let seq = 0;
const booking = (extra: Partial<InboxBooking> = {}): InboxBooking => ({
  id: `b${++seq}`,
  status: "pending",
  totalAmount: 7000,
  createdAt: `2026-12-0${(seq % 9) + 1}T10:00:00Z`,
  contactName: "Ana",
  people: 1,
  outing: { id: "o1", startsAt: FUTURE, status: "published", title: "Paseo" },
  payments: [],
  ...extra,
});
const paid = (status = "approved", amount = 7000) => ({ status, amount, currency: "ARS" });

describe("bookingTodo", () => {
  it("sin pagos aprobados no hay nada que hacer", () => {
    expect(bookingTodo(booking())).toBeNull();
    expect(bookingTodo(booking({ payments: [paid("rejected"), paid("refunded")] }))).toBeNull();
  });

  it("pendiente con pago aprobado: sin lugar", () => {
    expect(bookingTodo(booking({ payments: [paid()] }))).toMatch(/no había lugar/);
  });

  it("pendiente con pago aprobado: otro monto o salida cancelada", () => {
    expect(bookingTodo(booking({ payments: [paid("approved", 5000)] }))).toMatch(/monto distinto/);
    expect(bookingTodo(booking({ payments: [{ status: "approved", amount: 7000, currency: "USD" }] }))).toMatch(
      /monto distinto/,
    );
  });

  it("salida cancelada: cancelar la reserva (y devolver si pagó), pendiente o confirmada", () => {
    const outing = { ...booking().outing, status: "cancelled" };
    expect(bookingTodo(booking({ outing, payments: [paid()] }))).toMatch(/cancelada. Cancelá la reserva y devolvé/);
    expect(bookingTodo(booking({ outing, status: "confirmed", payments: [paid()] }))).toMatch(
      /Cancelá la reserva y devolvé/,
    );
    expect(bookingTodo(booking({ outing, status: "confirmed", totalAmount: 0 }))).toMatch(
      /Cancelá la reserva y avisale/,
    );
    expect(bookingTodo(booking({ outing, status: "cancelled" }))).toBeNull();
    expect(classify(booking({ outing, status: "confirmed", payments: [paid()] }), NOW).group).toBe("review");
  });

  it("rechazada o cancelada con pago aprobado: devolver", () => {
    expect(bookingTodo(booking({ status: "rejected", payments: [paid()] }))).toMatch(/rechazada. Devolvé/);
    expect(bookingTodo(booking({ status: "cancelled", payments: [paid()] }))).toMatch(/cancelada. Devolvé/);
  });

  it("confirmada: solo si pagó de más", () => {
    expect(bookingTodo(booking({ status: "confirmed", payments: [paid()] }))).toBeNull();
    expect(bookingTodo(booking({ status: "confirmed", payments: [paid(), paid()] }))).toMatch(/Pagó 2 veces/);
  });

  it("reclamo o contracargo, en cualquier estado", () => {
    expect(bookingTodo(booking({ status: "confirmed", payments: [paid("charged_back")] }))).toMatch(/contracargo/);
    expect(bookingTodo(booking({ status: "confirmed", payments: [paid("in_mediation")] }))).toMatch(/reclamo/);
  });

  it("ya devuelto: nada que hacer", () => {
    expect(bookingTodo(booking({ status: "cancelled", payments: [paid("refunded")] }))).toBeNull();
  });
});

describe("classify", () => {
  it("grupos de salidas próximas", () => {
    expect(classify(booking({ totalAmount: 0 }), NOW).group).toBe("free");
    expect(classify(booking(), NOW).group).toBe("unpaid");
    expect(classify(booking({ status: "confirmed" }), NOW).group).toBe("confirmed");
    expect(classify(booking({ status: "rejected" }), NOW).group).toBe("other");
  });

  it("salidas pasadas no se listan, salvo que haya plata para resolver", () => {
    const outing = { ...booking().outing, startsAt: PAST };
    expect(classify(booking({ outing }), NOW).group).toBe("other");
    expect(classify(booking({ outing, status: "confirmed" }), NOW).group).toBe("other");
    expect(classify(booking({ outing, status: "cancelled", payments: [paid()] }), NOW)).toMatchObject({
      group: "review",
      todo: expect.stringMatching(/Devolvé/),
    });
  });
});

describe("buildInbox", () => {
  it("agrupa y ordena", () => {
    const later = { ...booking().outing, startsAt: "2027-02-01T21:00:00Z" };
    const a = booking({ createdAt: "2026-12-05T10:00:00Z", payments: [paid()] });
    const b = booking({ createdAt: "2026-12-02T10:00:00Z", status: "cancelled", payments: [paid()] });
    const f1 = booking({ totalAmount: 0, createdAt: "2026-12-04T10:00:00Z" });
    const f2 = booking({ totalAmount: 0, createdAt: "2026-12-03T10:00:00Z" });
    const u1 = booking({ outing: later, createdAt: "2026-12-01T10:00:00Z" });
    const u2 = booking({ createdAt: "2026-12-09T10:00:00Z" });
    const c = booking({ status: "confirmed" });
    const gone = booking({ status: "rejected" });

    const inbox = buildInbox([a, b, f1, f2, u1, u2, c, gone], NOW);
    expect(inbox.review.map((i) => i.id)).toEqual([b.id, a.id]);
    expect(inbox.free.map((i) => i.id)).toEqual([f2.id, f1.id]);
    expect(inbox.unpaid.map((i) => i.id)).toEqual([u2.id, u1.id]); // por fecha de la salida
    expect(inbox.confirmed.map((i) => i.id)).toEqual([c.id]);
  });
});
