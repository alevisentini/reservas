# CHIMITUR

PWA para reservas de paseos guiados y salidas de "El Chimi Santafesino" (Santa Fe, Argentina).
La especificación funcional está en `ESPECIFICACION.md`: leerla antes de cualquier tarea y no inventar reglas que no estén ahí. Si algo está "pendiente de decisión", preguntar.

## Stack

- Next.js (App Router) + TypeScript
- Supabase: Postgres, Auth (solo el admin), Storage (fotos públicas, comprobantes privados)
- Despliegue en Vercel
- Tailwind CSS

## Comandos

Proyecto en `C:\laragon\www\reservas` (disco local; no trabajar en la unidad de red U:, `node_modules` ahí es inutilizable).

- Base local (Docker Desktop abierto): `npm run db:start` / `npm run db:stop`. `npx supabase status` muestra URL y claves.
- Aplicar solo las migraciones nuevas, **sin borrar datos**: `npx supabase migration up --local`. Usar esto por defecto.
- Aplicar migraciones desde cero: `npm run db:reset`. **Borra toda la base local, incluido el admin y los datos de prueba del usuario**: usarlo solo si hace falta y avisando antes; después correr `npm run create-admin`.
- Crear el admin: completar `.env.local` (ver `.env.example`) y `npm run create-admin`
- Desarrollo: `npm run dev`
- Tests: `npm test` (los de base corren solo contra Supabase local)
- Smoke tests e2e (Playwright): `npm run test:e2e` (proyectos celular, iphone con WebKit y escritorio; la primera vez, `npx playwright install chromium webkit`). Solo contra Supabase local (se frenan si `.env.local` apunta a otra base); levantan `npm run dev` si no está corriendo. Un smoke test por flujo principal de `docs/flujos.md` (`tests/e2e/admin/a1-…spec.ts`); al sumar un flujo, sumar su test.
- Lint y tipos: `npm run lint` y `npm run typecheck`
- Mail de confirmación: variables `SMTP_*` y `MAIL_FROM` (ver `.env.example`). En la PC los mails van a Mailpit de Supabase local (`http://127.0.0.1:54324`), nunca a personas reales.
- Clave de pagos (`PAYMENT_SYNC_KEY`): `npm run payments:key` (la crea o usa la de `.env.local` y carga su hash en la base local). Mercado Pago: `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` y `SITE_URL` (ver `.env.example`).

Next.js 16: el middleware se llama **proxy** (`src/proxy.ts`). Ante dudas de API, leer `node_modules/next/dist/docs/` (ver `AGENTS.md`).

## Forma de trabajo

- Un cambio chico por vez, siguiendo las fases de `ESPECIFICACION.md`. No avanzar de fase sin que se pida.
- Antes de un cambio grande, explicar el plan en pocas líneas y esperar confirmación.
- Commits chicos y descriptivos en git.
- Migraciones de base de datos versionadas en el repo. No cambiar la base a mano.
- El esquema está documentado en `docs/base-de-datos.md`: al agregar una migración, actualizarlo en el mismo commit. Si cambian tablas o relaciones, actualizar también `docs/diagramas/base-de-datos.mmd` y correr `npm run docs:diagrams` (GitHub no dibuja bien los bloques Mermaid: los documentos muestran el `.svg`).
- Sin dependencias nuevas sin justificarlas.

## Reglas críticas (con tests obligatorios)

1. **Cupo:** disponible = cupo total − participantes de reservas *confirmadas*. Las pendientes no descuentan.
2. La aprobación de una reserva debe ser **atómica** en la base (transacción o función SQL con bloqueo). Dos aprobaciones simultáneas nunca pueden superar el cupo. Test de concurrencia obligatorio.
3. Si un participante es menor, la reserva requiere el DNI de un adulto responsable. Validar en servidor, no solo en el formulario.
4. Una reserva confirmada no se modifica sin dejar registro de quién y cuándo.

## Seguridad y privacidad

- DNI, aclaraciones (salud/alimentación), teléfonos y datos de pago: **solo accesibles por el admin**. Row Level Security activado en todas las tablas.
- Bucket de comprobantes **privado**; acceso con URLs firmadas de vida corta.
- Nunca exponer datos de participantes en páginas, APIs ni logs públicos.
- Secretos solo en variables de entorno. Nunca en el repo.
- Validar todo input en el servidor (tipos, largos, formato de DNI, tamaño y tipo de archivo del comprobante).
- No guardar ni procesar datos de tarjetas. El pago es con Checkout Pro de Mercado Pago (ver `ESPECIFICACION.md` sección 6): la persona paga en Mercado Pago, no en la app.
- Mercado Pago: Access Token y secreto del webhook solo en variables de entorno del servidor. Verificar la firma del webhook. El estado y el monto de un pago se consultan siempre a la API de Mercado Pago; nunca se confía en el cuerpo del aviso ni en los parámetros de la URL de vuelta. Registrar cada pago una sola vez (idempotente).

## Marca y diseño

Referencia visual y base de código: `docs/maqueta.html` (frontend existente aprobado por el Chimi). Respetar su estética.

Paleta (valores reales, tomados de las variables CSS de la maqueta):
- `--rojo` `#C8281C` (bandera/logo), `--rojo-osc` `#A31F15`
- `--celeste` `#7BAADF` (agua del puente), `--oro` `#FFC72C` (óvalo de fecha)
- `--azul` `#1A1F7A` (sombra del logo, títulos), `--crema` `#FCEFDD` (letras del logo)
- `--papel` `#FFF8EE` (fondo), `--tinta` `#1B1A33` (texto), `--gris` `#5E5C73`, `--linea` `#E6D9C6`, `--ok` `#1F7A4C`

Tipografías (Google Fonts):
- `--display`: Bungee Inline (títulos grandes con sombra azul escalonada)
- `--titulo`: Bungee (títulos de tarjeta, botones, etiquetas)
- `--mano`: Caveat Brush (detalles manuscritos, como "con el Chimi")
- `--body`: Rubik 400/500/600/700 (texto corrido)

Lineamientos:
- Ícono: el Puente Colgante en línea, rojo/amarillo, con agua en azul claro.
- Las tipografías están definidas arriba. No reemplazarlas.
- **Mobile-first**: la mayoría entra desde Instagram en el celular. Diseñar primero para 360–430 px.
- Contraste: texto chico (fecha, hora, "con el Chimi") debe ser legible al sol. Mínimo 4.5:1 y no menos de 14 px en texto informativo.
- Botones y zonas táctiles de al menos 44 px.
- Cada salida usa su foto; la ilustración del puente es solo el fallback.

## Idioma y tono

- Interfaz en español rioplatense, con voseo ("Elegí tu salida", "Reservá tu lugar").
- Tono cercano y con humor santafesino, pero los mensajes de error y pago, claros y directos.
- Fechas en formato argentino (día/mes), hora de Argentina (UTC−3), importes en pesos (`$4.500`).
- Código, nombres de tablas y variables en inglés. Textos visibles al usuario en español.

## Frontend existente (`docs/maqueta.html`)

El archivo es una app de una sola página (JS plano, sin framework) que ya trae pantallas completas: cartelera, detalle, formulario de reserva con asistentes, pantalla de pago con subida de comprobante, ticket, y panel de admin (propuestas, reservas, ajustes, exportar CSV). Hoy corre en **modo demo** (`demoAPI()`, datos en memoria) porque `CONFIG.SUPABASE_URL` y `SUPABASE_ANON_KEY` están vacíos.

Cuando se configura Supabase, el frontend espera este contrato (no cambiarlo sin migrar el frontend):
- Tablas: `config` (fila `id=1`: alias, titular, cvu, minutos_pago, whatsapp, instagram, bio), `propuestas`, `reservas`, `asistentes`.
- RPC: `ocupacion()` y `crear_reserva(p_propuesta, p_tel, p_email, p_asistentes)`.
- Edge Function: `validar-comprobante` (recibe `id`, `token`, imagen; devuelve `estado`, `checks`, `motivo`).
- Storage: bucket público `fotos`, bucket privado `comprobantes` (URLs firmadas de 10 min).
- Auth: email y contraseña del admin.

### Diferencias con `ESPECIFICACION.md` (resueltas: manda la especificación)
El modelo de datos de la maqueta no alcanza. En estos puntos se sigue `ESPECIFICACION.md` y se adapta el frontend:
1. **Propuesta vs. salida:** entidades separadas. Una propuesta tiene una o más salidas (fecha, hora, cupo, estado). El admin puede duplicar una salida o generar varias de una vez.
2. **Tarifas:** libres, por salida (no las columnas fijas `precio_*` de la maqueta).
3. **Cupo:** solo descuentan las reservas confirmadas. Las pendientes no retienen lugar; `minutos_pago` de la maqueta no se usa.
4. **Pago:** con Checkout Pro de Mercado Pago y confirmación automática (decisión de la fase 4). No hay comprobante ni `validar-comprobante`; las pantallas de alias y comprobante de la maqueta no se usan.
5. **Menores:** fecha de nacimiento por participante; si hay un menor, la reserva exige el DNI de un adulto responsable. Validar también en servidor.

### Seguridad: puntos a corregir
- `ADMIN_EMAIL` está en el cliente y `sesion()` solo compara el email en el navegador. Eso **no es seguridad**: toda restricción de admin debe vivir en políticas RLS y en la Edge Function.
- `reservas`, `asistentes` (DNI, notas) y `config` de escritura: solo admin. `crear_reserva` debe ser la única forma de insertar reservas desde el público.
- `ocupacion()` solo devuelve conteos, nunca datos de personas.
- La clave anon de Supabase puede estar en el cliente, la `service_role` jamás.
- El `token` de la reserva debe ser impredecible y validarse en `validar-comprobante`.
- Datos de ejemplo (alias `tu.alias.mp`, titular) y `ADMIN_EMAIL`: reemplazar por los reales vía configuración.