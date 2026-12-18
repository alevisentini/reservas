# Flujos de CHIMITUR

Recorridos de cada usuario, pantalla por pantalla: qué hace, qué ve y qué errores puede encontrar.
Las reglas de negocio están en [`ESPECIFICACION.md`](../ESPECIFICACION.md), que manda si hay diferencias.
Este documento también sirve de plan de pruebas: cada flujo tiene un id (A1, P1…) y, si es un flujo principal, lleva un **smoke test** e2e (Playwright) con el mismo id.

**Leyenda**
- **Estado:** ✅ hecho · ⏳ pendiente (con la fase en que se hace).
- **Smoke:** flujo principal, con smoke test e2e. Los casos de error se prueban en los tests unitarios y de base; el smoke test recorre el camino feliz y, a lo sumo, un error clave.
- **Tests:** cada smoke test está en `tests/e2e/admin/` (o `tests/e2e/publico/`) con el id del flujo en el nombre, por ejemplo `a4-salida.spec.ts`. Se corren con `npm run test:e2e`, siempre contra la base local, en tres proyectos: **celular** (Pixel 7, Chrome), **iphone** (iPhone 13 con WebKit, el motor de Safari que usan todos los navegadores de iOS; es una emulación, no reemplaza probar en un iPhone real) y **escritorio** (Chrome). Uno solo: `npm run test:e2e -- --project=iphone`. La primera vez en una PC: `npx playwright install chromium webkit`.

## Resumen

| Id | Flujo | Usuario | Estado | Smoke |
| --- | --- | --- | --- | --- |
| A1 | Ingresar y salir del panel | Admin | ✅ | Sí |
| A2 | Crear y editar una propuesta | Admin | ✅ | Sí |
| A3 | Fotos de una propuesta | Admin | ✅ | Sí |
| A4 | Crear una salida con tarifas | Admin | ✅ | Sí |
| A5 | Editar una salida | Admin | ✅ | No |
| A6 | Publicar, cerrar, reabrir y cancelar | Admin | ✅ | Sí |
| A7 | Duplicar una salida | Admin | ✅ | Sí |
| A8 | Borrar una salida o una propuesta | Admin | ✅ | No |
| A9 | Revisar reservas: aprobar, rechazar o cancelar | Admin | ✅ | Sí |
| A10 | Participantes de una salida y exportación | Admin | ✅ | Sí |
| A11 | Ajustes: abrir o cerrar las reservas, WhatsApp e Instagram | Admin | ✅ | Sí |
| A12 | Cambiar la contraseña del admin | Admin | ✅ | Sí |
| P1 | Ver la cartelera | Público | ✅ | Sí |
| P2 | Ver el detalle de una salida | Público | ✅ | Sí |
| P3 | Reservar con participantes (y menores) | Público | ✅ | Sí |
| P4 | Pagar con Mercado Pago | Público | ✅ (probado en producción con un pago real el 15/12) | Sí |
| P5 | Reserva sin pago (total $0) | Público | ✅ (se confirma sola; a mano en A9 si la propuesta lo pide) | Sí |
| P6 | Aviso por WhatsApp | Público | ✅ | Sí |
| P7 | Mail de confirmación | Público | ✅ | Sí |
| P8 | Aviso por mail si se cancela la salida | Público | ✅ | Sí |

## Pantallas

| Ruta | Pantalla | Acceso |
| --- | --- | --- |
| `/` | Portada y cartelera de próximas salidas (una tarjeta por propuesta) | Público |
| `/propuestas/[id]` | Detalle de una propuesta con sus próximas fechas | Público |
| `/reservar/[id de la salida]` | Formulario de reserva | Público |
| `/reserva/[id de la reserva]` | Reserva recibida: resumen, estado, botón para pagar con Mercado Pago y botón de WhatsApp | Quien reservó (cookie con el código de la reserva) |
| `/reserva/[id]/volver` | Vuelta desde Mercado Pago: registra el pago y lleva a la reserva (no es una pantalla) | Quien reservó |
| `/reserva/[id]/abrir?codigo=…` | Link "Ver mi reserva" de los mails (confirmación y aviso de cancelación): deja la cookie y lleva a la reserva (no es una pantalla) | Quien tiene el mail |
| `/api/mercadopago/webhook` | Aviso de Mercado Pago (no es una pantalla) | Mercado Pago, con firma |
| `/admin/login` | Ingreso al panel | Público |
| `/admin` | Panel, solapa **Salidas**: lista de salidas | Admin |
| `/admin/propuestas` | Panel, solapa **Propuestas**: lista de propuestas | Admin |
| `/admin/propuestas/nueva` | Nueva propuesta | Admin |
| `/admin/propuestas/[id]` | Propuesta: salidas, fotos, textos y borrar | Admin |
| `/admin/salidas/nueva?propuesta=[id]` | Nueva salida de una propuesta | Admin |
| `/admin/salidas/[id]` | Salida: estado, edición, duplicar y borrar | Admin |
| `/admin/salidas/[id]/asistentes` | Lista de asistentes de la salida, para imprimir | Admin |
| `/admin/salidas/[id]/asistentes/csv` | Descarga de la lista en CSV (no es una pantalla) | Admin |
| `/admin/reservas` | Panel, solapa **Reservas**: bandeja de reservas y búsqueda por código | Admin |
| `/admin/reservas/[id]` | Reserva: contacto, participantes con DNI, pagos, aprobar, rechazar, cancelar y notas | Admin |
| `/admin/ajustes` | Panel, solapa **Ajustes**: abrir o cerrar las reservas, WhatsApp e Instagram, y cambiar la contraseña | Admin |

Cualquier ruta `/admin/...` sin sesión de admin lleva a `/admin/login`.

---

## Admin

### A1. Ingresar y salir del panel ✅ · Smoke

**Pasos**
1. Entrar a `/admin/login` ("Panel del Chimi").
2. Completar **Email** y **Contraseña** y tocar **Entrar**.
3. Se abre `/admin`, solapa **Salidas**.
4. Para salir, tocar **Salir** (arriba a la derecha): vuelve a `/admin/login`.

**Errores**
- Email con formato inválido o contraseña vacía: "Revisá el email y la contraseña."
- Email o contraseña equivocados: "Email o contraseña incorrectos."
- Usuario válido que no es admin: "Esta cuenta no tiene permiso para entrar al panel." (y se cierra su sesión).
- Entrar a una ruta del panel sin sesión: redirige a `/admin/login`.

**Smoke:** ingresar con el admin de prueba y ver la solapa Salidas; salir; entrar a `/admin` sin sesión y terminar en el login.

### A2. Crear y editar una propuesta ✅ · Smoke

Una propuesta es el "formato" de una salida (título, descripciones, punto de encuentro…). Las fechas van en sus salidas (A4).

**Pasos para crear**
1. Solapa **Propuestas** → **+ Nueva propuesta**.
2. Completar los campos. Son obligatorios **Título** y **Política de cancelación**:
   - Título (hasta 120 caracteres).
   - Descripción corta (300; aparece en la tarjeta de la cartelera).
   - Descripción larga (5.000).
   - Punto de encuentro (300).
   - Qué incluye (1.000), Qué llevar (1.000), Observaciones (2.000; por ejemplo, qué pasa si llueve).
   - Política de cancelación (2.000, varias líneas). Arranca con el texto de siempre: "Si cancelás hasta 24 horas antes de la salida, te devolvemos el 100 %. Después, no hay devolución. Para cancelar, escribile al Chimi por WhatsApp con tu código de reserva." Se cambia por propuesta (por ejemplo, un viaje a Buenos Aires). Cada reserva guarda la que estaba al reservar: si se cambia, las reservas hechas no cambian (`ESPECIFICACION.md`, sección 6 ter). Vacía: "Escribí la política de cancelación."
   - Casilla **Aprobar las reservas sin cargo a mano**, desmarcada de entrada: "Si no la marcás, una reserva sin cargo se confirma sola al enviarla, si hay lugar. Marcala si querés revisar cada una (por ejemplo, para un cupo muy chico o una invitación especial)." Con la casilla marcada, las reservas sin cargo quedan pendientes para aprobar en A9 (P5).
3. Tocar **Crear propuesta**: se abre la pantalla de la propuesta (`/admin/propuestas/[id]`).

**Pasos para editar**
1. Solapa **Propuestas** → tocar la propuesta.
2. En **Textos**, cambiar lo que haga falta y tocar **Guardar cambios**: aparece "Cambios guardados."

**Lo que se ve**
- La lista de propuestas muestra miniatura (portada o ilustración del puente), título y cantidad de salidas ("Sin salidas", "1 salida", "N salidas").
- La pantalla de la propuesta tiene, en orden: **Salidas**, **Fotos**, **Textos** y **Borrar**.

**Errores**
- Título vacío: "Poné un título."
- Política de cancelación vacía: "Escribí la política de cancelación."
- Texto más largo que el límite: "Máximo N caracteres."

**Smoke:** crear una propuesta con título y descripción corta (la política arranca con el texto de 24 h), verla en la lista, editar el título y la política, ver "Cambios guardados." y que la política vacía no se guarda.

### A3. Fotos de una propuesta ✅ · Smoke

**Pasos**
1. En la propuesta, sección **Fotos**, tocar **+ Subir fotos** (o **+ Agregar fotos** si ya tiene) y elegir una o varias imágenes.
2. El navegador las achica (1600 px, WebP) y las sube una por una: "Subiendo 1 de N…".
3. La primera foto queda marcada como **Portada**.
4. Con cada foto se puede: mover antes (←) o después (→), marcarla como **Portada** o **Borrar** (pide confirmación).

**Reglas**
- Hasta 12 fotos por propuesta. Al llegar: "Llegaste al máximo de fotos."
- Formatos JPG, PNG o WebP; máximo 3 MB ya achicada.
- La portada es la foto de la tarjeta en la cartelera. Sin fotos se usa la ilustración del puente.
- Si se borra la portada, pasa a serlo la primera foto que queda.

**Errores**
- Archivo que no es imagen: "Formato no admitido. Usá una foto JPG, PNG o WebP."
- Más fotos que el lugar libre: "No se subieron N: el máximo es 12 fotos."

**Smoke:** subir una foto a una propuesta nueva y verla marcada como Portada.

### A4. Crear una salida con tarifas ✅ · Smoke

Una salida es una fecha concreta de una propuesta, con cupo y tarifas.

**Pasos**
1. En la propuesta, sección **Salidas** → **+ Nueva salida**.
2. Completar:
   - **Fecha** y **Hora** (hora de Argentina). Tienen que ser futuras.
   - **Cupo**: entre 1 y 10.000.
   - **Tarifas**: nombre (hasta 60 caracteres) y precio en pesos enteros. Debajo de cada precio se ve cómo queda ("Se muestra: $7.000"; con 0, "Gratuita"). Se pueden agregar (**+ Agregar tarifa**, hasta 20), ordenar (↑ ↓) y quitar.
3. Tocar **Crear salida**: se abre la pantalla de la salida, en estado **Borrador**.

**Reglas**
- Una salida nueva nace en borrador. Sin tarifas se puede guardar, pero no publicar ("Sin tarifas, la salida no se puede publicar.").
- Precio: el punto solo vale como separador de miles (`7.000`). "4.5" o "4500,50" se rechazan.

**Errores**
- Fecha u hora vacías: "Elegí la fecha." / "Elegí la hora."
- Fecha pasada: "Esa fecha ya pasó: elegí una fecha futura."
- Cupo fuera de rango: "Poné un cupo entre 1 y 10.000."
- Tarifa sin nombre: "Poné un nombre."
- Precio inválido: "Poné un precio en pesos enteros, como 4500 o 4.500 (0 si es gratuita)."

**Smoke:** crear una salida futura con dos tarifas (una paga y una gratuita) y verla en borrador; probar un precio "4.5" y ver el error.

### A5. Editar una salida ✅

**Pasos**
1. Solapa **Salidas** → **Editar** en la salida (o tocarla desde su propuesta).
2. Cambiar fecha, hora, cupo o tarifas y tocar **Guardar cambios**: aparece "Cambios guardados."

**Reglas**
- **Cupo:** no puede quedar por debajo de los lugares confirmados ("Ya hay N lugares confirmados: el cupo no puede ser menor.").
- **Tarifa ya elegida por participantes:** no se puede quitar (el botón Quitar queda deshabilitado). Su precio sí se puede cambiar, con el aviso "Cambiar el precio no modifica lo que ya reservaron."
- **Cambiar la fecha con reservas confirmadas:** se permite, con el aviso "si cambiás la fecha o la hora, avisales. El cambio queda registrado." Cada cambio de la salida y sus tarifas queda registrado con quién y cuándo.
- **Publicada o cerrada:** tiene que tener al menos una tarifa.
- **Cancelada o pasada:** no se edita. La pantalla muestra cupo y tarifas en solo lectura y sugiere duplicarla.

### A6. Publicar, cerrar, reabrir y cancelar ✅ · Smoke

Los botones de estado están en la lista de salidas (`/admin`) y en la pantalla de cada salida.

**Estados y acciones**

| Estado actual | Acciones posibles |
| --- | --- |
| Borrador | **Publicar** (exige tarifas y fecha futura) · **Cancelar** |
| Publicada | **Cerrar** (deja de tomar reservas nuevas) · **Cancelar** |
| Cerrada | **Reabrir** (exige tarifas y fecha futura) · **Cancelar** |
| Cancelada | Ninguna: es final. Para reprogramarla, se duplica (A7). |

- **Cancelar** abre un recuadro de confirmación: "¿Cancelar … ? Sale de la cartelera y no se puede deshacer.", un **Motivo** opcional (hasta 300 caracteres; lo ven quienes reservaron) y a cuántas reservas se les manda el aviso por mail (P8): "Les vamos a mandar un mail a las N reservas pendientes y confirmadas con email." (o "No hay reservas con email para avisar.", o, si ya empezó, que no se manda ningún aviso). Si tiene lugares confirmados, lo avisa: esas reservas se cancelan aparte y el dinero se devuelve desde Mercado Pago. **Cancelar salida** confirma; **Volver** cierra el recuadro.
- Después de cancelar, dice cómo salieron los avisos: "Salida cancelada. Avisamos por mail a N reservas." (o cuántos no salieron, para reenviarlos desde la ficha de cada reserva, o que falta configurar el mail). La salida cancelada muestra el motivo.
- El público ve las salidas **publicadas** y **cerradas**; solo las publicadas toman reservas (fase 3).

**Lo que se ve en la lista de salidas**
- **Próximas** y, desplegable, **Pasadas (N)**.
- Cada salida: miniatura, propuesta, fecha ("sáb 20/3 · 21:00"), estado, "N/M confirmados" y, si corresponde, "Sin tarifas".
- Botones **Editar**, **Duplicar** y los de estado.

**Errores**
- Publicar sin tarifas: "Cargá al menos una tarifa antes de publicar la salida."
- Publicar una salida pasada: "La salida ya pasó: no se puede publicar."
- Si la salida cambió en otra pestaña: "La salida cambió mientras tanto. Recargá la página y revisala."

**Smoke:** publicar una salida con tarifas, cerrarla, reabrirla y cancelarla (con **Cancelar salida**); ver que cancelada queda en solo lectura. El aviso por mail, en P8.

### A7. Duplicar una salida ✅ · Smoke

Sirve para eventos recurrentes ("todos los sábados del mes") y para reprogramar una salida cancelada.

**Pasos**
1. En la lista de salidas, tocar **Duplicar** (o ir a la sección **Duplicar** de la salida).
2. Elegir el modo:
   - **Una fecha:** elegir la fecha. La hora viene cargada con la de la salida original.
   - **Varias fechas:** elegir **Desde**, **Hasta**, los **días de la semana** y la hora. Arranca con el día de la semana de la original, desde hoy hasta fin de mes.
3. Revisar la lista de fechas que se van a crear y destildar las que no van (por ejemplo, un feriado).
4. Tocar **Crear N salidas**: se abre la propuesta con el aviso "Se crearon N salidas en borrador."

**Reglas**
- Las copias nacen en **borrador**, con el mismo cupo y las mismas tarifas, y sin reservas.
- Hasta 60 por vez. Se crean todas o ninguna.
- Las fechas pasadas aparecen tachadas ("ya pasó") y no se crean.
- Si una fecha coincide con otra salida vigente de la misma propuesta, se avisa ("Ya hay una salida ese día y hora") sin bloquear.

**Errores**
- Rango inválido: "La fecha final es anterior a la inicial." · "El rango no puede pasar de un año."
- Sin días elegidos: "Elegí al menos un día de la semana."
- Más de 60: "Son N fechas: podés crear hasta 60 por vez."

**Smoke:** duplicar una salida a "Varias fechas" (un día de la semana en un rango de un mes), destildar una fecha y ver las copias en borrador en la propuesta.

### A8. Borrar una salida o una propuesta ✅

**Salida**
- Solo se borra si está en **borrador** y **sin reservas**. Si no, se cancela (A6).
- En la pantalla de la salida, sección **Borrar** → **Borrar salida** → confirmar. Vuelve a la propuesta.

**Propuesta**
- Solo se borra si **no tiene salidas**. Si tiene, se cancelan sus salidas.
- En la pantalla de la propuesta, sección **Borrar** → **Borrar propuesta** → confirmar. También se borran sus fotos del almacenamiento. Vuelve a la lista de propuestas.

**Errores**
- Salida que cambió de estado mientras tanto: "La salida cambió mientras tanto y no se borró. Recargá la página y revisala."
- Propuesta con salidas: "Esta propuesta tiene salidas: no se puede borrar. Podés cancelar sus salidas."

### A9. Revisar reservas: aprobar, rechazar o cancelar ✅ · Smoke

**Bandeja** (solapa **Reservas**, `/admin/reservas`). Cada reserva muestra contacto, salida, estado, personas, total, el estado del pago y su **código** (los primeros 8 caracteres del id, el que va en el mensaje de WhatsApp de P6). Grupos, en este orden:
1. **Para resolver**: hay plata en juego o la salida se canceló, y algo que hacer. Cada una dice qué:
   - pendiente con pago aprobado ("pagada sin lugar"): aprobarla si se libera un lugar, o cancelarla y devolver el dinero;
   - pendiente con pago de otro monto o moneda: revisar el pago antes de aprobarla;
   - pendiente o confirmada de una salida cancelada (cancelar la salida no cancela sus reservas): cancelar la reserva y avisar, o devolver el dinero si pagó;
   - rechazada o cancelada con pago aprobado: devolver el dinero;
   - confirmada con más de un pago aprobado: devolver los de más;
   - reclamo o contracargo de Mercado Pago: revisarlo allá.
   
   Aparecen aunque la salida ya haya pasado. Ordenadas por llegada.
2. **Sin cargo, para aprobar**: pendientes con total $0 (de propuestas que piden aprobarlas a mano, o anteriores al 18/12: las demás se confirman solas, P5). Por llegada.
3. **Esperando el pago**: pendientes con total mayor a $0. Se confirman solas al acreditarse el pago. Por fecha de la salida.
4. **Confirmadas**: de salidas que no empezaron. Por fecha de la salida.

Las de salidas pasadas y las rechazadas o canceladas sin nada pendiente no se listan (los confirmados de cada salida están en su lista de asistentes, A10).

**Buscar por código** (arriba de la bandeja, `/admin/reservas?codigo=…`): acepta el código con o sin `#`, espacios, guiones o minúsculas, o el id entero. Busca entre **todas** las reservas (también pasadas, rechazadas o canceladas) y muestra solo esas, en "Búsqueda" (sin la bandeja), con **Limpiar búsqueda**. Se busca en la base por el rango de ids que empiezan con ese código. Errores: "Escribí el código de 8 letras y números que viene en el mensaje (por ejemplo, 1A2B3C4D)." · "No hay reservas con el código X."

**Ficha de la reserva** (`/admin/reservas/[id]`): código, estado, total, cuándo y cómo se confirmó ("por el pago", "por el admin" o "al reservar (sin cargo)"), motivo del rechazo, contacto (teléfono, email, DNI del adulto responsable), participantes con DNI, nacimiento, tarifa, aclaraciones y la marca **Menor** (a la fecha de la salida), los pagos de Mercado Pago (estado, monto, número, medio, detalle), el mail de confirmación (P7: "enviado el…", "se está mandando", "no se pudo mandar" o "No dejó email"), el aviso de cancelación si la salida se canceló (P8, con **Reenviar aviso**) y notas internas.

**Acciones** (solo las que permite el estado; la base lo vuelve a controlar):
- **Aprobar** (pendiente): revisa el cupo de forma atómica en la base (`approve_booking`). Si no alcanza, no aprueba y avisa "Faltan N lugares: la salida tiene N libres y la reserva es de N." Si aprueba y hay email, manda el mail de confirmación (P7) y lo dice: "Reserva aprobada. Le mandamos el mail de confirmación." (o que no se pudo, o que falta configurarlo).
- **Enviar mail / Reenviar mail** (confirmada con email): manda el mail de confirmación otra vez, con un link nuevo (el del mail anterior deja de andar). Aparece también si el mail falló o nunca salió.
- **Rechazar** (pendiente): pide el motivo, que ve quien reservó en su página (`reject_booking`).
- **Cancelar reserva** (pendiente o confirmada): pide confirmación y libera los lugares (`cancel_booking`). Si tiene un pago aprobado, recuerda devolver el dinero desde Mercado Pago.
- **Guardar notas**: notas internas, hasta 2000 caracteres. Solo las ve el admin.

**Errores**
- "Faltan N lugares…" · "La salida está cancelada: no se puede confirmar la reserva." · "Solo se pueden aprobar reservas pendientes." (si cambió mientras tanto).
- Rechazo sin motivo: "Escribí el motivo del rechazo: lo ve quien reservó."
- Reserva inexistente o id inválido: "No encontramos la reserva".

**Smoke:** bandeja con una reserva de cada grupo, aprobar una pagada sin lugar (avisa que faltan lugares), ficha con DNI y menor, aprobar una sin cargo, guardar notas, rechazar con motivo y cancelar una confirmada pagada.

### A10. Participantes de una salida y exportación ✅ · Smoke

Entrada: **Lista de asistentes**, en la página de la salida (`/admin/salidas/[id]/asistentes`).

- Solo las reservas **confirmadas**. Arriba: "N personas confirmadas de M lugares · K reservas". Si hay pendientes, lo avisa ("Hay N reservas pendientes: no están en la lista hasta que se confirmen.") con un link a la bandeja, sin mostrar sus datos. Si la salida está cancelada, también lo avisa.
- Una tarjeta por persona, numerada, agrupadas por reserva (por nombre de contacto) y en el orden en que se cargaron: nombre, marca **Menor** (el día de la salida), DNI, edad el día de la salida, tarifa, aclaraciones resaltadas, a nombre de quién está la reserva (link a la ficha), su WhatsApp y, en los menores, el DNI del adulto responsable.
- **Imprimir:** abre el diálogo de impresión. En papel (A4 apaisado, letra de 14 px) va una tabla (N.º, columna "Llegó" para marcar, participante, DNI, edad, tarifa, aclaraciones, reserva y adulto responsable), sin la banda ni las solapas del panel.
- **Descargar CSV:** `asistentes-<salida>-<AAAA-MM-DD>.csv`, armado en el servidor, solo con sesión de admin y sin caché. Para Excel en español: separado por punto y coma, con BOM (acentos) y saltos de línea de Windows. Las celdas que empiezan con `=`, `+`, `-`, `@` o tabulación llevan un apóstrofo adelante, para que Excel no las tome como fórmula (las aclaraciones las escribe quien reserva). El WhatsApp va como `="549…"` para que Excel lo deje como texto y no lo muestre en notación científica.
- Sin confirmadas: "Todavía no hay reservas confirmadas." (sin botones). Salida inexistente o id inválido: "No encontramos la salida".

**Tests:** `tests/e2e/admin/a10-asistentes.spec.ts` (lista, pendientes afuera, impresión, CSV con y sin sesión). La lógica (orden, edad, CSV, fórmulas, nombre del archivo), en `tests/unit/attendees.test.ts`.

### A11. Ajustes: abrir o cerrar las reservas, WhatsApp e Instagram ✅ · Smoke

Solapa **Ajustes** (`/admin/ajustes`).

**Reservas**
- Muestra si están **Abiertas** o **Cerradas** (`app_config.bookings_enabled`). Cerradas: nadie puede reservar ni pagar; la cartelera se ve sin el botón "Reservar".
- **Abrir reservas** / **Cerrar reservas**. Cerrar pide confirmación.
- Si a Mercado Pago le falta configuración, lo avisa con los nombres de las variables que faltan (`MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `PAYMENT_SYNC_KEY`, `SITE_URL` con https), nunca sus valores. Abrir así pide confirmación: las reservas con costo no se podrían pagar o no se confirmarían solas. Las sin cargo funcionan igual.
- Si al mail de confirmación (P7) le falta configuración, lo avisa con los nombres de las variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`/`SMTP_PASSWORD`, `MAIL_FROM`, `SITE_URL`): las reservas se confirman igual, pero nadie recibe el mail.

**Contacto**
- **WhatsApp**: con código de país y de área (549 + área + número). Acepta espacios, guiones, paréntesis y `+`; se guarda solo con números. Si no empieza con 54 guarda igual, pero avisa. Lo usa el botón de WhatsApp de la página de la reserva (P6); vacío, el botón no aparece.
- **Instagram**: el usuario, con o sin `@`, o el link del perfil; se guarda solo el usuario. Aparece en la portada cuando no hay salidas.
- Los dos pueden quedar vacíos.

**Errores**
- WhatsApp inválido: "Escribí el número con código de país y de área, solo números (p. ej. 5493425123456)."
- Instagram inválido: "Escribí el usuario de Instagram (letras, números, punto o guion bajo; hasta 30)."

**Smoke:** abrir y cerrar las reservas (y verlo en la base); guardar WhatsApp e Instagram con errores, después normalizados, y el aviso de un número sin código de país.

### A12. Cambiar la contraseña del admin ✅ · Smoke

Solapa **Ajustes** (`/admin/ajustes`), sección **Tu cuenta**. Hay un solo admin (`ESPECIFICACION.md`, sección 1): no se crean ni se borran usuarios desde la app.

1. Muestra el email con el que entra el admin. El email no se cambia desde la app: Supabase pide confirmarlo por mail, así que se hace desde el panel de Supabase.
2. **Contraseña actual**, **Contraseña nueva** y **Repetí la contraseña nueva** → **Cambiar contraseña**.
3. En el servidor: la sesión tiene que ser del admin; la actual se verifica contra Supabase con un cliente aparte, sin tocar la sesión abierta; la nueva, de 12 caracteres a 72 bytes (límite de bcrypt), sin espacios al principio o al final y distinta de la actual.
4. Al cambiarla, se cierran las demás sesiones del admin (otro celular u otra compu); la actual sigue abierta. Los campos quedan vacíos y las contraseñas nunca vuelven al navegador.
5. "Listo, cambiaste tu contraseña…"

Si el admin se olvida la contraseña, no hay "Me olvidé la contraseña" (necesitaría mandar mails): se le pone una nueva desde el panel de Supabase (Authentication → Users). `npm run create-admin` no sirve para esto: si el usuario ya existe, no le cambia la contraseña.

**Errores**
- Actual equivocada: "La contraseña actual no es correcta."
- Nueva corta: "La contraseña nueva tiene que tener al menos 12 caracteres."
- Nueva igual a la actual: "La contraseña nueva tiene que ser distinta de la actual."
- No coinciden: "Las dos contraseñas nuevas no coinciden."
- Muchos intentos seguidos (Supabase limita los ingresos): "Demasiados intentos. Esperá unos minutos y probá de nuevo."

**Tests:** `tests/e2e/admin/a12-contrasena.spec.ts` (con un admin propio: errores, cambio, otra sesión cerrada, la vieja no entra y la nueva sí). Las validaciones, en `tests/unit/account.test.ts`.

---

## Público

Los flujos se detallan al implementar cada fase. La base local arranca con las reservas cerradas (como producción): los tests del público las abren y, al terminar, las dejan como estaban.

### P1. Ver la cartelera ✅ · Smoke
Home (`/`) con la portada de marca y "Próximas salidas": **una tarjeta por propuesta** con al menos una salida publicada o cerrada a futuro (borradores, canceladas y pasadas no aparecen).

Cada tarjeta: foto de portada (sin fotos, la ilustración del puente), óvalo con día y mes, título, fecha y hora, "+N fechas más" si tiene otras, bajada, precio y lugares. La fecha que muestra es la primera que acepta reservas; si ninguna, la próxima.
- **Precio:** un solo precio → "$7.000"; precios distintos o alguna tarifa gratis → "desde $X" (el menor pago); todas gratis → "Gratuita".
- **Lugares** (solo descuentan las confirmadas): "Quedan N lugares" (amarilla con 5 o menos), "Queda 1 lugar", "Cupo completo" (todas las fechas llenas) o "Inscripción cerrada".
- Ordenadas por la fecha que muestran. Toda la tarjeta lleva al detalle.
- Sin salidas: "Se vienen nuevas salidas", con el Instagram del Chimi si está cargado.

**Tests:** `tests/e2e/publico/p1-cartelera.spec.ts`. La lógica, en `tests/unit/listings.test.ts`.

### P2. Ver el detalle de una salida ✅ · Smoke
`/propuestas/[id]`: galería (la portada primero, se desliza), título, bajada, "Dónde nos vemos", descripción, "Qué incluye", "Qué llevar" y "Para tener en cuenta" (los vacíos no se muestran), y "Política de cancelación" (siempre está).

"Elegí tu fecha" (o "Fecha y tarifas" si hay una sola): cada próxima fecha publicada o cerrada, en orden, con sus tarifas, precios y lugares. **Reservar este día** solo en las fechas que aceptan reservas, y solo si las reservas están abiertas; si no, "Muy pronto vas a poder reservar tu lugar desde acá."

Sin fechas próximas, inexistente o con un id inválido: "Esta salida ya no está disponible".

**Tests:** `tests/e2e/publico/p2-detalle.spec.ts`. La lógica, en `tests/unit/proposal-detail.test.ts`. La política de cancelación, en la base, en `tests/db/cancellation-policy.test.ts`.

### P3. Reservar con participantes (y menores) ✅ · Smoke
Entrada: botón **Reservar este día** del detalle (solo si la fecha acepta reservas y las reservas están abiertas en la configuración).

1. **¿Cuántos van?** Botones − y + por tarifa. Máximo: 20 personas o los lugares libres (cupo − confirmadas), lo que sea menor. Siempre queda al menos una persona. Los participantes se agrupan en el orden de las tarifas.
2. **Quiénes van:** por persona, nombre y apellido, DNI (se acepta con puntos), fecha de nacimiento (dd/mm/aaaa; con el teclado numérico del celular, las barras se ponen solas) y aclaraciones opcionales. Si alguien es menor **el día de la salida**, aparece la etiqueta "Menor el día de la salida".
3. **Adulto responsable** (solo con un menor): uno de los participantes mayores u "Otro adulto que no viaja" con su DNI. Si se saca a la persona elegida, la elección se borra.
4. **Contacto:** nombre y apellido, WhatsApp (se acepta con `+54`, espacios o guiones; se guardan solo los números) y email, obligatorio desde el 18/12 ("Te mandamos la confirmación de la reserva y, si se cancela la salida, el aviso.", P7 y P8). El WhatsApp dice "Con código de área. Por acá te escribe el Chimi si hace falta."
5. **Resumen:** total y leyenda: "Después de enviar la reserva pagás con Mercado Pago. Tu lugar queda confirmado cuando se acredite tu pago." (total $0: "Esta reserva no se paga. Tu lugar queda confirmado al enviarla.", o "…cuando el Chimi apruebe tu inscripción." si la propuesta pide aprobarlas a mano, P5). La **política de cancelación** de la propuesta, el aviso de privacidad desplegable (finalidad, datos de salud, que se guardan para el registro de las salidas salvo que se pida borrarlos, los mails de la reserva (la confirmación y, si se cancela la salida, el aviso) desde el Gmail del Chimi, los servicios donde quedan guardados, Mercado Pago y cómo pedir ver, corregir o borrar por WhatsApp) y la casilla obligatoria: "Leí cómo se usan los datos y la política de cancelación, y acepto que los datos se usen para esta reserva, incluidas las aclaraciones de salud."
6. **Enviar reserva:** se crea pendiente (sin cargo: confirmada, P5) y se pasa a `/reserva/[id]`. El código secreto de la reserva queda en una cookie privada de esa página, nunca en la URL.

Errores (debajo de cada campo; el foco va al primero y el error se va al corregir el campo):
- "Escribí nombre y apellido." · "El DNI tiene que tener 7 u 8 números." · "Este DNI ya está en la persona N." · "Escribí la fecha de nacimiento como dd/mm/aaaa." (también si es futura)
- "Escribí tu nombre y apellido." · "Escribí un teléfono con código de área, por ejemplo 342 512-3456." · "Escribí tu email: por ahí te mandamos la confirmación." · "Revisá el email."
- "Como va un menor, elegí quién es el adulto responsable." · "El DNI del adulto responsable tiene que tener 7 u 8 números." · "El adulto responsable tiene que ser mayor de 18 el día de la salida." · "Completá el DNI y la fecha de nacimiento del adulto responsable."
- "Para reservar tenés que aceptar el uso de los datos."
- Si se llena mientras se completaba: "Se completó el cupo de esta salida mientras completabas el formulario." No se crea nada.
- Si un DNI ya tiene una reserva pendiente o confirmada en esa salida (desde el 18/12): "El DNI X ya tiene una reserva para esta salida." No se crea nada. Si la otra fue rechazada o cancelada, se puede.
- Si el admin cambió las tarifas con el formulario abierto: "Cambiaron las tarifas de esta salida. Recargá la página para ver las actuales." No se crea nada.
- Al sumar o sacar personas después de un error, los errores de cada persona se ocultan (las filas cambian de número).

Al volver atrás desde la reserva recibida no aparece el formulario lleno: "Ya enviaste esta reserva", con **Ver mi reserva** y **Hacer otra reserva** (formulario vacío). Así no se manda dos veces la misma.

Sin formulario: reservas cerradas ("Reservas en camino"), cupo completo, inscripción cerrada, o salida en borrador, cancelada, que ya empezó o inexistente ("Esta salida ya no está disponible").

**Reserva recibida** (`/reserva/[id]`): "¡Listo! Recibimos tu reserva" (si quedó confirmada, como una sin cargo, "Tu reserva"), con el estado, qué sigue, la salida (título, fecha y punto de encuentro), quiénes van con su tarifa, a nombre de quién está, el total y la política de cancelación que aceptó (la copia de la reserva, aunque después cambie la de la propuesta; las reservas anteriores a la política no la muestran). Sin DNI, aclaraciones, teléfono ni email. Estados: "Pendiente de pago", "Pendiente" (sin cargo, con aprobación manual), "Pago en revisión", "Pago rechazado", "Pago recibido" (pagada pero sin confirmar: la revisa el Chimi), "Confirmada", "Rechazada" (con el motivo) y "Cancelada"; si la salida se canceló, lo avisa con el motivo, si el Chimi lo escribió ("Esta salida se canceló: por lluvia"). El pago se explica en P4. Solo la ve el navegador donde se hizo la reserva (la cookie dura 60 días) o el que abrió el link de un mail (confirmación, P7, o aviso de cancelación, P8); en otro, o con un id que no existe: "No encontramos esta reserva". Si el id llega en mayúsculas, redirige a la dirección en minúsculas (la de la cookie).

**Tests:** `tests/e2e/publico/p3-reservar.spec.ts` recorre todo lo anterior (reserva completa con y sin menores, sin cargo, DNI con otra reserva en la salida, límites de cantidad, cada error y cada caso sin formulario) y verifica en la base lo que quedó guardado. `tests/e2e/publico/p3-reserva-recibida.spec.ts` prueba la página de la reserva: el resumen, la política aceptada aunque cambie, que no muestra datos sensibles, que otro navegador o un código ajeno no la ven, y cada estado. En la base, `tests/db/booking-summary.test.ts`. Las reglas también están en `tests/unit/booking-form.test.ts` y, en la base, en `tests/db/create-booking.test.ts`.

### P4. Pagar con Mercado Pago ✅ · Smoke
En la página de la reserva (`/reserva/[id]`), debajo del estado: **Pagar $X con Mercado Pago**.

1. El botón aparece solo si la reserva se puede pagar ahora (lo decide la base, `payment_block`): pendiente, con total mayor a $0, sin un pago aprobado ni en revisión, con las reservas abiertas, la salida publicada o cerrada y sin empezar, y con lugar para todos sus participantes. Si no, explica por qué cuando hace falta: "Ya no quedan lugares para todos los de esta reserva…", "La salida ya empezó…", "Esta salida ya no está disponible…", "Por ahora no se pueden hacer pagos…".
2. Al tocarlo, el servidor vuelve a revisar todo con el código de la cookie, crea el pago en Mercado Pago (Checkout Pro) por el total de la base y manda a la persona a pagar. El link vence a los 30 minutos; no se aceptan pagos en efectivo; el pago queda aprobado o rechazado en el momento.
3. Al terminar (o con "Volver al sitio"), Mercado Pago lleva a `/reserva/[id]/volver?payment_id=…`. Si quien vuelve tiene la cookie de la reserva, el servidor **consulta ese pago a Mercado Pago** y, si es de esta reserva, lo registra; después redirige a `/reserva/[id]` sin parámetros. Nunca usa el estado que viene en la URL.
4. Además, Mercado Pago avisa a `/api/mercadopago/webhook` (solo en producción: no puede avisar a la PC). Los avisos que no son de pagos (órdenes, o el formato viejo `?topic=…&id=…`) se contestan 200 sin hacer nada, para que Mercado Pago no los reintente. En los de pagos se verifica la firma con la clave secreta del webhook, se consulta el pago y se registra. Sin firma válida: 401, y queda un renglón en el log ("Aviso de pago … rechazado"). Si falla la consulta o la base, o la API todavía no devuelve el pago recién creado: 500, y Mercado Pago reintenta.
5. Registrar un pago aprobado, en pesos y por el total **confirma la reserva** con el control de cupo atómico, y sale el mail de confirmación si dejó email (P7). Sin lugar (u otro monto, o salida cancelada) queda "Pago recibido": pagada sin confirmar, para el Chimi. Un pago rechazado deja la reserva pendiente y se puede volver a pagar.

Errores: sin credenciales de Mercado Pago en el servidor, "Todavía no se puede pagar online. Escribile al Chimi."; si Mercado Pago no responde, "No pudimos conectarnos con Mercado Pago. Probá de nuevo en un ratito."

**Tests:** `tests/e2e/publico/p3-reserva-recibida.spec.ts` (el botón en cada estado y el aviso sin credenciales), `tests/e2e/publico/p4-pago.spec.ts` (la vuelta no confía en la URL, aviso sin firma), `tests/unit/payment.test.ts` (el pedido a Mercado Pago, sin red), `tests/unit/payment-sync.test.ts` (firma del aviso, lectura del pago), `tests/db/payment-sync-server.test.ts` (el camino completo con Mercado Pago simulado) y, en la base, `tests/db/booking-summary.test.ts` (cuándo se puede pagar), `tests/db/payments.test.ts` y `tests/db/approve-booking.test.ts`.

### P5. Reserva sin pago (total $0) ✅ · Smoke
Se decide por el **total de la reserva**, no por la salida: en una salida con tarifas pagas y gratis, si todos eligen tarifas gratis no se paga. Con una sola persona paga, ya hay que pagar.

Desde el 18/12 (`ESPECIFICACION.md`, sección 6 quinquies):
1. El formulario muestra "Sin cargo" y "Esta reserva no se paga. Tu lugar queda confirmado al enviarla."
2. Al enviarla, la base la crea y la **confirma en el mismo paso**, con el control de cupo atómico de la aprobación (dos a la vez por los últimos lugares se resuelven de a una). La página de la reserva dice "Confirmada" y "Tu lugar está confirmado. ¡Nos vemos en la salida!", sin botón de pago, y sale el mail de confirmación (P7). En la ficha del admin: "Confirmada … al reservar (sin cargo)".
3. Si no alcanza el lugar: "Se completó el cupo de esta salida mientras completabas el formulario." No se crea nada.

**Aprobación manual:** si la propuesta tiene marcada "Aprobar las reservas sin cargo a mano" (A2), el formulario dice "…cuando el Chimi apruebe tu inscripción.", la reserva queda **pendiente** y la página lo repite. El admin la aprueba desde la bandeja, en el grupo "Sin cargo, para aprobar" (A9), con la misma regla de cupo. Las sin cargo que estaban pendientes antes del 18/12 siguen ahí.

**Tests:** `tests/e2e/publico/p5-sin-pago.spec.ts` (confirmada sola con su mail, aprobación manual, sin lugar, una persona paga) y la salida toda gratuita en P3. En la base, `tests/db/free-bookings.test.ts` (también la concurrencia y el DNI repetido).

### P6. Aviso por WhatsApp ✅ · Smoke
En la página de la reserva (`/reserva/[id]`), debajo del resumen: **Escribile al Chimi por WhatsApp**. Abre WhatsApp (`wa.me`, en otra pestaña) con el número de **Ajustes** (A11) y este mensaje:

> ¡Hola Chimi! Soy Ana Pérez. Te escribo por mi reserva para Paseo por la Costanera, dom 20/12 · 18:00 (3 personas). Código de reserva: 1A2B3C4D.

- El código son los primeros 8 caracteres del id de la reserva: el Chimi lo busca en la bandeja (A9). Sin DNI, teléfonos, aclaraciones ni el link de la reserva.
- Aparece en todos los estados. Sin WhatsApp cargado en Ajustes, no aparece.
- En "No encontramos esta reserva" (otro navegador) también está, con un mensaje sin datos: "¡Hola Chimi! Tengo una consulta sobre mi reserva."

**Tests:** `tests/e2e/publico/p6-whatsapp.spec.ts` (el link y su mensaje, sin número, otro navegador) y la búsqueda en `tests/e2e/admin/a9-reservas.spec.ts`. La lógica (código, búsqueda, link, mensaje), en `tests/unit/whatsapp.test.ts`.

### P7. Mail de confirmación ✅ · Smoke
Cuando una reserva queda **confirmada** y quien reservó dejó su email, le llega un mail (`ESPECIFICACION.md`, sección 6 bis). Un solo mail por reserva; no hay mails al reservar, rechazar ni cancelar una reserva suelta (si se cancela la salida, va el aviso de P8).

1. **Cuándo se manda:** al confirmarse por el pago (aviso de Mercado Pago o vuelta a `/reserva/[id]/volver`, P4) o cuando el admin la aprueba (A9). La base lo "toma" una sola vez (`claim_confirmation_email`): si el aviso y la vuelta llegan juntos, sale uno. Si el mail falla, la reserva queda confirmada igual y la ficha del admin lo muestra.
2. **Asunto:** "Reserva confirmada: Una noche en el cementerio, sáb 20/3 · 21:00".
3. **Contenido:** salida, fecha y hora (de Argentina), punto de encuentro, personas, total, código de reserva, el botón **Ver mi reserva**, la política de cancelación de la reserva y el link al WhatsApp del Chimi (si está cargado en Ajustes). Sin DNI, teléfonos, fechas de nacimiento ni aclaraciones. Los textos van escapados en el HTML.
4. **Ver mi reserva:** `/reserva/[id]/abrir?codigo=…` con un código secreto propio del mail (la base guarda solo su hash). Si el código es de esa reserva, deja la cookie de la reserva y redirige a `/reserva/[id]`, sin el código en la dirección: anda en cualquier navegador. Si ese navegador ya tenía la cookie, no la pisa. Con un código que no anda: "No encontramos esta reserva". Si el admin reenvía el mail, el link del mail anterior deja de andar.
5. **Formulario (P3):** el email es obligatorio desde el 18/12; debajo dice "Te mandamos la confirmación de la reserva y, si se cancela la salida, el aviso." Las reservas anteriores sin email no reciben mails.
6. **Desde dónde:** en producción, la cuenta de Gmail del Chimi por SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`; ver `.env.example`). En la PC, Mailpit de Supabase local (`http://127.0.0.1:54324`): los mails no salen a nadie. Sin configuración, no se manda y Ajustes lo avisa (A11).

**Tests:** `tests/e2e/publico/p7-mail-confirmacion.spec.ts` (aprobar, el mail en Mailpit sin datos sensibles, el link en otro navegador, reenviar e invalidar el link viejo, reserva vieja sin email, código inventado, aviso del formulario). El armado del mail y la configuración, en `tests/unit/confirmation-email.test.ts`. En la base, `tests/db/confirmation-emails.test.ts` (una sola vez, en curso, reenviar, dos pedidos a la vez, el código del link en `booking_summary`, RLS).

### P8. Aviso por mail si se cancela la salida ✅ · Smoke
Cuando el admin cancela una salida que todavía no empezó (A6), las reservas **pendientes y confirmadas** con email reciben un mail (`ESPECIFICACION.md`, sección 6 quater). Las rechazadas y las canceladas, no. Un mail por reserva.

1. **Cuándo se manda:** al tocar **Cancelar salida**, de a uno, desde el servidor con la sesión del admin. La base "toma" cada envío una sola vez (`claim_cancellation_email`). Si un mail falla, la salida queda cancelada igual y la ficha de esa reserva lo muestra. Una salida que ya empezó se puede cancelar, pero no manda avisos.
2. **Asunto:** "Se canceló la salida: Una noche en el cementerio, sáb 20/3 · 21:00".
3. **Contenido:** la salida, la fecha que tenía, el **motivo** (si el admin lo escribió), personas, código de reserva, qué pasa con la plata ("Como ya pagaste, el Chimi te devuelve el dinero por Mercado Pago." si tiene un pago aprobado; si no, "No tenés que pagar nada."), el botón **Ver mi reserva** (con su propio código secreto, como en P7) y el link al WhatsApp del Chimi. Sin DNI, teléfonos, fechas de nacimiento ni aclaraciones. Los textos van escapados en el HTML.
4. **Página de la reserva:** "Esta salida se canceló: <motivo>".
5. **Ficha de la reserva (A9):** "Aviso de la cancelación enviado el…", "se está mandando", "No se pudo mandar…" o "No dejó email…", con **Reenviar aviso** (también después de cancelar la reserva para devolver el dinero). Las reservas **no** se cancelan solas: el admin las cancela y devuelve el dinero desde Mercado Pago.
6. **Desde dónde:** la misma cuenta y configuración que P7.

**Tests:** `tests/e2e/publico/p8-aviso-cancelacion.spec.ts` (cancelar con motivo, a quiénes llega y a quiénes no, el mail en Mailpit, el link en otro navegador con el motivo, reenviar desde la ficha, reserva sin email, salida sin reservas). El armado del mail, el motivo y los mensajes del panel, en `tests/unit/cancellation-email.test.ts`. En la base, `tests/db/cancellation-emails.test.ts` (solo admin, a quiénes, una sola vez, reenviar, el motivo y el código del link en `booking_summary`, RLS).

---

## Pendiente de decisión

Nada por ahora. Los datos de contacto y el interruptor de reservas se editan en **Ajustes** (A11). Alias, titular, CVU y bio de `app_config` no se usan y no tienen pantalla.
