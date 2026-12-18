import { describe, expect, it } from "vitest";
import {
  buildCancellationEmail,
  cancelOutcomeMessage,
  cancellationEmailView,
  parseCancellationClaim,
  parseCancellationReason,
  type CancellationData,
} from "../../src/lib/cancellation-email";

const BOOKING = "0a1b2c3d-0000-4000-8000-000000000000";
const LINK = "https://chimitur.vercel.app/reserva/0a1b2c3d-0000-4000-8000-000000000000/abrir?codigo=abc";

const data = (extra: Partial<CancellationData> = {}): CancellationData => ({
  email: "ana@example.com",
  contactName: "Ana Pérez",
  startsAt: "2027-03-21T00:00:00.000Z", // sáb 20/3 21:00 en Argentina
  title: "Una noche en el cementerio",
  reason: "Por lluvia",
  people: 2,
  paid: true,
  ...extra,
});

const build = (extra: Partial<CancellationData> = {}, whatsapp = "3425123456") =>
  buildCancellationEmail({ bookingId: BOOKING, data: data(extra), link: LINK, whatsapp });

describe("parseCancellationReason", () => {
  it("es opcional", () => {
    expect(parseCancellationReason(null)).toEqual({ ok: true, reason: null });
    expect(parseCancellationReason("   ")).toEqual({ ok: true, reason: null });
  });

  it("queda en una línea, sin espacios de más", () => {
    expect(parseCancellationReason("  Por \r\n lluvia  ")).toEqual({ ok: true, reason: "Por lluvia" });
  });

  it("hasta 300 caracteres", () => {
    expect(parseCancellationReason("a".repeat(300))).toEqual({ ok: true, reason: "a".repeat(300) });
    expect(parseCancellationReason("a".repeat(301))).toEqual({
      ok: false,
      error: "El motivo puede tener hasta 300 caracteres.",
    });
  });

  it("rechaza lo que no es texto", () => {
    expect(parseCancellationReason(new File([], "x")).ok).toBe(false);
  });
});

describe("parseCancellationClaim", () => {
  const raw = {
    result: "claimed",
    email: "ana@example.com",
    contact_name: "Ana Pérez",
    starts_at: "2027-03-21T00:00:00+00:00",
    title: "Paseo",
    reason: " Por lluvia ",
    people: 2,
    paid: true,
  };

  it("lee lo que devuelve la base", () => {
    expect(parseCancellationClaim(raw)).toEqual({
      result: "claimed",
      data: {
        email: "ana@example.com",
        contactName: "Ana Pérez",
        startsAt: "2027-03-21T00:00:00+00:00",
        title: "Paseo",
        reason: "Por lluvia",
        people: 2,
        paid: true,
      },
    });
  });

  it("sin motivo ni pago", () => {
    const r = parseCancellationClaim({ ...raw, reason: null, paid: false });
    expect(r.result === "claimed" && r.data.reason).toBe("");
    expect(r.result === "claimed" && r.data.paid).toBe(false);
  });

  it("los otros resultados", () => {
    for (const result of [
      "already_sent",
      "in_progress",
      "outing_not_cancelled",
      "not_active",
      "no_email",
      "unknown_booking",
    ]) {
      expect(parseCancellationClaim({ result })).toEqual({ result });
    }
  });

  it("invalid si vino roto", () => {
    expect(parseCancellationClaim(null).result).toBe("invalid");
    expect(parseCancellationClaim({ result: "otro" }).result).toBe("invalid");
    expect(parseCancellationClaim({ ...raw, email: "x" }).result).toBe("invalid");
    expect(parseCancellationClaim({ ...raw, people: 0 }).result).toBe("invalid");
    expect(parseCancellationClaim({ ...raw, starts_at: "ayer" }).result).toBe("invalid");
  });
});

describe("buildCancellationEmail", () => {
  it("asunto y destinatario", () => {
    const m = build();
    expect(m.to).toBe("ana@example.com");
    expect(m.subject).toBe("Se canceló la salida: Una noche en el cementerio, sáb 20/3 · 21:00");
  });

  it("lleva salida, fecha, motivo, personas, código, link y WhatsApp", () => {
    const { text } = build();
    expect(text).toContain("¡Hola, Ana!");
    expect(text).toContain("el Chimi canceló la salida Una noche en el cementerio del sáb 20/3 · 21:00");
    expect(text).toContain("Motivo: Por lluvia");
    expect(text).toContain("Personas: 2 personas");
    expect(text).toContain("Código de reserva: 0A1B2C3D");
    expect(text).toContain(`Ver tu reserva: ${LINK}`);
    expect(text).toContain("https://wa.me/3425123456?text=");
  });

  it("dice qué pasa con la plata", () => {
    expect(build({ paid: true }).text).toContain("Como ya pagaste, el Chimi te devuelve el dinero por Mercado Pago.");
    expect(build({ paid: false }).text).toContain("No tenés que pagar nada.");
    expect(build({ paid: false }).text).not.toContain("devuelve");
  });

  it("sin motivo no hay renglón de motivo", () => {
    const m = build({ reason: "" });
    expect(m.text).not.toContain("Motivo");
    expect(m.html).not.toContain("Motivo");
  });

  it("escapa lo que escriben el admin y quien reservó", () => {
    const m = build({ reason: '<img src=x onerror="alert(1)">', title: "Paseo <b>", contactName: "<script>" });
    expect(m.html).not.toContain("<img");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(m.html).toContain("Paseo &lt;b&gt;");
  });

  it("el asunto queda en una línea", () => {
    expect(build({ title: "Paseo\r\nBcc: otro@example.com" }).subject).not.toMatch(/[\r\n]/);
  });

  it("sin WhatsApp cargado, el texto queda sin link", () => {
    const m = build({}, "");
    expect(m.text).toContain("¿Dudas? Escribile al Chimi por WhatsApp.");
    expect(m.html).not.toContain("wa.me");
  });

  it("nunca lleva DNI, teléfonos ni aclaraciones", () => {
    // El mail se arma solo con CancellationData, que no los tiene: el tipo lo garantiza.
    const keys = Object.keys(data()).sort();
    expect(keys).toEqual(["contactName", "email", "paid", "people", "reason", "startsAt", "title"]);
  });
});

describe("cancellationEmailView", () => {
  const now = Date.parse("2027-03-01T12:00:00Z");
  const future = "2027-03-21T00:00:00Z";
  const base = {
    status: "confirmed",
    contactEmail: "ana@example.com",
    outingCancelled: true,
    outingStartsAt: future,
    email: null,
  };

  it("nada si la salida no está cancelada", () => {
    expect(cancellationEmailView({ ...base, outingCancelled: false }, now)).toBeNull();
  });

  it("sin registro: ofrece mandarlo a una reserva activa con email", () => {
    expect(cancellationEmailView(base, now)).toEqual({
      text: "El aviso de la cancelación no se mandó.",
      tone: "bad",
      button: "Enviar aviso",
    });
    expect(cancellationEmailView({ ...base, status: "pending" }, now)?.button).toBe("Enviar aviso");
  });

  it("sin registro: nada para reservas rechazadas o canceladas, ni si la salida ya empezó", () => {
    expect(cancellationEmailView({ ...base, status: "rejected" }, now)).toBeNull();
    expect(cancellationEmailView({ ...base, status: "cancelled" }, now)).toBeNull();
    expect(cancellationEmailView({ ...base, outingStartsAt: "2027-02-01T00:00:00Z" }, now)).toBeNull();
  });

  it("sin email: lo avisa sin botón", () => {
    expect(cancellationEmailView({ ...base, contactEmail: null }, now)).toEqual({
      text: "No dejó email: no recibe el aviso de la cancelación.",
      tone: "muted",
      button: null,
    });
  });

  it("enviado: se puede reenviar aunque la reserva ya esté cancelada", () => {
    const email = { status: "sent" as const, sentAt: "2027-03-01T11:00:00Z", updatedAt: "2027-03-01T11:00:00Z" };
    const v = cancellationEmailView({ ...base, status: "cancelled", email }, now);
    expect(v?.tone).toBe("ok");
    expect(v?.text).toMatch(/^Aviso de la cancelación enviado el /);
    expect(v?.button).toBe("Reenviar aviso");
  });

  it("enviando hace poco: espera; trabado o fallido: reenviar", () => {
    const recent = { status: "sending" as const, sentAt: null, updatedAt: "2027-03-01T11:59:30Z" };
    expect(cancellationEmailView({ ...base, email: recent }, now)?.button).toBeNull();
    const stuck = { ...recent, updatedAt: "2027-03-01T11:50:00Z" };
    expect(cancellationEmailView({ ...base, email: stuck }, now)?.button).toBe("Reenviar aviso");
    const failed = { status: "failed" as const, sentAt: null, updatedAt: "2027-03-01T11:59:30Z" };
    expect(cancellationEmailView({ ...base, email: failed }, now)).toEqual({
      text: "No se pudo mandar el aviso de la cancelación.",
      tone: "bad",
      button: "Reenviar aviso",
    });
  });
});

describe("cancelOutcomeMessage", () => {
  const r = (extra = {}) => ({ total: 3, sent: 3, failed: 0, notConfigured: false, ...extra });

  it("todos los avisos salieron", () => {
    expect(cancelOutcomeMessage(r(), false)).toEqual({ ok: true, text: "Salida cancelada. Avisamos por mail a 3 reservas." });
    expect(cancelOutcomeMessage(r({ total: 1, sent: 1 }), false).text).toBe(
      "Salida cancelada. Avisamos por mail a 1 reserva.",
    );
  });

  it("algunos no salieron", () => {
    expect(cancelOutcomeMessage(r({ sent: 2, failed: 1 }), false)).toEqual({
      ok: false,
      text: "Salida cancelada. Avisamos por mail a 2 de 3 reservas: los que no salieron, reenvialos desde la ficha de cada reserva.",
    });
  });

  it("sin reservas, sin configurar, sin poder leer o ya empezada", () => {
    expect(cancelOutcomeMessage(r({ total: 0, sent: 0 }), false).text).toBe(
      "Salida cancelada. No había reservas con email para avisar.",
    );
    expect(cancelOutcomeMessage(r({ sent: 0, notConfigured: true }), false).ok).toBe(false);
    expect(cancelOutcomeMessage(null, false).ok).toBe(false);
    expect(cancelOutcomeMessage(null, true)).toEqual({
      ok: true,
      text: "Salida cancelada. Como ya empezó, no se mandaron avisos.",
    });
  });
});
