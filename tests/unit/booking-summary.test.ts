import { describe, expect, it } from "vitest";
import { bookingStatusView, parseBookingSummary, payBlockMessage } from "../../src/lib/booking-summary";

const raw = {
  booking_id: "b1",
  status: "pending",
  total_amount: 7000,
  created_at: "2026-12-11T10:00:00+00:00",
  contact_name: "Ana Pérez",
  payment: null,
  pay_block: null,
  rejection_reason: null,
  cancellation_policy: "Hasta 24 h antes: 100 %.",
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
      payment: null,
      payBlock: null,
      rejectionReason: null,
      cancellationPolicy: "Hasta 24 h antes: 100 %.",
      outing: {
        id: "o1",
        startsAt: "2027-07-20T13:00:00+00:00",
        cancelled: false,
        cancellationReason: "",
        proposalId: "p1",
        title: "Paseo",
        meetingPoint: "Puente",
      },
      participants: [{ fullName: "Ana Pérez", fareName: "Adulto" }],
    });
  });

  it("convierte el pago y el bloqueo", () => {
    const s = parseBookingSummary({
      ...raw,
      payment: { status: "rejected", status_detail: "cc_rejected_other_reason" },
      pay_block: "no_place",
    });
    expect(s?.payment).toEqual({ status: "rejected", statusDetail: "cc_rejected_other_reason" });
    expect(s?.payBlock).toBe("no_place");
  });

  it("un bloqueo desconocido no habilita el pago", () => {
    expect(parseBookingSummary({ ...raw, pay_block: "otro" })?.payBlock).toBe("not_pending");
    expect(parseBookingSummary({ ...raw, pay_block: 3 })?.payBlock).toBe("not_pending");
  });

  it("marca la salida cancelada", () => {
    expect(parseBookingSummary({ ...raw, outing: { ...raw.outing, status: "cancelled" } })?.outing.cancelled).toBe(
      true,
    );
  });

  it("lee el motivo de la cancelación solo si la salida está cancelada", () => {
    const cancelled = parseBookingSummary({
      ...raw,
      outing: { ...raw.outing, status: "cancelled", cancellation_reason: "  Por lluvia " },
    });
    expect(cancelled?.outing.cancellationReason).toBe("Por lluvia");
    const published = parseBookingSummary({ ...raw, outing: { ...raw.outing, cancellation_reason: "Por lluvia" } });
    expect(published?.outing.cancellationReason).toBe("");
    const noReason = parseBookingSummary({ ...raw, outing: { ...raw.outing, status: "cancelled", cancellation_reason: null } });
    expect(noReason?.outing.cancellationReason).toBe("");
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
  const view = (status: string, totalAmount = 7000, payment: string | null = null) =>
    bookingStatusView({
      status: status as never,
      totalAmount,
      payment: payment ? { status: payment, statusDetail: "" } : null,
    });

  it("pendiente sin pago: invita a pagar con Mercado Pago", () => {
    expect(view("pending")).toMatchObject({ label: "Pendiente de pago", tone: "wait" });
    expect(view("pending").next).toMatch(/Pagá con Mercado Pago/);
  });

  it("pago iniciado y no terminado: sigue pendiente de pago", () => {
    expect(view("pending", 7000, "pending").label).toBe("Pendiente de pago");
  });

  it("pago en revisión", () => {
    for (const p of ["in_process", "authorized", "in_mediation"]) {
      expect(view("pending", 7000, p)).toMatchObject({ label: "Pago en revisión", tone: "wait" });
    }
  });

  it("pago rechazado: se puede intentar de nuevo", () => {
    expect(view("pending", 7000, "rejected")).toMatchObject({ label: "Pago rechazado", tone: "bad" });
    expect(view("pending", 7000, "rejected").next).toMatch(/intentar de nuevo/);
  });

  it("pagada sin confirmar: la revisa el Chimi", () => {
    expect(view("pending", 7000, "approved")).toMatchObject({ label: "Pago recibido", tone: "wait" });
  });

  it("pendiente sin cargo: espera la aprobación", () => {
    expect(view("pending", 0).next).toMatch(/no se paga/);
  });

  it("confirmada, rechazada y cancelada", () => {
    expect(view("confirmed", 7000, "approved")).toMatchObject({ label: "Confirmada", tone: "ok" });
    expect(view("rejected")).toMatchObject({ label: "Rechazada", tone: "bad" });
    expect(view("cancelled")).toMatchObject({ label: "Cancelada", tone: "bad" });
  });
});

describe("payBlockMessage", () => {
  it("explica los bloqueos que la persona no ve en el estado", () => {
    expect(payBlockMessage("no_place")).toMatch(/no quedan lugares/);
    expect(payBlockMessage("started")).toMatch(/ya empezó/);
    expect(payBlockMessage("outing_unavailable")).toMatch(/no está disponible/);
    expect(payBlockMessage("closed")).toMatch(/no se pueden hacer pagos/);
  });

  it("no repite lo que ya dice el estado", () => {
    for (const b of [null, "not_pending", "free", "paid", "in_review"] as const) {
      expect(payBlockMessage(b)).toBeNull();
    }
  });
});

describe("política de cancelación en el resumen", () => {
  it("reserva anterior a la política: texto vacío", () => {
    expect(parseBookingSummary({ ...raw, cancellation_policy: null })?.cancellationPolicy).toBe("");
  });
});
