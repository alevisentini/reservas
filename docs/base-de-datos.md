# Base de datos de CHIMITUR

Esquema de Postgres (Supabase) tal como queda después de las migraciones de `supabase/migrations/`.
Las reglas de negocio están en [`ESPECIFICACION.md`](../ESPECIFICACION.md); los recorridos de pantalla, en [`flujos.md`](flujos.md).

- **Fuente de verdad:** las migraciones. Este documento las describe; si difieren, mandan las migraciones (y hay que corregir este archivo).
- **Al agregar una migración**, actualizar este documento en el mismo commit.
- **Cambios:** siempre con una migración nueva, nunca a mano. Local: `npx supabase migration up --local`. Producción: SQL Editor (ver `CLAUDE.md`).
- **Nombres:** tablas y columnas en inglés; los mensajes de error que devuelven las funciones están en español porque llegan a la pantalla del admin.
- **Fechas:** `timestamptz` (instante absoluto). La app las muestra en hora de Argentina (UTC−3).
- **Importes:** pesos enteros (`integer`), sin centavos. `0` = gratuita.

> El contrato de `docs/maqueta.html` (tablas `config`, `propuestas`, `reservas`, `asistentes`, RPC `crear_reserva`) es el de la maqueta original. La base real usa los nombres de este documento.

## Diagrama

![Diagrama de la base de datos: tablas, columnas principales y relaciones](diagramas/base-de-datos.svg)

Fuente del diagrama: [`diagramas/base-de-datos.mmd`](diagramas/base-de-datos.mmd) (Mermaid). Al cambiar tablas o relaciones, editar ese archivo y correr `npm run docs:diagrams`, que vuelve a dibujar el `.svg`. Se muestra como imagen porque GitHub no siempre dibuja los bloques Mermaid.

`outing_audit.outing_id` y `booking_audit.booking_id` **no** son claves foráneas a propósito: el registro tiene que sobrevivir aunque la salida o la reserva se borre.

## Tipos

| Tipo | Valores | Uso |
|---|---|---|
| `outing_status` | `draft`, `published`, `closed`, `cancelled` | Estado de una salida. **Borrador:** solo la ve el admin. **Publicada:** en cartelera, acepta reservas. **Cerrada:** se sigue viendo pero no acepta reservas nuevas. **Cancelada:** final, sale de la cartelera. |
| `booking_status` | `pending`, `confirmed`, `rejected`, `cancelled` | Estado de una reserva (ver especificación, sección 4). Solo `confirmed` ocupa cupo. |

## Tablas

Todas tienen Row Level Security activado. "Admin" = usuario autenticado que figura en `admins` (función `is_admin()`); "público" = rol `anon` (sin sesión).

### `admins`
Usuarios de Supabase Auth con permiso de administrador. Hoy hay uno solo (el Chimi).

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `user_id` | uuid | PK, FK → `auth.users` (se borra en cascada) | Usuario de Auth. |
| `created_at` | timestamptz | default `now()` | Alta. |

- **Acceso:** cada usuario autenticado ve solo su propia fila. Nadie escribe desde la API: el admin se crea con la `service_role` (`npm run create-admin`).

### `app_config`
Configuración general del sitio. **Una sola fila** (`id = 1`, creada por la migración).

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | smallint | PK, siempre `1` | Fuerza la fila única. |
| `transfer_alias` | text | ≤ 60 | Alias para la transferencia. Sin uso desde la fase 4 (el pago es con Mercado Pago). |
| `transfer_holder` | text | ≤ 120 | Titular de la cuenta. Sin uso desde la fase 4. |
| `cvu` | text | vacío o 22 dígitos | CVU/CBU. Sin uso desde la fase 4. |
| `whatsapp` | text | vacío o 8 a 15 dígitos | Número de WhatsApp del Chimi (para el botón de aviso). |
| `instagram` | text | ≤ 60 | Usuario de Instagram. |
| `bio` | text | ≤ 1000 | Texto de presentación. |
| `bookings_enabled` | boolean | default `false` | **Interruptor de reservas.** Si es `false`, `create_booking` rechaza toda reserva, `payment_block` no deja pagar y la app no muestra "Reservar". Nace cerrado; el admin lo abre en Ajustes. |
| `updated_at` | timestamptz | automático | Última modificación. |

- **Acceso:** lectura pública (no hay datos de clientes). Solo el admin la modifica; nadie inserta ni borra.
- **Pantalla:** el admin abre o cierra las reservas y edita `whatsapp` e `instagram` en **Ajustes** (`/admin/ajustes`, flujo A11 de `flujos.md`). La app guarda el WhatsApp solo con números y el Instagram como usuario, sin `@` ni link. `transfer_alias`, `transfer_holder`, `cvu` y `bio` no se usan y no tienen pantalla.
- En local, los tests abren las reservas y las vuelven a cerrar.

### `proposals` (propuestas)
El "formato" de una salida: qué es, dónde se encuentra la gente, qué incluye. Ej.: "Una noche en el cementerio".

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `title` | text | 1 a 120 | Título. |
| `short_description` | text | ≤ 300 | Bajada para la tarjeta de la cartelera. |
| `long_description` | text | ≤ 5000 | Descripción completa del detalle. |
| `meeting_point` | text | ≤ 300 | Punto de encuentro. |
| `includes` | text | ≤ 1000 | Qué incluye. |
| `what_to_bring` | text | ≤ 1000 | Qué llevar. |
| `notes` | text | ≤ 2000 | Observaciones. |
| `cancellation_policy` | text | 1 a 2000, default el texto de 24 h | Política de cancelación de la propuesta (`ESPECIFICACION.md`, sección 6 ter). Cada reserva guarda una copia al reservar. |
| `manual_free_approval` | boolean | default `false` | Si es `true`, las reservas sin cargo de esta propuesta quedan pendientes para que las apruebe el admin. Si es `false`, `create_booking` las confirma al reservar (`ESPECIFICACION.md`, sección 6 quinquies). |
| `cover_photo_path` | text | ≤ 300, opcional | Ruta en el bucket `photos` de la foto de portada (siempre una de su galería). |
| `created_at`, `updated_at` | timestamptz | `updated_at` automático | |

- **Borrar:** solo si no tiene salidas (la clave foránea de `outings` lo impide). Sus fotos se borran en cascada; los archivos del bucket los saca la app.
- **Acceso:** el público ve las propuestas que tienen al menos una salida publicada o cerrada. El admin, todas.

### `proposal_photos` (galería)
Fotos de una propuesta, en orden. Una de ellas es la portada (`proposals.cover_photo_path`).

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `proposal_id` | uuid | FK → `proposals` (en cascada) | |
| `path` | text | ≤ 300 | Ruta en el bucket `photos`: `proposals/<id de la propuesta>/<archivo>`. |
| `position` | smallint | default 0 | Orden en la galería (0 = primera). |
| `created_at` | timestamptz | | |

- **Índice:** `(proposal_id, position)`.
- **Máximo:** 12 fotos por propuesta (lo controla `add_proposal_photo`).
- **Escritura:** la app usa siempre las funciones `add_proposal_photo`, `reorder_proposal_photos` y `delete_proposal_photo`, que mantienen límite, orden y portada en una transacción.
- **Acceso:** igual que `proposals`.

### `outings` (salidas)
Una fecha concreta de una propuesta, con su cupo y estado.

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `proposal_id` | uuid | FK → `proposals` (restrict) | Propuesta a la que pertenece. |
| `starts_at` | timestamptz | | Fecha y hora de inicio. |
| `capacity` | integer | 1 a 10.000 | Cupo total. |
| `status` | `outing_status` | default `draft` | Estado. |
| `cancellation_reason` | text | opcional, 1 a 300, **solo si está cancelada** | Motivo que escribe el admin al cancelar ("por lluvia"). Lo ven quienes reservaron: va en el aviso por mail y en la página de la reserva. |
| `created_at`, `updated_at` | timestamptz | `updated_at` automático | |

- **Índices:** `(proposal_id)`, `(status, starts_at)` (para la cartelera).
- **Triggers:**
  - `outings_capacity_check`: el cupo no puede bajar por debajo de los participantes confirmados.
  - `outings_publish_check`: para pasar a publicada hace falta al menos una tarifa y una fecha futura.
  - `outings_audit`: cada cambio o borrado queda en `outing_audit`.
  - `outings_touch`: actualiza `updated_at`.
- **Borrar:** la base lo impide si tiene reservas. Que además sea un borrador lo controla la app.
- **Cupo disponible** = `capacity` − participantes de reservas `confirmed` (función `outing_availability`).
- **Acceso:** el público ve las publicadas y cerradas. El admin, todas.

### `fares` (tarifas)
Precios de una salida, por participante. Ej.: Adulto $7.000, Menor $4.500, Bebé gratuita.

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `outing_id` | uuid | FK → `outings` (en cascada) | |
| `name` | text | 1 a 60 | Nombre de la tarifa. |
| `price` | integer | 0 a 10.000.000 | Pesos enteros. `0` se muestra como "Gratuita". |
| `position` | smallint | default 0 | Orden en pantalla. |
| `created_at` | timestamptz | | |

- **Índice:** `(outing_id, position)`.
- **Trigger:** `fares_audit`. Altas, cambios y bajas quedan en `outing_audit`, con el id de la salida.
- **Borrar:** no se puede si algún participante la eligió. La base lo impide con la clave foránea, y `save_outing` lo avisa con un mensaje claro.
- **Precio con reservas:** el precio se puede cambiar, pero **no** recalcula el `total_amount` de reservas existentes.
- **Acceso:** el público ve las tarifas de salidas publicadas o cerradas. El admin, todas.

### `bookings` (reservas) — datos sensibles
El pedido de lugares de una persona de contacto para una salida.

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `outing_id` | uuid | FK → `outings` (restrict) | Salida reservada. |
| `contact_name` | text | 1 a 120 | Nombre y apellido del contacto. |
| `contact_phone` | text | 8 a 15 dígitos | Teléfono/WhatsApp, solo números. |
| `contact_email` | text | ≤ 254, formato de email | Obligatorio para las reservas nuevas desde el 18/12 (lo exige `create_booking`); las anteriores pueden no tenerlo, por eso la columna admite vacío. |
| `status` | `booking_status` | default `pending` | |
| `total_amount` | integer | ≥ 0 | Total en pesos al momento de reservar. `0` = sin pago (no pasa por Mercado Pago; la aprueba el admin). |
| `guardian_dni` | text | opcional, 7 u 8 dígitos | DNI del adulto responsable cuando hay menores. |
| `access_token_hash` | text | obligatorio | Hash del código secreto que recibe quien reserva para ver su reserva y pagarla. El código en sí no se guarda. |
| `receipt_path` | text | opcional, ≤ 300 | Ruta del comprobante en el bucket privado `receipts`. Sin uso desde la fase 4. |
| `receipt_uploaded_at` | timestamptz | opcional | Cuándo llegó el comprobante. Sin uso desde la fase 4. |
| `operation_number` | text | opcional, 1 a 60, **único** | Número de operación de la transferencia. Sin uso desde la fase 4 (los pagos van en `payments`). |
| `rejection_reason` | text | ≤ 500, **obligatorio si está rechazada** | Motivo del rechazo. |
| `admin_notes` | text | ≤ 2000 | Notas internas del admin. |
| `confirmed_at` | timestamptz | opcional | Cuándo se confirmó. Lo pone el trigger `bookings_confirm_check`. |
| `confirmed_by` | uuid | FK → `auth.users`, opcional | Quién la aprobó. Vacío si la confirmó un pago de Mercado Pago (sin sesión). |
| `cancellation_policy` | text | opcional, ≤ 2000 | Copia de la política de cancelación de la propuesta al reservar: la que aceptó quien reservó. La pone el trigger `bookings_cancellation_policy`; no se edita. Vacía en las reservas anteriores a la migración `20261215010000`. |
| `created_at`, `updated_at` | timestamptz | `updated_at` automático | |

- **Índices:** `(outing_id, status)` (cupo), `(status, receipt_uploaded_at)` (bandeja del admin).
- **Triggers:**
  - `bookings_confirm_check`: al pasar a confirmada (o mover una confirmada a otra salida), bloquea la salida y controla el cupo. Ver "Confirmar una reserva" abajo.
  - `bookings_cancellation_policy`: al crear, copia la política de la propuesta de la salida (ignora lo que venga); al modificar, deja la copia como estaba.
  - `bookings_audit` (cambios y bajas a `booking_audit`), `bookings_touch`.
- **Acceso:** **solo el admin**. El público no tiene ningún permiso sobre la tabla: crea reservas únicamente con la función `create_booking`, y no puede leerlas después. Se confirman con `approve_booking` (admin) o con un pago aprobado (`record_payment`); se rechazan con `reject_booking` y se cancelan con `cancel_booking` (admin). El admin edita `admin_notes` directo (queda en `booking_audit`).
- **"Pagada sin lugar"** no es un estado: es una reserva `pending` con algún pago `approved` en `payments`.
- **`guardian_dni`** solo se guarda si la reserva tiene algún menor; si no, queda vacío aunque llegue.

### `participants` (participantes) — datos sensibles
Cada persona que asiste, dentro de una reserva.

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `booking_id` | uuid | FK → `bookings` (en cascada) | |
| `full_name` | text | 1 a 120 | Nombre y apellido. |
| `dni` | text | 7 u 8 dígitos | DNI, solo números. |
| `fare_id` | uuid | FK → `fares` (restrict) | Tarifa elegida. |
| `birth_date` | date | posterior a 1900-01-01 | Para saber si es menor (el DNI no lo dice). |
| `notes` | text | ≤ 1000 | Aclaraciones: alimentación, salud, movilidad. |
| `position` | smallint | default 0 | Orden en que se cargó en la reserva (0 = primero). Todos se insertan juntos, con el mismo `created_at`. |
| `created_at` | timestamptz | | |

- **Índice:** `(booking_id)`.
- **Trigger:** `participants_audit`. Cambios y bajas quedan en `booking_audit`, con el id de la reserva.
- **Acceso:** **solo el admin**.

### `payments` (pagos de Mercado Pago) — datos sensibles
Cada pago de Mercado Pago de una reserva, tal como lo devolvió la API de Mercado Pago. Una reserva puede tener varios (un intento rechazado y otro aprobado, o un pago de más).

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `id` | uuid | PK | |
| `booking_id` | uuid | FK → `bookings` (restrict) | Reserva pagada. Una reserva con pagos no se puede borrar. |
| `mp_payment_id` | text | 1 a 20 dígitos, **único** | Número de pago de Mercado Pago. Cada pago se registra una sola vez. |
| `status` | text | `pending`, `approved`, `authorized`, `in_process`, `in_mediation`, `rejected`, `cancelled`, `refunded`, `charged_back` | Estado según Mercado Pago (se actualiza con cada consulta). |
| `status_detail` | text | ≤ 100 | Detalle de Mercado Pago (p. ej. `accredited`, `cc_rejected_insufficient_amount`). |
| `amount` | numeric(12,2) | ≥ 0 | Monto cobrado. |
| `currency` | text | 3 letras mayúsculas | Moneda (`ARS`). |
| `payment_method` | text | ≤ 50 | Medio de pago (p. ej. `visa`, `account_money`). |
| `approved_at` | timestamptz | opcional | Cuándo se aprobó. |
| `created_at`, `updated_at` | timestamptz | `updated_at` automático | |

- **Índice:** `(booking_id)`.
- **Acceso:** el admin lee. Nadie escribe desde la API, ni el admin: solo `record_payment`.

### `confirmation_emails` (mail de confirmación)
Un registro por reserva con el estado del mail de confirmación (`ESPECIFICACION.md`, sección 6 bis) y el hash del código del link "Ver mi reserva" del mail.

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `booking_id` | uuid | PK, FK → `bookings` (cascade) | Reserva. Uno a uno. |
| `status` | text | `sending`, `sent`, `failed` | Se está mandando, salió o falló. Un `sending` de más de 2 minutos se considera trabado y se puede volver a tomar. |
| `link_token_hash` | text | sha256 en hexadecimal | Hash del código secreto del link del mail. El código no se guarda. Al reenviar se reemplaza: el link del mail anterior deja de andar. |
| `attempts` | integer | ≥ 1 | Veces que se tomó el envío. |
| `sent_at` | timestamptz | opcional | Cuándo salió por última vez. |
| `updated_at` | timestamptz | | Último cambio. |

- **Acceso:** el admin lee (ficha de la reserva). Nadie escribe desde la API: solo `claim_confirmation_email` y `finish_confirmation_email`.
- No está en `booking_audit`: es el estado de un envío, no un cambio de la reserva.

### `cancellation_emails` (aviso de cancelación de la salida)
Un registro por reserva con el estado del aviso por mail que sale cuando el admin cancela la salida (`ESPECIFICACION.md`, sección 6 quater) y el hash del código del link "Ver mi reserva" del aviso. Mismas columnas y reglas que `confirmation_emails`.

| Columna | Tipo | Reglas | Descripción |
|---|---|---|---|
| `booking_id` | uuid | PK, FK → `bookings` (cascade) | Reserva. Uno a uno. |
| `status` | text | `sending`, `sent`, `failed` | Se está mandando, salió o falló. Un `sending` de más de 2 minutos se considera trabado. |
| `link_token_hash` | text | sha256 en hexadecimal | Hash del código secreto del link del aviso. Al reenviar se reemplaza. |
| `attempts` | integer | ≥ 1 | Veces que se tomó el envío. |
| `sent_at` | timestamptz | opcional | Cuándo salió por última vez. |
| `updated_at` | timestamptz | | Último cambio. |

- **Acceso:** el admin lee (ficha de la reserva). Nadie escribe desde la API: solo `claim_cancellation_email` y `finish_cancellation_email`.
- No está en `booking_audit`.

### `private.payment_sync_key` (clave de pagos)
Hash SHA-256 de la clave con la que el servidor llama a `record_payment` (y a las funciones del mail de confirmación). Una sola fila (`id = 1`). Está en el esquema `private`, que la API de Supabase no expone: nadie la lee ni la escribe desde la API. Se carga con `set_payment_sync_key` (ver "Clave de pagos" abajo).

### `booking_audit` (registro de reservas)
Quién y cuándo cambió una reserva o sus participantes (regla crítica 4 de `CLAUDE.md`).

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | bigint (identity) | PK. |
| `booking_id` | uuid | Reserva afectada (sin FK, para sobrevivir al borrado). |
| `table_name` | text | `bookings` o `participants`. |
| `action` | text | `update` o `delete`. |
| `changed_by` | uuid | Usuario de Auth que hizo el cambio (`auth.uid()`); vacío si fue un proceso sin sesión. |
| `changed_at` | timestamptz | Cuándo. |
| `old_data`, `new_data` | jsonb | Fila completa antes y después. |

- **Índice:** `(booking_id, changed_at)`.
- Las altas no se registran: la reserva ya guarda su `created_at`.
- **Acceso:** el admin lee. Nadie inserta, modifica ni borra desde la API: solo escriben los triggers.

### `outing_audit` (registro de salidas y tarifas)
Igual que `booking_audit`, para salidas y tarifas. Sirve, por ejemplo, para saber quién movió la fecha de una salida con reservas confirmadas.

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | bigint (identity) | PK. |
| `outing_id` | uuid | Salida afectada (sin FK). |
| `table_name` | text | `outings` o `fares`. |
| `action` | text | `insert` (solo tarifas), `update` o `delete`. |
| `changed_by`, `changed_at`, `old_data`, `new_data` | | Como en `booking_audit`. |

- **Índice:** `(outing_id, changed_at)`.
- Guardar una salida sin cambios no escribe en el registro: `save_outing` solo actualiza lo que cambió.
- **Acceso:** el admin lee. Solo escriben los triggers.

## Funciones que llama la app (RPC)

Las funciones del admin son `security invoker`: corren con los permisos de quien llama, así que además de su chequeo explícito de `is_admin()` siguen valiendo las políticas RLS. Todas fijan `search_path = ''` para no depender del esquema por defecto.

| Función | Quién | Qué hace |
|---|---|---|
| `is_admin()` → boolean | público y admin | Dice si el usuario actual está en `admins`. Es `security definer`: lee `admins` sin exponerla. La usan las políticas RLS. |
| `outing_availability()` → (outing_id, capacity, confirmed, available) | público y admin | Cupo de cada salida publicada o cerrada: total, confirmados y disponibles. **Solo conteos, nunca datos de personas.** Es `security definer` porque el público no puede leer reservas. Es la única fórmula de cupo: la usan `upcoming_outings` y `create_booking`. |
| `upcoming_outings(p_proposal_id?)` → (outing_id, proposal_id, starts_at, status, available, bookable) | público y admin | Próximas salidas de la cartelera: publicadas o cerradas, con fecha futura, ordenadas por fecha; opcionalmente de una sola propuesta. `bookable` = publicada y con lugar (la misma regla que aplica `create_booking`; el interruptor general se lee aparte en `app_config`). Solo conteos. |
| `create_booking(p_outing_id, p_contact_name, p_contact_phone, p_contact_email, p_participants, p_guardian_dni, p_consent)` → jsonb | público y admin | **Única forma de crear una reserva.** Ver "Reglas de `create_booking`" abajo. Devuelve `{booking_id, status, access_token, total_amount}` (`status` es `confirmed` si se confirmó sola por ser sin cargo). |
| `booking_summary(p_booking_id, p_token)` → jsonb | público y admin | Resumen de una reserva para quien la hizo (página `/reserva/[id]`). Solo responde si el `sha256` de `p_token` coincide con `access_token_hash` o con el `link_token_hash` del mail de confirmación (`confirmation_emails`) o del aviso de cancelación (`cancellation_emails`); si no, o si la reserva no existe, devuelve `null` (no distingue los dos casos). Devuelve estado, total, nombre del contacto, el pago que define cómo sigue (`payment`: estado y detalle de Mercado Pago; uno aprobado si hay, si no uno en revisión, si no el último: el mismo orden que `payment_block`), si se puede pagar (`pay_block`, de `payment_block`), el motivo de rechazo (solo si está rechazada), la política de cancelación de la reserva (`cancellation_policy`, la copia), la salida (fecha, estado, motivo de la cancelación si está cancelada, título y punto de encuentro de la propuesta) y los participantes con su nombre y tarifa, en el orden de las tarifas y, dentro de cada una, en el orden en que se cargaron (`position`). **Nunca** devuelve DNI, nacimientos, aclaraciones, teléfono, email ni notas del admin. |
| `record_payment(p_key, p_mp_payment_id, p_booking_id, p_status, p_status_detail, p_amount, p_currency, p_payment_method, p_approved_at)` → jsonb | el servidor (con la clave de pagos) | Registra un pago de Mercado Pago y, si quedó aprobado, intenta confirmar la reserva. Ver "Reglas de `record_payment`" abajo. |
| `claim_confirmation_email(p_key, p_booking_id, p_link_token_hash, p_resend)` → jsonb | el servidor (con la clave de pagos) o el admin | "Toma" el envío del mail de confirmación una sola vez, con la reserva bloqueada. Devuelve `{result}`: `claimed` (con email, nombre del contacto, total, fecha, título, punto de encuentro, política de cancelación de la reserva y cantidad de personas; **nunca** DNI, teléfono ni aclaraciones), `already_sent` (salvo `p_resend`, el "Reenviar" del admin), `in_progress` (otro pedido lo está mandando), `not_confirmed`, `no_email` o `unknown_booking`. Guarda `p_link_token_hash` como el código del link. Errores: `42501` sin clave ni admin, `22023` si el hash no es sha256 en hexadecimal. |
| `finish_confirmation_email(p_key, p_booking_id, p_link_token_hash, p_sent)` | el servidor (con la clave de pagos) o el admin | Anota si el mail salió (`sent`, con `sent_at`) o falló (`failed`). Solo si el envío sigue tomado con ese mismo código: no pisa uno posterior. |
| `claim_cancellation_email(p_booking_id, p_link_token_hash, p_resend)` → jsonb | admin | "Toma" el envío del aviso de cancelación de la salida una sola vez, con la reserva bloqueada. Devuelve `{result}`: `claimed` (con email, nombre del contacto, fecha, título, motivo, cantidad de personas y `paid`, si tiene un pago aprobado; **nunca** DNI, teléfono ni aclaraciones), `already_sent` (salvo `p_resend`), `in_progress`, `outing_not_cancelled`, `not_active` (la reserva estaba rechazada o cancelada y nunca recibió el aviso; una que lo recibió se puede reenviar aunque después se cancele), `no_email` o `unknown_booking`. Errores: `42501` si no es el admin, `22023` si el hash no es sha256 en hexadecimal. |
| `finish_cancellation_email(p_booking_id, p_link_token_hash, p_sent)` | admin | Como `finish_confirmation_email`, para el aviso de cancelación. |
| `private.server_or_admin(p_key)` → boolean | interna (esquema no expuesto) | Admin logueado, o `p_key` cuyo sha256 coincide con `private.payment_sync_key`. La usan las dos funciones del mail. |
| `approve_booking(p_booking_id)` | admin | Aprueba una reserva **pendiente**. El cupo lo controla el trigger `bookings_confirm_check`. Errores: `CH001` (no existe o no está pendiente), `CH002` (faltan lugares), `CH003` (salida cancelada o en borrador). |
| `reject_booking(p_booking_id, p_reason)` | admin | Rechaza una reserva **pendiente** con un motivo, que ve quien reservó (de 1 a 500 caracteres, sin espacios en los extremos ni caracteres de control). Errores `CH001`: sin motivo, motivo largo, no existe o no está pendiente. Si tenía un pago aprobado, el dinero se devuelve desde Mercado Pago. |
| `cancel_booking(p_booking_id)` | admin | Cancela una reserva **pendiente o confirmada** y libera sus lugares. Error `CH001`: no existe, o ya está rechazada o cancelada. Las devoluciones se hacen desde Mercado Pago. |
| `payment_block(p_booking_id)` → text | interna (sin permiso desde la API) | Si una reserva se puede pagar ahora: `null`, o el motivo. Ver "Cuándo se puede pagar" abajo. La usa `booking_summary`. |
| `set_payment_sync_key(p_key_hash)` | solo `service_role` y SQL Editor | Carga o cambia el hash de la clave de pagos. |
| `outing_confirmed_counts()` → (outing_id, confirmed) | admin | Participantes confirmados por salida, para el panel. |
| `save_outing(p_outing_id, p_proposal_id, p_starts_at, p_capacity, p_fares)` → uuid | admin | Crea (`p_outing_id` nulo, nace en borrador) o edita una salida **con sus tarifas** en una transacción. `p_fares` es un JSON `[{id?, name, price}]` en orden. Ver "Reglas de `save_outing`" abajo. |
| `duplicate_outing(p_outing_id, p_starts_at[])` → setof uuid | admin | Copia una salida con sus tarifas a 1–60 fechas, todo o nada. Rechaza fechas vacías o repetidas. Las copias nacen en borrador y sin reservas. Las fechas pasadas las filtra la app antes de llamarla. |
| `add_proposal_photo(p_proposal_id, p_path)` | admin | Agrega una foto. Bloquea la propuesta para que dos subidas a la vez no pasen de 12 ni repitan posición. Exige que la ruta sea `proposals/<id>/…`. Si la propuesta no tenía portada, esta pasa a serlo. |
| `reorder_proposal_photos(p_proposal_id, p_ids[])` | admin | Reordena la galería. Recibe todos los ids en el orden nuevo; si la galería cambió mientras tanto, rechaza. |
| `delete_proposal_photo(p_photo_id)` → text | admin | Borra la foto. Si era la portada, la portada pasa a la primera que quede. Devuelve la ruta para que la app saque el archivo del bucket. |

**Reglas de `save_outing`**
- Rechaza:
  - fecha vacía o pasada;
  - cupo fuera de 1 a 10.000;
  - más de 20 tarifas;
  - tarifas con id repetido o de otra salida;
  - una propuesta que no coincide con la salida.
- No edita salidas canceladas ni pasadas.
- Una salida publicada o cerrada no puede quedar sin tarifas.
- Quita las tarifas que no vienen en la lista, salvo que algún participante ya las haya elegido (en ese caso avisa cuál).
- Bloquea la fila de la salida (`for update`) mientras guarda.
- Solo actualiza lo que cambió, así que un guardado sin cambios no ensucia el registro.

**Reglas de `create_booking`**

Es `security definer`: el público no tiene permisos sobre `bookings` ni `participants`, así que la función escribe por él después de validar todo. Los errores de validación usan un código propio, `CH001`, y su mensaje está pensado para mostrarse al público tal cual. La app muestra tal cual solo los errores con ese código (`src/lib/booking-errors.ts`); cualquier otro error se reemplaza por un mensaje genérico. Valida que:
- las reservas estén abiertas (`app_config.bookings_enabled`);
- quien reserva haya aceptado el uso de los datos (`p_consent`): así no se guardan aclaraciones de salud sin consentimiento aunque se llame a la función directo con la clave pública;
- la salida esté publicada y no haya empezado. Una salida en borrador, cancelada o inexistente responde "No encontramos esa salida"; una cerrada, "La inscripción … está cerrada";
- el contacto tenga nombre (1 a 120), teléfono de 8 a 15 números y email con formato válido (obligatorio desde el 18/12; se guarda en minúsculas): "Escribí tu email: por ahí te mandamos la confirmación." o "Revisá el email.";
- haya de 1 a 20 participantes, y no más que los lugares libres (cupo − confirmados). Las pendientes no cuentan: esto no garantiza el lugar; lo garantiza la aprobación;
- cada participante tenga nombre, DNI de 7 u 8 números (sin repetir dentro de la reserva ni en otra reserva pendiente o confirmada de la misma salida, desde el 18/12: "El DNI X ya tiene una reserva para esta salida."), una tarifa **de esa salida**, fecha de nacimiento válida y no futura, y aclaraciones de hasta 1000 caracteres. El error dice qué número de participante falla;
- si alguno es menor el día de la salida, haya DNI de adulto responsable, y que no sea el de un menor de la reserva. Puede ser de otro participante o de un adulto que no viaja.

Además:
- **Limpieza de textos:** antes de validar, los nombres pasan por `clean_line` (sin caracteres de control y con los espacios colapsados) y las aclaraciones por `clean_text` (saltos de línea normalizados, sin caracteres de control salvo salto de línea y tabulación). Es la misma limpieza que hace la app. Estas dos funciones son de uso interno: nadie las puede llamar desde la API. (Ojo con las funciones nuevas: Supabase da permiso de ejecución a `anon` y `authenticated` por separado, así que hay que revocarlo a cada uno, no solo a `public`.)
- **Orden:** guarda la posición de cada participante (`position`) en el orden en que llegaron.
- **Menor** = no cumplió 18 años el día de la salida, con la fecha de Argentina (una salida a las 23:30 del 15/06 es el 16/06 en UTC, pero cuenta el 15/06). Quien nació un 29/02 cumple los 18 el 28/02 si ese año no es bisiesto.
- **Total:** la suma de los precios de las tarifas en la base. El navegador no manda precios.
- **Código secreto:** 32 bytes aleatorios en hexadecimal (64 caracteres). Se devuelve una sola vez; en la base queda solo su hash SHA-256 (`access_token_hash`). La app lo guarda en una cookie httpOnly limitada a `/reserva/<id>`; con él quien reservó ve su reserva (`booking_summary`) y la paga.
- **Bloqueo de la salida:** desde el 18/12 bloquea la fila de la salida (`select … for update`) al empezar, como el trigger de confirmación. Así, dos reservas de la misma salida se hacen de a una: el control del DNI repetido y la confirmación de las sin cargo no se pisan.
- **Sin cargo (desde el 18/12):** si el total es $0 y la propuesta no tiene `manual_free_approval`, la confirma en el mismo paso con un `update` a `confirmed`, que pasa por el trigger `bookings_confirm_check` (mismo control de cupo; `confirmed_by` queda vacío porque reserva el público). Si el trigger dice que falta lugar (`CH002`), la función responde "No quedan lugares suficientes para esta salida." (`CH001`) y no se crea nada. La app manda el mail de confirmación después de responder.
- **Todo o nada:** si algo falla, no queda ni la reserva ni ningún participante.

**Confirmar una reserva (regla crítica 2)**

Toda confirmación pasa por el trigger `bookings_confirm_check`: `approve_booking`, `record_payment`, `create_booking` (sin cargo) o un `update` directo del admin. El trigger:
- bloquea la fila de la salida (`select … for update`), igual que `save_outing` y el trigger de cupo. Así, dos confirmaciones de la misma salida, o una confirmación y un cambio de cupo, se hacen de a una;
- después del bloqueo cuenta los participantes confirmados (sin esta reserva) y rechaza si con los de esta reserva se pasa del cupo: "Faltan N lugares: la salida tiene X libres y la reserva es de Y." (`CH002`);
- rechaza si la salida está cancelada o en borrador (`CH003`);
- pone `confirmed_at` y `confirmed_by` (`auth.uid()`, vacío si fue un pago o una reserva sin cargo del público). La ficha del admin muestra "por el admin" si hay `confirmed_by`, "al reservar (sin cargo)" si el total es $0 y "por el pago" en el resto.

Tests de concurrencia en `tests/db/approve-booking.test.ts`, `tests/db/payments.test.ts` y `tests/db/free-bookings.test.ts`: dos aprobaciones a la vez, bajar el cupo mientras se aprueba, dos pagos por el último lugar y dos reservas sin cargo por los últimos lugares. Sin el bloqueo, fallan.

**Reglas de `record_payment`**

La llama el servidor (rol `anon`, sin sesión; `src/lib/payments-server.ts`) después de consultar el pago a la API de Mercado Pago, desde el aviso (`/api/mercadopago/webhook`, con la firma verificada) o cuando la persona vuelve a su reserva (`/reserva/[id]/volver`, solo pagos de esa reserva). Nunca con datos tomados del aviso o de la URL de vuelta.
- **Clave:** `p_key` tiene que coincidir con el hash de `private.payment_sync_key`; si no, `42501` y no guarda nada. Sin la clave, la función pública no sirve para inventar pagos.
- **Idempotente:** guarda o actualiza por `mp_payment_id`. Un pago ya registrado en otra reserva da error.
- **Confirma solo si** el pago está `approved`, en `ARS`, por exactamente `total_amount`, y la reserva está `pending`.
- Devuelve `{result}`:
  - `confirmed`: confirmó la reserva ahora;
  - `already_confirmed`: ya estaba confirmada (aviso repetido o un segundo pago);
  - `no_place`: pago aprobado sin lugar, la reserva queda pendiente ("Pagada sin lugar");
  - `not_confirmable`: la salida está cancelada o en borrador;
  - `not_pending`: la reserva estaba rechazada o cancelada;
  - `mismatch`: otro monto u otra moneda;
  - `recorded`: el pago no está aprobado (en proceso, rechazado, devuelto…);
  - `unknown_booking`: la referencia no es una reserva; no guarda nada.
- En los casos `no_place`, `not_confirmable`, `not_pending`, `mismatch` y en los pagos de más, el dinero está cobrado: lo resuelve el admin (devolución desde Mercado Pago).

**Cuándo se puede pagar (`payment_block`)**

Una sola regla para la página de la reserva (mostrar el botón) y para el servidor (antes de crear el pago en Mercado Pago). Devuelve `null` si se puede, o el primer motivo que encuentra, en este orden:
- `not_pending`: la reserva no está pendiente (o no existe);
- `free`: total $0, no se paga (se confirma sola al reservar o la aprueba el admin);
- `paid`: ya tiene un pago `approved`;
- `in_review`: tiene un pago `in_process`, `authorized` o `in_mediation` (no pagar dos veces). Un pago `rejected`, `cancelled` o `pending` no bloquea: se puede volver a intentar;
- `closed`: las reservas están cerradas (`app_config.bookings_enabled`);
- `outing_unavailable`: la salida está cancelada o en borrador (una cerrada sí se puede pagar: la reserva es de antes);
- `started`: la salida ya empezó;
- `no_place`: los confirmados más los participantes de esta reserva superan el cupo.

No garantiza el lugar (eso lo hace la confirmación): solo evita mandar a pagar cuando ya se sabe que no se va a poder confirmar.

**Clave de pagos**
- Es un valor aleatorio de 32 bytes en hexadecimal. Va en la variable de entorno `PAYMENT_SYNC_KEY` del servidor (nunca con prefijo `NEXT_PUBLIC_`). En la base queda solo su hash.
- **Local:** `npm run payments:key` genera la clave (o usa la de `.env.local`) y carga su hash en la base local. Los tests cargan el mismo hash (o el de una clave de prueba si no hay).
- **Producción:** una clave aparte: `npm run payments:key -- --new` muestra una clave nueva y el SQL con su hash. La clave va a la variable `PAYMENT_SYNC_KEY` de Vercel; en el SQL Editor se corre solo `select public.set_payment_sync_key('<hash>');`.

## Funciones de trigger

No se pueden llamar desde la API (se les quitó el permiso de ejecución). Son `security definer` cuando necesitan leer o escribir tablas que quien hace el cambio no ve.

| Función | Trigger(s) | Qué hace |
|---|---|---|
| `touch_updated_at()` | `app_config_touch`, `proposals_touch`, `outings_touch`, `bookings_touch`, `payments_touch` (antes de cada update) | Pone `updated_at = now()`. |
| `check_outing_capacity()` | `outings_capacity_check` (antes de cambiar `capacity`) | Si el cupo baja, cuenta los participantes confirmados y rechaza si el cupo queda por debajo: "Ya hay N lugares confirmados: el cupo no puede ser menor." |
| `check_booking_confirm()` | `bookings_confirm_check` (antes de cada update de `bookings`) | Al confirmar, bloquea la salida y controla el cupo (ver "Confirmar una reserva"). |
| `check_outing_publish()` | `outings_publish_check` (antes de cambiar `status`) | Al pasar a `published`, exige al menos una tarifa y fecha futura. Corre con la fila bloqueada, así que ve los cambios de otra pestaña. |
| `log_outing_change()` | `outings_audit` (después de update/delete), `fares_audit` (después de insert/update/delete) | Escribe en `outing_audit`. |
| `log_booking_change()` | `bookings_audit`, `participants_audit` (después de update/delete) | Escribe en `booking_audit`. |
| `private.set_booking_cancellation_policy()` | `bookings_cancellation_policy` (antes de insert y update de `bookings`) | Al crear, copia `proposals.cancellation_policy` de la salida; al modificar, conserva la copia. |

Orden en un `update` de `outings`. Antes del cambio corren, en orden alfabético, `outings_capacity_check`, `outings_publish_check` y `outings_touch`. Después corre `outings_audit`.

## Permisos (Row Level Security)

| Tabla | Público (`anon`) | Admin |
|---|---|---|
| `admins` | — | ve su propia fila; sin escritura |
| `app_config` | lee | lee y modifica (no inserta ni borra) |
| `proposals`, `proposal_photos` | lee las que tienen una salida publicada o cerrada | todo |
| `outings` | lee las publicadas y cerradas | todo |
| `fares` | lee las de salidas publicadas o cerradas | todo |
| `bookings`, `participants` | **nada** (sin permisos sobre la tabla) | todo |
| `booking_audit`, `outing_audit` | nada | solo lee |
| `payments` | **nada** | solo lee (escribe `record_payment`) |
| `confirmation_emails` | **nada** | solo lee (escriben `claim_confirmation_email` y `finish_confirmation_email`) |
| `cancellation_emails` | **nada** | solo lee (escriben `claim_cancellation_email` y `finish_cancellation_email`) |
| `private.payment_sync_key` | nada (esquema no expuesto) | nada |

La clave `service_role` saltea RLS: solo se usa en scripts locales (`create-admin`) y en los tests, nunca en el navegador ni en el código de la app.

## Storage

| Bucket | Visibilidad | Tipos y tamaño | Permisos |
|---|---|---|---|
| `photos` | **público**: las fotos se sirven por URL pública, sin listar el bucket | JPEG, PNG, WebP; hasta 5 MB (la app limita a 3 MB y achica a 1600 px) | El admin sube, cambia, lee y borra. Necesita leer para poder borrar: sin eso, Storage no borra y no da error. |
| `receipts` | **privado** | JPEG, PNG, WebP, PDF; hasta 5 MB | El admin lee (con URL firmada de vida corta) y borra. Sin uso desde la fase 4: el pago es con Mercado Pago y no hay comprobantes. |

## Dónde se garantiza cada regla

| Regla | En la base | En la app |
|---|---|---|
| Cupo disponible = cupo − confirmados | `outing_availability`, `outing_confirmed_counts` | muestra |
| El cupo no baja de los confirmados | trigger `outings_capacity_check` | avisa |
| Publicar exige tarifas y fecha futura | trigger `outings_publish_check` | avisa antes |
| Tarifa elegida no se borra | FK restrict + `save_outing` | avisa |
| Salidas canceladas o pasadas no se editan | `save_outing` | solo lectura |
| No hay fechas pasadas al guardar | `save_outing` | valida el formulario |
| Duplicar a fechas pasadas | — | `duplicateOuting` las rechaza |
| Borrar salida solo en borrador | FK impide borrar con reservas | filtra `status = 'draft'` |
| Pasadas no se publican ni reabren | trigger `outings_publish_check` (reabrir = volver a `published`) | no ofrece la acción |
| Cancelada es final | — (ver "Huecos conocidos") | la acción de estado no permite salir de `cancelled` |
| Límite de 12 fotos, orden y portada | `add/reorder/delete_proposal_photo` | — |
| Confirmar sin superar el cupo (atómico) | trigger `bookings_confirm_check` (bloquea la salida) | — |
| Cada pago de Mercado Pago una sola vez | `unique` en `payments.mp_payment_id` + `record_payment` | — |
| Pago confirma solo si es aprobado, en pesos y por el total | `record_payment` | consulta el pago a Mercado Pago (fase 4) |
| Solo el servidor registra pagos | clave de pagos en `record_payment` | `PAYMENT_SYNC_KEY` solo en el servidor |
| Un solo mail de confirmación por reserva (aunque lleguen el aviso y la vuelta juntos) | `claim_confirmation_email` (bloquea la reserva; `sending` de menos de 2 minutos) | manda solo si la base lo dio por tomado |
| El mail sale solo para confirmadas con email, sin datos sensibles | `claim_confirmation_email` (decide y elige los datos) | arma el mail con eso y escapa el HTML |
| El aviso de cancelación sale una vez por reserva, solo a pendientes y confirmadas con email de una salida cancelada, sin datos sensibles | `claim_cancellation_email` (solo admin; bloquea la reserva; decide y elige los datos) | lo manda al cancelar la salida, si no empezó; escapa el HTML |
| Motivo de cancelación solo en salidas canceladas | check en `outings.cancellation_reason` | lo pide al cancelar (opcional, hasta 300) |
| Email obligatorio al reservar | `create_booking` | valida el formulario |
| Sin cargo se confirma sola, con el control de cupo (salvo aprobación manual de la propuesta) | `create_booking` + trigger `bookings_confirm_check`; `proposals.manual_free_approval` | casilla en el editor de la propuesta; manda el mail de confirmación |
| Un DNI no está en dos reservas activas de la misma salida | `create_booking` (con la salida bloqueada) | muestra el error de la base |
| El link del mail abre solo esa reserva | `booking_summary` compara el hash de `confirmation_emails.link_token_hash` o `cancellation_emails.link_token_hash` | `/reserva/[id]/abrir` deja la cookie solo si `booking_summary` respondió |
| Rechazo con motivo | check `bookings_rejection_reason_required` + `reject_booking` | campo obligatorio en la ficha de la reserva |
| Rechazar solo pendientes; cancelar solo pendientes o confirmadas | `reject_booking`, `cancel_booking` (bloquean la reserva) | muestra solo los botones que corresponden |
| Registro de quién y cuándo | triggers de auditoría | — |
| Datos de personas solo para el admin | RLS en `bookings`/`participants`, bucket privado | — |
| Interruptor de reservas | `create_booking` y `payment_block` leen `app_config.bookings_enabled` | oculta "Reservar" y el botón de pago; se abre o cierra en Ajustes |
| Formato de WhatsApp | check en `app_config.whatsapp` (vacío o 8 a 15 dígitos) | normaliza y valida en Ajustes |
| Pagar solo cuando se puede (pendiente, con total, sin pago aprobado ni en revisión, salida sin empezar, con lugar) | `payment_block` | muestra el botón solo si `pay_block` es `null` y lo revisa de nuevo antes de crear el pago |
| Menor ⇒ adulto responsable | `create_booking` | valida el formulario (fase 3) |
| Consentimiento del uso de los datos | `create_booking` (`p_consent`) | casilla obligatoria en el formulario |
| Cada reserva conserva la política de cancelación que aceptó | trigger `bookings_cancellation_policy` | muestra la copia en la página de la reserva y en el mail |
| Total de la reserva | `create_booking` lo calcula | muestra |
| Reservar solo salidas publicadas, futuras y con lugar | `create_booking` | `upcoming_outings.bookable` |

**Huecos conocidos.**
- Que una salida cancelada no vuelva a publicada o cerrada lo controla solo la app. Un admin con sesión que llamara a la API directo podría hacerlo, siempre que la salida tenga tarifas y fecha futura. El impacto es bajo, porque solo el admin escribe en `outings`. Si hace falta, se cierra con un trigger de transiciones de estado.
- El cupo se controla al confirmar. Un admin que llamara a la API directo podría sumar participantes a una reserva ya confirmada, o insertar una reserva que nace confirmada, sin ese control. La app no lo hace, y solo el admin escribe en esas tablas.

**Límite de filas de la API.** La API de Supabase corta cada respuesta en 1000 filas. La cartelera lee todas las salidas próximas, sus propuestas y sus tarifas, así que las pide por páginas de 1000 con un orden estable (`src/lib/fetch-all.ts`), hasta 50 páginas. Antes las pedía de una vez y, con más de 1000 tarifas en salidas próximas, a algunas tarjetas les faltaba el precio (pasó en la base local, llena de salidas de los tests). Cualquier lista nueva que pueda pasar de 1000 filas tiene que usar `fetchAll` (la bandeja de reservas del admin también lo usa).

## Migraciones

| Archivo | Contenido |
|---|---|
| `20261209000000_initial_schema.sql` | Tipos, todas las tablas de negocio, `booking_audit`, `is_admin`, `outing_availability`, RLS y buckets (fase 1). |
| `20261210000000_duplicate_outing.sql` | `duplicate_outing`. |
| `20261210010000_photos_admin_select.sql` | Política de lectura del bucket `photos` para el admin (permite borrar). |
| `20261210020000_save_outing.sql` | Trigger de cupo y primera versión de `save_outing`. |
| `20261210030000_review_fixes.sql` | `outing_audit` y sus triggers, trigger de publicar, `save_outing` con las reglas nuevas, `outing_confirmed_counts`, funciones de fotos. |
| `20261210040000_public_bookings.sql` | Interruptor `app_config.bookings_enabled`, `upcoming_outings`, `create_booking` (fase 3). |
| `20261211000000_booking_summary.sql` | `booking_summary` (fase 3). |
| `20261211010000_booking_review_fixes.sql` | Revisión de la fase 3: `participants.position`, `clean_line` y `clean_text`, `create_booking` con `p_consent`, limpieza de textos y código de error `CH001`; `booking_summary` en el orden de carga. |
| `20261211020000_clean_functions_private.sql` | Saca a `anon` y `authenticated` el permiso de ejecutar `clean_line` y `clean_text` (Supabase se lo da a cada rol, no solo a `public`). |
| `20261211030000_payments_and_approval.sql` | Fase 4: trigger `bookings_confirm_check` (cupo atómico al confirmar), `approve_booking`, tabla `payments`, esquema `private` con la clave de pagos, `set_payment_sync_key` y `record_payment`. |
| `20261211040000_booking_payment_start.sql` | Fase 4: `payment_block` (cuándo se puede pagar) y `booking_summary` con el último pago y el bloqueo, en lugar del comprobante. |
| `20261211050000_reject_cancel_booking.sql` | Fase 4: `reject_booking` (con motivo) y `cancel_booking`, para la bandeja de reservas del admin. |
| `20261211060000_booking_summary_review_first.sql` | Fase 4: `booking_summary` muestra un pago en revisión antes que un rechazo posterior (mismo orden que `payment_block`). |
| `20261215000000_confirmation_emails.sql` | Mail de confirmación: tabla `confirmation_emails`, `private.server_or_admin`, `claim_confirmation_email`, `finish_confirmation_email` y `booking_summary` que acepta también el código del link del mail. |
| `20261215010000_cancellation_policy.sql` | Política de cancelación por propuesta (`proposals.cancellation_policy`, con el texto de 24 h en las existentes), su copia en cada reserva (`bookings.cancellation_policy` y el trigger `bookings_cancellation_policy`), y `booking_summary` y `claim_confirmation_email` que la devuelven. |
| `20261218000000_outing_cancellation_notice.sql` | Aviso por mail al cancelar una salida: `outings.cancellation_reason`, tabla `cancellation_emails`, `claim_cancellation_email` y `finish_cancellation_email` (solo admin), `booking_summary` con el motivo y el código del link del aviso; `create_booking` con el email obligatorio. |
| `20261218010000_free_bookings_auto_confirm.sql` | Reservas sin cargo que se confirman solas: `proposals.manual_free_approval`; `create_booking` bloquea la salida, rechaza un DNI con otra reserva activa en la salida, confirma las de total $0 (salvo aprobación manual) y devuelve `status`. |
