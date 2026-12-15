"use server";

import { createClient as createPlainClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { validatePasswordChange, type PasswordErrors } from "@/lib/account";
import { requireAdmin } from "@/lib/auth";
import { validateContact, type ContactErrors, type ContactFields } from "@/lib/settings";
import { supabaseEnv } from "@/lib/supabase/env";

export type SwitchState = { error: string | null };

/** Abre o cierra las reservas del público (app_config.bookings_enabled). */
export async function setBookingsOpen(_prev: SwitchState, formData: FormData): Promise<SwitchState> {
  const { supabase } = await requireAdmin();
  const open = formData.get("open");
  if (open !== "true" && open !== "false") {
    return { error: "Pedido inválido. Recargá la página y probá de nuevo." };
  }
  const { data, error } = await supabase
    .from("app_config")
    .update({ bookings_enabled: open === "true" })
    .eq("id", 1)
    .select("id");
  if (error || !data?.length) return { error: "No pudimos guardar el cambio. Probá de nuevo." };
  refresh();
  return { error: null };
}

export type ContactState = {
  values: ContactFields;
  errors: ContactErrors;
  error: string | null;
  saved: boolean;
};

/** WhatsApp e Instagram del Chimi. Se validan y normalizan acá; la base vuelve a controlar el formato. */
export async function saveContact(_prev: ContactState, formData: FormData): Promise<ContactState> {
  const { supabase } = await requireAdmin();
  const raw = {
    whatsapp: String(formData.get("whatsapp") ?? "").slice(0, 200),
    instagram: String(formData.get("instagram") ?? "").slice(0, 200),
  };
  const result = validateContact(raw);
  if (!result.ok) return { values: raw, errors: result.errors, error: null, saved: false };

  const { data, error } = await supabase.from("app_config").update(result.value).eq("id", 1).select("id");
  if (error || !data?.length) {
    return { values: raw, errors: {}, error: "No pudimos guardar los cambios. Probá de nuevo.", saved: false };
  }
  refresh();
  return { values: result.value, errors: {}, error: null, saved: true };
}

/** Las contraseñas nunca vuelven al navegador: el estado solo lleva errores y si se guardó. */
export type PasswordState = { errors: PasswordErrors; error: string | null; saved: boolean };

/**
 * Cambia la contraseña del admin logueado. Verifica la actual con un cliente aparte (sin cookies,
 * para no tocar la sesión abierta), la cambia y cierra las demás sesiones (otro celular, otra compu).
 */
export async function changePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const { supabase, user } = await requireAdmin();
  const field = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v.slice(0, 300) : "";
  };
  const result = validatePasswordChange({ current: field("current"), next: field("next"), confirm: field("confirm") });
  if (!result.ok) return { errors: result.errors, error: null, saved: false };
  if (!user.email) return { errors: {}, error: "Tu cuenta no tiene email. Cambiá la contraseña desde Supabase.", saved: false };

  const { url, anonKey } = supabaseEnv();
  const check = createPlainClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: wrong } = await check.auth.signInWithPassword({ email: user.email, password: result.value.current });
  if (wrong) {
    const tooMany = wrong.status === 429;
    return {
      errors: tooMany ? {} : { current: "La contraseña actual no es correcta." },
      error: tooMany ? "Demasiados intentos. Esperá unos minutos y probá de nuevo." : null,
      saved: false,
    };
  }
  // La sesión de la verificación no se usa: se cierra enseguida.
  await check.auth.signOut({ scope: "local" });

  const { error } = await supabase.auth.updateUser({ password: result.value.next });
  if (error) {
    if (error.code === "same_password") {
      return { errors: { next: "La contraseña nueva tiene que ser distinta de la actual." }, error: null, saved: false };
    }
    if (error.code === "weak_password") {
      return { errors: { next: "Supabase no acepta esa contraseña por débil. Probá con otra más larga." }, error: null, saved: false };
    }
    console.error("Cambio de contraseña falló", error.code, error.status);
    return { errors: {}, error: "No pudimos cambiar la contraseña. Probá de nuevo.", saved: false };
  }

  const { error: others } = await supabase.auth.signOut({ scope: "others" });
  if (others) console.error("No se cerraron las otras sesiones", others.code, others.status);
  return { errors: {}, error: null, saved: true };
}
