// Cuenta del admin: cambiar la contraseña desde Ajustes. El email no se cambia desde la app
// (Supabase pide confirmarlo por mail); se hace desde el panel de Supabase.

export type PasswordFields = { current: string; next: string; confirm: string };
export type PasswordErrors = Partial<Record<keyof PasswordFields, string>>;

/** Igual que scripts/create-admin.mjs. */
export const MIN_PASSWORD_LENGTH = 12;
/** Supabase guarda la contraseña con bcrypt, que solo usa los primeros 72 bytes. */
export const MAX_PASSWORD_BYTES = 72;

const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Controles del formulario, antes de hablar con Supabase. La contraseña actual se verifica aparte. */
export function validatePasswordChange(input: PasswordFields):
  | { ok: true; value: { current: string; next: string } }
  | { ok: false; errors: PasswordErrors } {
  const errors: PasswordErrors = {};
  const { current, next, confirm } = input;

  if (!current) errors.current = "Escribí tu contraseña actual.";
  else if (current.length > 200) errors.current = "La contraseña actual no es correcta.";

  if (!next) errors.next = "Escribí la contraseña nueva.";
  else if (next.length < MIN_PASSWORD_LENGTH) {
    errors.next = `La contraseña nueva tiene que tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  } else if (byteLength(next) > MAX_PASSWORD_BYTES) {
    errors.next = `La contraseña nueva es muy larga: hasta ${MAX_PASSWORD_BYTES} caracteres (sin tildes ni emojis).`;
  } else if (next.trim() !== next) {
    errors.next = "La contraseña nueva no puede empezar ni terminar con espacios.";
  } else if (current && next === current) {
    errors.next = "La contraseña nueva tiene que ser distinta de la actual.";
  }

  if (!errors.next && confirm !== next) errors.confirm = "Las dos contraseñas nuevas no coinciden.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { current, next } };
}
