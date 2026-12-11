"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { validateContact, type ContactErrors, type ContactFields } from "@/lib/settings";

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
