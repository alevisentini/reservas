import { describe, expect, it } from "vitest";
import { bookingStatusView, parseBookingSummary } from "../../src/lib/booking-summary";

const raw = {
  booking_id: "b1",
  status: "pending",
  total_amount: 7000,
  created_at: "2026-12-11T10:00:00+00:00",
  contact_name: "Ana Pérez",
  receipt_uploaded: false,
  rejection_reason: null,
  outing: {
    id: "o1",
    starts_at: "2027-07-20T13:00:00+00:00",
    status: "published",
    proposal_id: "p1",
    title: "Paseo",
    meeting_point: "Puente",
  },
  participants: [{ full_name: "Ana Pérez", fare_name: "Adulto" }],
};

describe("parseBookingSummary", () => {
  it("convierte la respuesta de la base", () => {
    expect(parseBookingSummary(raw)).toEqual({
      bookingId: "b1",
      status: "pending",
      totalAmount: 7000,
      contactName: "Ana Pérez",
      receiptUploaded: false,
      rejectionReason: null,
      outing: {
        id: "o1",
        startsAt: "2027-07-20T13:00:00+00:00",
        cancelled: false,
        proposalId: "p1",
        title: "Paseo",
        meetingPoint: "Puente",
      },
      participants: [{ fullName: "Ana Pérez", fareName: "Adulto" }],
    });
  });

  it("marca la salida cancelada", () => {
    expect(parseBookingSummary({ ...raw, outing: { ...raw.outing, status: "cancelled" } })?.outing.cancelled).toBe(
      true,
    );
  });

  it("null si no hay reserva o vino rota", () => {
    expect(parseBookingSummary(null)).toBeNull();
    expect(parseBookingSummary({ ...raw, status: "otro" })).toBeNull();
    expect(parseBookingSummary({ ...raw, outing: null })).toBeNull();
    expect(parseBookingSummary({ ...raw, participants: "x" })).toBeNull();
    expect(parseBookingSummary({ ...raw, total_amount: "7000" })).toBeNull();
  });
});

describe("bookingStatusView", () => {
  const view = (status: string, totalAmount = 7000, receiptUploaded = false) =>
    bookingStatusView({ status: status as never, totalAmount, receiptUploaded });

  it("pendiente con pago: espera la transferencia", () => {
    expect(view("pending")).toMatchObject({ label: "Pendiente de pago", tone: "wait" });
    expect(view("pending").next).toMatch(/cuando verifiquemos tu transferencia/);
  });

  it("pendiente con comprobante: en revisión", () => {
    expect(view("pending", 7000, true)).toMatchObject({ label: "Comprobante en revisión", tone: "wait" });
  });

  it("pendiente sin cargo: espera la aprobación", () => {
    expect(view("pending", 0).next).toMatch(/no se paga/);
  });

  it("confirmada, rechazada y cancelada", () => {
    expect(view("confirmed")).toMatchObject({ label: "Confirmada", tone: "ok" });
    expect(view("rejected")).toMatchObject({ label: "Rechazada", tone: "bad" });
    expect(view("cancelled")).toMatchObject({ label: "Cancelada", tone: "bad" });
  });
});
