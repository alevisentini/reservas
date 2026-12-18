import { describe, expect, it, vi } from "vitest";
import type { BookingSummary } from "../../src/lib/booking-summary";
import { createPreference, getPayment, MercadoPagoError } from "../../src/lib/mercadopago";
import {
  buildPreference,
  normalizeSiteUrl,
  PAYMENT_LINK_MINUTES,
  toArgentinaIso,
} from "../../src/lib/payment-preference";
import { PAY_ERRORS, startPayment } from "../../src/lib/start-payment";

const NOW = new Date("2026-12-11T13:00:00.000Z"); // 10:00 en Argentina
const ID = "3f2a1c4e-0000-4000-8000-000000000001";

const input = {
  bookingId: ID,
  title: "Una noche en el cementerio",
  dateLabel: "sáb 20 mar · 21:00",
  totalAmount: 14000,
  siteUrl: "https://chimitur.vercel.app",
  now: NOW,
};

describe("buildPreference", () => {
  it("un ítem por el total de la reserva, en pesos, con la reserva como referencia", () => {
    const p = buildPreference(input);
    expect(p.items).toEqual([
      {
        id: ID,
        title: "Una noche en el cementerio · sáb 20 mar · 21:00",
        quantity: 1,
        unit_price: 14000,
        currency_id: "ARS",
      },
    ]);
    expect(p.external_reference).toBe(ID);
  });

  it("vuelve a la página de la reserva y avisa al webhook", () => {
    const p = buildPreference(input);
    const back = `https://chimitur.vercel.app/reserva/${ID}/volver`;
    expect(p.back_urls).toEqual({ success: back, failure: back, pending: back });
    expect(p).toMatchObject({
      auto_return: "approved",
      notification_url: "https://chimitur.vercel.app/api/mercadopago/webhook",
    });
  });

  it("en la PC (http) no pide volver solo ni avisar", () => {
    const p = buildPreference({ ...input, siteUrl: "http://localhost:3000" });
    expect(p.back_urls.success).toBe(`http://localhost:3000/reserva/${ID}/volver`);
    expect(p).not.toHaveProperty("auto_return");
    expect(p).not.toHaveProperty("notification_url");
  });

  it("sin efectivo, solo aprobado o rechazado", () => {
    const p = buildPreference(input);
    expect(p.payment_methods.excluded_payment_types).toEqual([{ id: "ticket" }, { id: "atm" }]);
    expect(p.binary_mode).toBe(true);
  });

  it(`el link vence a los ${PAYMENT_LINK_MINUTES} minutos, en hora de Argentina`, () => {
    const p = buildPreference(input);
    expect(p.expires).toBe(true);
    expect(p.expiration_date_from).toBe("2026-12-11T10:00:00.000-03:00");
    expect(p.expiration_date_to).toBe("2026-12-11T10:30:00.000-03:00");
  });

  it("recorta títulos largos", () => {
    const p = buildPreference({ ...input, title: "x".repeat(400) });
    expect(p.items[0].title).toHaveLength(250);
  });
});

describe("toArgentinaIso", () => {
  it("convierte a UTC−3 cruzando el día", () => {
    expect(toArgentinaIso(new Date("2026-12-11T01:30:00.000Z"))).toBe("2026-12-10T22:30:00.000-03:00");
  });
});

describe("normalizeSiteUrl", () => {
  it("se queda con el origen", () => {
    expect(normalizeSiteUrl("https://chimitur.vercel.app/")).toBe("https://chimitur.vercel.app");
    expect(normalizeSiteUrl("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("rechaza lo que no es una dirección http(s)", () => {
    for (const v of [undefined, "", "chimitur.vercel.app", "javascript:alert(1)", "ftp://x.com"]) {
      expect(normalizeSiteUrl(v)).toBeNull();
    }
  });
});

describe("getPayment", () => {
  const respond = (status: number, body: unknown = {}) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("consulta el pago con el Access Token", async () => {
    const fetchImpl = respond(200, { id: 1, status: "approved" });
    expect(await getPayment("123", { accessToken: "TEST-1" }, fetchImpl)).toEqual({ id: 1, status: "approved" });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://api.mercadopago.com/v1/payments/123");
    expect(init.headers.Authorization).toBe("Bearer TEST-1");
  });

  it("número inválido: no consulta", async () => {
    const fetchImpl = respond(200);
    expect(await getPayment("../users/me", { accessToken: "x" }, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("404: no existe; otro error: falla (para reintentar)", async () => {
    expect(await getPayment("1", { accessToken: "x" }, respond(404))).toBeNull();
    await expect(getPayment("1", { accessToken: "x" }, respond(500))).rejects.toThrow(MercadoPagoError);
  });
});

describe("createPreference", () => {
  const ok = (body: unknown, status = 201) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  const preference = buildPreference(input);

  it("manda el pedido con el Access Token y devuelve la dirección de pago", async () => {
    const fetchImpl = ok({ id: "pref-1", init_point: "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1" });
    const result = await createPreference(preference, { accessToken: "TEST-123" }, fetchImpl);

    expect(result.initPoint).toBe("https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1");
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://api.mercadopago.com/checkout/preferences");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer TEST-123");
    expect(init.headers["X-Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(init.body)).toEqual(preference);
  });

  it("error si Mercado Pago rechaza el pedido", async () => {
    await expect(createPreference(preference, { accessToken: "x" }, ok({ message: "bad" }, 400))).rejects.toThrow(
      MercadoPagoError,
    );
  });

  it("error si la dirección de pago no es de Mercado Pago", async () => {
    for (const init_point of [undefined, "http://www.mercadopago.com.ar/x", "https://evil.com/mercadopago.com.ar/"]) {
      await expect(createPreference(preference, { accessToken: "x" }, ok({ init_point }))).rejects.toThrow(
        MercadoPagoError,
      );
    }
  });
});

describe("startPayment", () => {
  const summary: BookingSummary = {
    bookingId: ID,
    status: "pending",
    totalAmount: 14000,
    contactName: "Ana",
    payment: null,
    payBlock: null,
    rejectionReason: null,
    cancellationPolicy: "",
    outing: {
      id: "o1",
      startsAt: "2027-03-21T00:00:00.000Z", // sáb 20/3 21:00 en Argentina
      cancelled: false,
      cancellationReason: "",
      proposalId: "p1",
      title: "Una noche en el cementerio",
      meetingPoint: "",
    },
    participants: [],
  };
  const deps = (extra: Partial<Parameters<typeof startPayment>[0]> = {}) => ({
    summary,
    siteUrl: "https://chimitur.vercel.app",
    canCreate: true,
    createPreference: vi.fn(async () => ({ initPoint: "https://www.mercadopago.com.ar/pay" })),
    now: NOW,
    ...extra,
  });

  it("crea el pago con los datos de la base y devuelve la dirección", async () => {
    const create = vi.fn<(p: ReturnType<typeof buildPreference>) => Promise<{ initPoint: string }>>(async () => ({
      initPoint: "https://www.mercadopago.com.ar/pay",
    }));
    expect(await startPayment(deps({ createPreference: create }))).toEqual({
      ok: true,
      url: "https://www.mercadopago.com.ar/pay",
    });
    const [preference] = create.mock.calls[0];
    expect(preference.items[0]).toMatchObject({
      unit_price: 14000,
      title: "Una noche en el cementerio · sáb 20 mar · 21:00",
    });
  });

  it("no crea nada si la base dice que no se puede pagar", async () => {
    const d = deps({ summary: { ...summary, payBlock: "no_place" } });
    const result = await startPayment(d);
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/no quedan lugares/) });
    expect(d.createPreference).not.toHaveBeenCalled();

    const paid = await startPayment(deps({ summary: { ...summary, payBlock: "paid" } }));
    expect(paid).toMatchObject({ ok: false, error: PAY_ERRORS.notPayable });
  });

  it("sin reserva", async () => {
    expect(await startPayment(deps({ summary: null }))).toMatchObject({ ok: false, error: PAY_ERRORS.missing });
  });

  it("sin credenciales o sin SITE_URL: avisa y no llama a Mercado Pago", async () => {
    for (const extra of [{ canCreate: false }, { siteUrl: null }]) {
      const d = deps(extra);
      expect(await startPayment(d)).toMatchObject({ ok: false, error: PAY_ERRORS.notConfigured });
      expect(d.createPreference).not.toHaveBeenCalled();
    }
  });

  it("si Mercado Pago falla, mensaje claro", async () => {
    const d = deps({
      createPreference: vi.fn(async () => {
        throw new MercadoPagoError("caído", 500);
      }),
    });
    expect(await startPayment(d)).toMatchObject({ ok: false, error: PAY_ERRORS.mercadoPago, log: "caído" });
  });
});
