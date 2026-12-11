// Clave de pagos (PAYMENT_SYNC_KEY): con ella el servidor llama a record_payment.
// Uso: npm run payments:key
//
// - Si .env.local ya tiene PAYMENT_SYNC_KEY, la usa; si no, genera una nueva y dice qué agregar.
// - Muestra el SQL para producción: solo el hash (la clave nunca va a la base).
// - Si la base de .env.local es la local, carga el hash ahí (con la service_role local).
//
// Para producción conviene generar una clave aparte: correr esto sin PAYMENT_SYNC_KEY en el
// entorno (`npm run payments:key -- --new`), cargar la clave en Vercel y el SQL en el SQL Editor.
import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const forceNew = process.argv.includes("--new");
const existing = process.env.PAYMENT_SYNC_KEY?.trim();
const reuse = !forceNew && existing && /^[0-9a-f]{64}$/.test(existing);
const key = reuse ? existing : randomBytes(32).toString("hex");
const hash = createHash("sha256").update(key).digest("hex");

if (reuse) {
  console.log("Usando PAYMENT_SYNC_KEY de .env.local.");
} else {
  console.log("Clave nueva. Guardala como variable de entorno (sin NEXT_PUBLIC_):\n");
  console.log(`PAYMENT_SYNC_KEY=${key}\n`);
}
console.log("SQL para cargar su hash en la base (SQL Editor de Supabase):\n");
console.log(`select public.set_payment_sync_key('${hash}');\n`);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url);
if (!forceNew && isLocal && serviceKey) {
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { error } = await db.rpc("set_payment_sync_key", { p_key_hash: hash });
  if (error) {
    console.error("No se pudo cargar el hash en la base local:", error.message);
    process.exit(1);
  }
  console.log(`Hash cargado en la base local (${url}).`);
  if (!reuse) console.log("Agregá la línea PAYMENT_SYNC_KEY de arriba a .env.local y reiniciá npm run dev.");
} else if (!isLocal) {
  console.log("La base de .env.local no es la local: no se cargó nada. Corré el SQL a mano.");
}
