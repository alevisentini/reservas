import { describe, expect, it } from "vitest";
import {
  bookingLinkUrl,
  buildConfirmationEmail,
  confirmationEmailView,
  escapeHtml,
  mailConfig,
  mailFromAddress,
  mailSetupMissing,
  parseClaim,
  type ConfirmationData,
} from "../../src/lib/confirmation-email";

const BOOKING = "1a2b3c4d-0000-4000-8000-000000000001";
const TOKEN = "f".repeat(64);
const data: ConfirmationData = {
  email: "ana@example.com",
  contactName: "Ana Pérez",
  totalAmount: 14000,
  startsAt: "2027-03-20T21:00:00-03:00",
  title: "Una noche en el cementerio",
  meetingPoint: "Puerta del cementerio, Blas Parera 6000",
  cancellationPolicy: "Hasta 24 horas antes: 100 %.\nDespués, nada.",
  people: 2,
};

describe("mailConfig", () => {
  const gmail = {
    SMTP_HOST: "smtp.gmail.com",
    SMTP_PORT: "465",
    SMTP_USER: "chimi@gmail.com",
    SMTP_PASSWORD: "abcd efgh ijkl mnop",
    MAIL_FROM: "El Chimi Santafesino <chimi@gmail.com>",
  };

  it("lee Gmail y saca los espacios de la contraseña de aplicación", () => {
    expect(mailConfig(gmail)).toEqual({
      host: "smtp.gmail.com",
      port: 465,
      user: "chimi@gmail.com",
      password: "abcdefghijklmnop",
      from: "El Chimi Santafesino <chimi@gmail.com>",
    });
  });

  it("acepta un servidor sin usuario (Mailpit)", () => {
    expect(mailConfig({ SMTP_HOST: "127.0.0.1", SMTP_PORT: "54325", MAIL_FROM: "r@example.test" })).toMatchObject({
      user: "",
      password: "",
    });
  });

  it("null si falta algo o está mal", () => {
    expect(mailConfig({})).toBeNull();
    expect(mailConfig({ ...gmail, SMTP_PORT: "abc" })).toBeNull();
    expect(mailConfig({ ...gmail, SMTP_PASSWORD: "" })).toBeNull(); // usuario sin contraseña
    expect(mailConfig({ ...gmail, MAIL_FROM: "El Chimi" })).toBeNull();
  });

  it("mailSetupMissing nombra solo las variables, nunca valores", () => {
    expect(mailSetupMissing({ ...gmail, SITE_URL: "https://chimitur.vercel.app" })).toEqual([]);
    const missing = mailSetupMissing({ SMTP_USER: "chimi@gmail.com" });
    expect(missing).toEqual(["SMTP_HOST", "SMTP_PORT", "SMTP_PASSWORD", "MAIL_FROM", "SITE_URL"]);
    expect(missing.join(" ")).not.toContain("chimi@gmail.com");
  });

  it("mailFromAddress", () => {
    expect(mailFromAddress("El Chimi <chimi@gmail.com>")).toBe("chimi@gmail.com");
    expect(mailFromAddress("chimi@gmail.com")).toBe("chimi@gmail.com");
    expect(mailFromAddress("Chimi <no-es-mail>")).toBeNull();
  });
});

describe("parseClaim", () => {
  const raw = {
    result: "claimed",
    email: data.email,
    contact_name: data.contactName,
    total_amount: data.totalAmount,
    starts_at: data.startsAt,
    title: data.title,
    meeting_point: data.meetingPoint,
    cancellation_policy: data.cancellationPolicy,
    people: 2,
  };

  it("lee un envío tomado", () => {
    expect(parseClaim(raw)).toEqual({ result: "claimed", data });
  });

  it("reserva anterior a la política: sin texto", () => {
    const claim = parseClaim({ ...raw, cancellation_policy: null });
    expect(claim).toMatchObject({ result: "claimed", data: { cancellationPolicy: "" } });
  });

  it("pasa los otros resultados y rechaza lo raro", () => {
    expect(parseClaim({ result: "already_sent" })).toEqual({ result: "already_sent" });
    expect(parseClaim({ result: "no_email" })).toEqual({ result: "no_email" });
    expect(parseClaim({ result: "otra cosa" })).toEqual({ result: "invalid" });
    expect(parseClaim(null)).toEqual({ result: "invalid" });
    expect(parseClaim({ ...raw, email: "no es mail" })).toEqual({ result: "invalid" });
    expect(parseClaim({ ...raw, people: 0 })).toEqual({ result: "invalid" });
  });
});

describe("buildConfirmationEmail", () => {
  const link = bookingLinkUrl("https://chimitur.vercel.app", BOOKING, TOKEN);

  it("el link abre la reserva con el código", () => {
    expect(link).toBe(`https://chimitur.vercel.app/reserva/${BOOKING}/abrir?codigo=${TOKEN}`);
  });

  it("lleva salida, fecha de Argentina, punto de encuentro, personas, total, código y link", () => {
    const mail = buildConfirmationEmail({ bookingId: BOOKING, data, link, whatsapp: "5493425123456" });
    expect(mail.to).toBe("ana@example.com");
    expect(mail.subject).toBe("Reserva confirmada: Una noche en el cementerio, sáb 20/3 · 21:00");
    for (const part of [
      "¡Hola, Ana!",
      "Tu reserva está confirmada",
      "sáb 20/3 · 21:00 (hora de Argentina)",
      "Puerta del cementerio, Blas Parera 6000",
      "2 personas",
      "$14.000",
      "1A2B3C4D",
      link,
      "https://wa.me/5493425123456?text=",
    ]) {
      expect(mail.text).toContain(part);
    }
    expect(mail.html).toContain(`href="${link}"`);
    expect(mail.html).toContain("Ver mi reserva");
  });

  it("sin cargo, una persona, sin punto de encuentro ni WhatsApp", () => {
    const mail = buildConfirmationEmail({
      bookingId: BOOKING,
      data: { ...data, totalAmount: 0, people: 1, meetingPoint: "" },
      link,
      whatsapp: "",
    });
    expect(mail.text).toContain("Total: Sin cargo");
    expect(mail.text).toContain("Personas: 1 persona");
    expect(mail.text).not.toContain("Dónde nos vemos");
    expect(mail.text).not.toContain("wa.me");
  });

  it("lleva la política de cancelación de la reserva, con sus saltos de línea", () => {
    const mail = buildConfirmationEmail({ bookingId: BOOKING, data, link, whatsapp: "" });
    expect(mail.text).toContain("Política de cancelación:\nHasta 24 horas antes: 100 %.\nDespués, nada.");
    expect(mail.html).toContain("Política de cancelación");
    expect(mail.html).toContain("Hasta 24 horas antes: 100 %.<br>Después, nada.");
  });

  it("sin política (reserva anterior): no muestra la sección", () => {
    const mail = buildConfirmationEmail({ bookingId: BOOKING, data: { ...data, cancellationPolicy: "  " }, link, whatsapp: "" });
    expect(mail.text).not.toContain("Política de cancelación");
    expect(mail.html).not.toContain("Política de cancelación");
  });

  it("escapa en el HTML lo que escribieron el admin y quien reservó", () => {
    const mail = buildConfirmationEmail({
      bookingId: BOOKING,
      data: {
        ...data,
        contactName: "<script>alert(1)</script>",
        title: 'Salida "rara" & <b>',
        meetingPoint: "<img src=x>",
        cancellationPolicy: "<iframe src=x>",
      },
      link,
      whatsapp: "",
    });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<img src=x>");
    expect(mail.html).not.toContain("<iframe");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.html).toContain("Salida &quot;rara&quot; &amp; &lt;b&gt;");
  });

  it("el asunto no tiene saltos de línea", () => {
    const mail = buildConfirmationEmail({ bookingId: BOOKING, data: { ...data, title: "Una\r\nBcc: x@y.z" }, link, whatsapp: "" });
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it("escapeHtml", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("confirmationEmailView", () => {
  const now = Date.parse("2027-03-01T12:00:00Z");
  const base = { status: "confirmed", contactEmail: "ana@example.com" };

  it("sin email: lo dice solo si está confirmada", () => {
    expect(confirmationEmailView({ ...base, contactEmail: null, email: null }, now)?.button).toBeNull();
    expect(confirmationEmailView({ status: "pending", contactEmail: null, email: null }, now)).toBeNull();
  });

  it("confirmada sin registro: ofrece mandarlo", () => {
    expect(confirmationEmailView({ ...base, email: null }, now)).toMatchObject({ tone: "bad", button: "Enviar mail" });
    expect(confirmationEmailView({ ...base, status: "pending", email: null }, now)).toBeNull();
  });

  it("enviado: muestra cuándo y ofrece reenviar", () => {
    const v = confirmationEmailView(
      { ...base, email: { status: "sent", sentAt: "2027-03-01T15:04:00Z", updatedAt: "2027-03-01T15:04:00Z" } },
      now,
    );
    expect(v).toMatchObject({ tone: "ok", button: "Reenviar mail" });
    expect(v?.text).toContain("12:04");
  });

  it("enviando: espera; trabado hace más de 2 minutos: se puede reenviar", () => {
    const sending = (ago: number) => ({
      ...base,
      email: { status: "sending" as const, sentAt: null, updatedAt: new Date(now - ago).toISOString() },
    });
    expect(confirmationEmailView(sending(30_000), now)).toMatchObject({ tone: "wait", button: null });
    expect(confirmationEmailView(sending(5 * 60_000), now)).toMatchObject({ tone: "bad", button: "Reenviar mail" });
  });

  it("falló: reenviar solo si sigue confirmada", () => {
    const failed = { status: "failed" as const, sentAt: null, updatedAt: "2027-03-01T11:00:00Z" };
    expect(confirmationEmailView({ ...base, email: failed }, now)?.button).toBe("Reenviar mail");
    expect(confirmationEmailView({ ...base, status: "cancelled", email: failed }, now)?.button).toBeNull();
  });
});
