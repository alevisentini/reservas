import type { Metadata } from "next";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import { mailSetupMissing } from "@/lib/confirmation-email";
import { paymentSetupMissing } from "@/lib/settings";
import { AdminShell } from "../AdminShell";
import { BookingsSwitch, ContactForm, PasswordForm } from "./SettingsForms";

export const metadata: Metadata = {
  title: "Ajustes · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

export default function SettingsPage() {
  return (
    <AdminShell active="settings">
      <h1 className="mb-4 font-titulo text-2xl text-azul">Ajustes</h1>
      <Suspense fallback={<p className="text-gris">Cargando ajustes…</p>}>
        <Settings />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

async function Settings() {
  const { supabase, user } = await requireAdmin();
  const { data, error } = await supabase
    .from("app_config")
    .select("bookings_enabled, whatsapp, instagram")
    .eq("id", 1)
    .maybeSingle<{ bookings_enabled: boolean; whatsapp: string; instagram: string }>();
  if (error || !data) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar los ajustes. Recargá la página.
      </p>
    );
  }
  const missing = paymentSetupMissing(process.env);
  const mailMissing = mailSetupMissing(process.env);
  const open = data.bookings_enabled;

  return (
    <div className="grid gap-8">
      <section aria-labelledby="reservas" className="grid gap-3">
        <h2 id="reservas" className="font-titulo text-lg text-azul">
          Reservas
        </h2>
        <p className="flex flex-wrap items-center gap-2 text-[15px] text-tinta">
          <span
            className={`rounded-full px-2.5 py-0.5 font-semibold ${open ? "bg-[#DDF1E5] text-ok" : "bg-[#FBE0DC] text-rojo-osc"}`}
          >
            {open ? "Abiertas" : "Cerradas"}
          </span>
          {open
            ? "El público puede reservar y pagar las salidas publicadas."
            : "Nadie puede reservar ni pagar. La cartelera se ve igual, sin el botón Reservar."}
        </p>
        {missing.length ? (
          <div className="rounded-xl bg-[#FFF0C2] px-4 py-3 text-[15px] text-[#5C3E00]">
            <strong>Mercado Pago no está listo.</strong> Faltan estas variables de entorno del servidor:{" "}
            {missing.join(", ")}. Sin eso, las reservas con costo no se pueden pagar o no se confirman solas.
          </div>
        ) : (
          <p className="text-[15px] text-ok">Mercado Pago está configurado.</p>
        )}
        {mailMissing.length ? (
          <div className="rounded-xl bg-[#FFF0C2] px-4 py-3 text-[15px] text-[#5C3E00]">
            <strong>El mail de confirmación no está listo.</strong> Faltan estas variables de entorno del servidor:{" "}
            {mailMissing.join(", ")}. Las reservas se confirman igual, pero nadie recibe el mail.
          </div>
        ) : (
          <p className="text-[15px] text-ok">El mail de confirmación está configurado.</p>
        )}
        <BookingsSwitch open={open} paymentsReady={missing.length === 0} />
      </section>

      <section aria-labelledby="contacto" className="grid gap-3 border-t-2 border-linea pt-5">
        <h2 id="contacto" className="font-titulo text-lg text-azul">
          Contacto
        </h2>
        <ContactForm initial={{ whatsapp: data.whatsapp, instagram: data.instagram }} />
      </section>

      <section aria-labelledby="cuenta" className="grid gap-3 border-t-2 border-linea pt-5">
        <h2 id="cuenta" className="font-titulo text-lg text-azul">
          Tu cuenta
        </h2>
        <p className="text-[15px] text-tinta">
          Entrás al panel con <strong className="break-all">{user.email}</strong>.
        </p>
        <PasswordForm />
      </section>
    </div>
  );
}
