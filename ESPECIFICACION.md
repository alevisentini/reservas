# CHIMITUR: Especificación del MVP

App web mobile-first para que "El Chimi Santafesino" publique guiadas y salidas por Santa Fe y alrededores, y la gente reserve su lugar pagando con Mercado Pago.

## 1. Usuarios

- **Visitante / cliente:** ve las salidas, reserva y paga con Mercado Pago. No necesita cuenta.
- **Administrador:** solo el Chimi. Un único usuario con login. Desde Ajustes puede cambiar su contraseña (pidiendo la actual); el email y los olvidos de contraseña se resuelven desde Supabase.

## 2. Conceptos

- **Propuesta:** el "formato" de una salida (ej. "Una noche en el cementerio"). Tiene título, descripción, fotos, punto de encuentro, qué incluye, qué llevar y su política de cancelación.
- **Salida:** una fecha concreta de una propuesta. Tiene fecha y hora, cupo (aforo) y estado.
  - Eventos de única vez: una propuesta con una sola salida.
  - Eventos recurrentes: una propuesta con varias salidas. El admin puede **duplicar una salida a otra fecha** o generar varias de una vez (ej. "todos los sábados del mes").
- **Tarifa:** cada salida tiene una o más tarifas (ej. Adulto $7.000, Menor $4.500, Con degustación $9.000). Se pagan por participante.
  - **Salidas gratuitas:** una salida puede tener tarifa $0. No hay pago. Desde el 18/12 la reserva se confirma sola al enviarla, si hay lugar (misma regla de cupo); la propuesta puede pedir que el admin las apruebe a mano (sección 6 quinquies).
- **Reserva:** un pedido de lugares de una persona de contacto para una salida.
- **Participante:** cada persona que asiste, dentro de una reserva.

## 3. Datos

**Propuesta:** título, descripción corta y larga, fotos (una de portada y galería), punto de encuentro, qué incluye, observaciones, política de cancelación, si las reservas sin cargo se aprueban a mano (sección 6 quinquies).

**Salida:** propuesta, fecha y hora, cupo total, estado (borrador, publicada, cerrada, cancelada), tarifas, motivo de la cancelación (opcional, solo si está cancelada).

**Reserva:** salida, nombre y apellido del contacto, teléfono/WhatsApp, email (obligatorio desde el 18/12; las reservas anteriores pueden no tenerlo), estado, pagos de Mercado Pago (número de pago, estado, monto), monto total, fecha de creación, notas internas del admin, copia de la política de cancelación vigente al reservar.

**Participante:** reserva, nombre y apellido, DNI, tarifa elegida, fecha de nacimiento o marca "es menor de 18", aclaraciones (restricciones alimentarias, movilidad, etc.).

**Menores:** si un participante es menor, la reserva **debe** incluir el DNI de un adulto responsable (otro participante de la misma reserva o un campo aparte). Un DNI no permite saber la edad, por eso se pide fecha de nacimiento por participante. 

## 4. Estados de la reserva

1. **Pendiente:** la persona completó el formulario y todavía no tiene un pago aprobado (no pagó, el pago fue rechazado o está en proceso). Las de total $0 se confirman solas al enviarlas; quedan pendientes, hasta que el admin las apruebe, solo si la propuesta pide aprobarlas a mano (sección 6 quinquies). Una pendiente con pago aprobado y sin lugar es **"Pagada sin lugar"** (sección 6).
2. **Confirmada:** Mercado Pago aprobó el pago y había lugar (automático), la reserva era sin cargo y había lugar al enviarla (automático), o el admin la aprobó. **Recién acá se ocupan los lugares.**
3. **Rechazada:** el admin la rechaza y escribe el motivo.
4. **Cancelada:** cancelada manualmente por el admin (las devoluciones se gestionan fuera de la app, desde Mercado Pago).

## 5. Regla de cupo

Según lo definido: **el lugar queda reservado cuando se confirma el pago**, no antes. Esto implica:

- Las reservas pendientes **no descuentan** cupo.
- El cupo disponible = cupo total − participantes de reservas **confirmadas**.
- Al aprobar, el sistema revisa el cupo de forma atómica en la base de datos. Si no alcanza, **bloquea la aprobación** y avisa al admin ("faltan X lugares"), para que decida qué hacer (devolver el dinero, ofrecer otra fecha).
- Cuando una salida se llena con reservas confirmadas, se muestra "Cupo completo" y se cierra la reserva nueva.
- Dos aprobaciones simultáneas no pueden superar el cupo (se resuelve en la base de datos, con test).

**Riesgo a conocer:** como el pendiente no retiene lugar, varias personas pueden pagar por el último cupo y alguien quedará pagado sin lugar. Para minimizarlo:
- Aclarar en el formulario: *"Tu lugar queda confirmado cuando se acredite tu pago."*
- Mostrar el cupo restante solo en base a confirmadas.
- Antes de mandar a la persona a Mercado Pago, revisar que todavía haya lugar.
- Mostrar al admin primero las reservas pagadas sin lugar, para que decida (devolver el dinero, ofrecer otra fecha o subir el cupo).

## 5 bis. Pantallas

**Públicas**
1. Home: portada de marca + lista de próximas salidas (tarjetas).
2. Detalle de la salida: fotos, descripción, punto de encuentro, política de cancelación, tarifas, cupo restante, botón "Reservar".
3. Formulario de reserva: contacto, participantes (uno por tarifa elegida), aclaraciones, política de cancelación, aviso de privacidad.
4. Pago: resumen, monto total y botón "Pagar con Mercado Pago" (en la página de la reserva).
5. Confirmación: la misma página muestra el estado según el pago (confirmada, pago en proceso, rechazado, pagada sin lugar), más botón que abre WhatsApp con mensaje armado.

**Admin (con login)**
1. Lista de salidas: crear, editar, duplicar, cerrar, cancelar.
2. Editor de propuesta y salida (con fotos y tarifas).
3. Bandeja de reservas: primero las pagadas sin lugar, después las de total $0 por aprobar (de propuestas que las aprueban a mano, o anteriores al 18/12) y las pendientes de pago; datos del pago junto a los de la reserva, botones Aprobar / Rechazar / Cancelar.
4. Detalle de una salida: lista de participantes confirmados con DNI y aclaraciones, exportable (CSV o impresión) para el día de la salida.

## 6. Pago con Mercado Pago

Decidido al arrancar la fase 4 (reemplaza la transferencia con comprobante y la verificación manual).

- **Checkout Pro:** desde la página de su reserva, la persona va a Mercado Pago, paga ahí y vuelve. La app nunca ve ni guarda datos de tarjeta.
- **Monto:** el total que calculó la base al reservar. Mercado Pago recibe la reserva como referencia.
- **Solo Mercado Pago:** no hay transferencia ni subida de comprobante.
- **Confirmación automática:** cuando Mercado Pago aprueba el pago, la reserva se confirma sola con el mismo control de cupo atómico que la aprobación del admin (sección 5). Si justo no hay lugar, queda **"Pagada sin lugar"**: pendiente, con el pago aprobado, primera en la bandeja del admin.
- **Cómo se entera la app:** por el aviso de Mercado Pago (webhook, con la firma verificada) y cuando la persona vuelve a su reserva. En los dos casos el estado y el monto se consultan a Mercado Pago; nunca se confía en lo que llega en el aviso o en la dirección de vuelta. Cada pago se registra una sola vez.
- **Controles:** el pago tiene que ser de esa reserva, en pesos y por el total. Si no coincide, no confirma y queda para el admin.
- **Medios de pago:** sin efectivo (Rapipago, Pago Fácil) ni cajeros, porque tardan días en acreditarse. El pago queda aprobado o rechazado en el momento (modo binario de Mercado Pago).
- **Link de pago:** vence a los 30 minutos. Si vence, la persona genera otro desde su reserva, y se revisa de nuevo que se pueda pagar.
- **Cuándo se puede pagar:** la reserva está pendiente, con total mayor a $0, sin un pago aprobado ni en revisión, con las reservas abiertas, la salida publicada o cerrada y sin empezar, y con lugar para todos sus participantes (por confirmadas). Si no, la página explica por qué y no muestra el botón.
- **Pago rechazado o en proceso:** la reserva sigue pendiente. Si fue rechazado, la persona puede volver a intentar; si está en revisión, no puede pagar de nuevo hasta que se resuelva.
- **Total $0:** no pasa por Mercado Pago; se confirma sola al reservar, salvo que la propuesta pida aprobarlas a mano (sección 6 quinquies).
- **Devoluciones:** fuera de la app, desde Mercado Pago. Al cancelar una reserva pagada, el admin devuelve el dinero allá.
- **Credenciales:** las de la cuenta de Mercado Pago del Chimi, solo en variables de entorno del servidor.

## 6 bis. Mail de confirmación

Decidido el 15/12, después de la fase 5.

- **Cuándo:** un solo mail, cuando la reserva queda confirmada (pago aprobado, aprobación del admin o, si es sin cargo, al reservar). No hay mails al reservar, al rechazar ni al cancelar una reserva suelta. Si se cancela la salida, va el aviso de la sección 6 quater.
- **A quién:** a quien reservó. Desde el 18/12 el email es **obligatorio** en el formulario (se valida en el servidor y en la base); el formulario avisa: "Te mandamos la confirmación de la reserva y, si se cancela la salida, el aviso." Las reservas anteriores sin email no reciben mails.
- **Qué lleva:** salida, fecha y hora de Argentina, punto de encuentro, cantidad de personas, total, código de reserva, el botón "Ver mi reserva" y el WhatsApp del Chimi. Nunca DNI, teléfonos, fechas de nacimiento ni aclaraciones.
- **"Ver mi reserva":** abre la reserva desde cualquier navegador, con un código secreto propio del mail (la base guarda solo su hash). Si el admin reenvía el mail, el link del mail anterior deja de andar.
- **Una sola vez:** aunque la confirmación llegue por el aviso y por la vuelta de Mercado Pago a la vez, se manda un mail. Si falla, la reserva queda confirmada igual y la ficha del admin lo muestra, con un botón para reenviarlo.
- **Desde dónde:** la cuenta de Gmail del Chimi, por SMTP con una contraseña de aplicación de Google, solo en variables de entorno del servidor. Sin dominio propio por ahora.
- **Política de cancelación:** el mail lleva la de la reserva (sección 6 ter).

## 6 ter. Política de cancelación

Decidido el 15/12.

- **Por propuesta:** cada propuesta tiene su propia política, porque hay salidas simples y otras más complejas (por ejemplo, viajes a Buenos Aires). El admin la escribe en el editor de la propuesta; es obligatoria, de hasta 2.000 caracteres.
- **Texto de siempre:** las propuestas nuevas (y las que ya existían) arrancan con: *"Si cancelás hasta 24 horas antes de la salida, te devolvemos el 100 %. Después, no hay devolución. Para cancelar, escribile al Chimi por WhatsApp con tu código de reserva."*
- **Dónde se ve:** en el detalle de la propuesta, en el formulario de reserva (antes de aceptar: la casilla dice "Leí cómo se usan los datos y la política de cancelación, y acepto…"), en la página de la reserva y en el mail de confirmación.
- **Copia en cada reserva:** al reservar, la base guarda en la reserva la política vigente. Si el Chimi la cambia después, las reservas hechas siguen con la que aceptaron. La copia no se edita. Las reservas anteriores a esta decisión no tienen copia y no muestran política.
- **Cómo se cancela:** la persona le escribe al Chimi por WhatsApp; el admin cancela la reserva y devuelve el dinero desde Mercado Pago (sección 6). La app no calcula devoluciones.

## 6 quater. Aviso de cancelación de una salida

Decidido el 18/12.

- **Cuándo:** cuando el admin cancela una salida que todavía no empezó. Al cancelar, puede escribir un motivo opcional (por ejemplo, "por lluvia"), de hasta 300 caracteres, que va en el mail y en la página de la reserva. Una salida que ya pasó se puede cancelar, pero no manda avisos.
- **A quién:** a las reservas pendientes y confirmadas de esa salida que tienen email (las pendientes también: ya no van a poder pagar y les sirve saberlo). Las rechazadas y las canceladas no reciben nada. Un mail por reserva, una sola vez.
- **Qué lleva:** la salida, la fecha que tenía, el motivo, cantidad de personas, código de reserva, qué pasa con la plata ("Como ya pagaste, el Chimi te devuelve el dinero por Mercado Pago" si tiene un pago aprobado; si no, "No tenés que pagar nada"), el botón "Ver mi reserva" (con un código secreto propio, como el de la sección 6 bis) y el WhatsApp del Chimi. Nunca DNI, teléfonos, fechas de nacimiento ni aclaraciones.
- **Cómo se ve en el panel:** al cancelar, el panel dice a cuántas reservas se les va a avisar y, después, cuántos mails salieron. La ficha de cada reserva muestra si el aviso salió, con un botón para reenviarlo.
- **Las reservas no se cancelan solas:** el admin las sigue cancelando y devolviendo el dinero desde Mercado Pago, como antes (sección 9 bis).
- **Gmail:** el aviso sale de la misma cuenta que la confirmación, que tiene un límite de mails por día. Para el tamaño de las salidas del Chimi no es un problema.

## 6 quinquies. Reservas sin cargo

Decidido el 18/12 (antes el admin aprobaba cada una a mano).

- **Se confirman solas:** una reserva de total $0 queda confirmada al enviarla, con el mismo control de cupo atómico que la aprobación del admin (sección 5). Dos reservas a la vez por los últimos lugares se resuelven de a una: nunca se supera el cupo.
- **Sin lugar:** si no alcanza el lugar para todos, la reserva no se crea y el formulario lo dice. No queda pendiente.
- **Qué ve la persona:** el formulario avisa "Esta reserva no se paga. Tu lugar queda confirmado al enviarla."; después, su reserva aparece confirmada y le llega el mail de confirmación (sección 6 bis).
- **Aprobación manual (opcional):** cada propuesta tiene la casilla "Aprobar las reservas sin cargo a mano", desmarcada de entrada. Si se marca (por ejemplo, para un cupo muy chico o una invitación especial), las reservas sin cargo quedan pendientes y el admin las aprueba como antes; el formulario dice "…cuando el Chimi apruebe tu inscripción."
- **En el panel:** la ficha de la reserva dice "Confirmada … al reservar (sin cargo)". No tiene quién la aprobó, porque no la aprobó nadie.
- **Las pendientes anteriores:** las reservas sin cargo que ya estaban pendientes no cambian; el admin las resuelve a mano.
- **DNI repetido:** un mismo DNI no puede estar en dos reservas activas (pendientes o confirmadas) de la misma salida, sean pagas o sin cargo: "El DNI X ya tiene una reserva para esta salida." Si la otra reserva fue rechazada o cancelada, se puede volver a reservar.

## 7. Privacidad y datos personales

- DNI, restricciones alimentarias y datos de pago son datos sensibles: solo los ve el admin.
- Nunca se muestran en páginas públicas ni en listados accesibles sin login.
- Aviso de privacidad y finalidad en el formulario (Ley 25.326). Revisado con el Chimi el 15/12: además de la finalidad, dice que los datos se guardan para llevar el registro de las salidas, que el mail de confirmación sale de la cuenta de Gmail del Chimi (desde el 18/12: la confirmación y, si se cancela la salida, el aviso) y que los datos quedan en los servicios que usa la app para funcionar (base de datos y alojamiento), sin compartirse con terceros para otra cosa.
- **Conservación (decidido el 15/12):** se guarda todo, siempre, para llevar el registro de las salidas. No hay borrado automático ni botón para borrar.
- **Pedidos de borrado:** la persona los hace por WhatsApp. El Chimi borra los datos a mano desde Supabase, con ayuda del desarrollo.

## 8. Fuera del MVP

Devoluciones desde la app, cuentas de usuario, lista de espera, avisos automáticos por WhatsApp, reportes, multi-administrador.

## 9. Fases de desarrollo

1. Proyecto base, marca CHIMITUR, base de datos, login del admin.
2. Admin: propuestas, salidas, tarifas, fotos, duplicar salida.
3. Público: home, detalle, formulario de reserva con participantes y menores.
4. Pago: checkout de Mercado Pago con confirmación automática, bandeja del admin, aprobar/rechazar/cancelar con control de cupo.
5. Lista de asistentes, exportación, botón de WhatsApp, pulido y despliegue.

## 9 bis. Decisiones tomadas (fase 2)

- **Cupo menor que los confirmados:** no se puede bajar el cupo de una salida por debajo de los participantes ya confirmados. Se bloquea con un aviso.
- **Tarifas con reservas:** una tarifa que ya eligió algún participante no se puede borrar. Su precio sí se puede cambiar, con un aviso de que no recalcula el monto de las reservas existentes.
- **Cancelar una salida con reservas:** cambia el estado de la salida y la saca de la cartelera. Cada reserva la gestiona el admin a mano (fase 4). Las devoluciones se hacen fuera de la app. Desde el 18/12 también se avisa por mail a quienes reservaron (sección 6 quater).
- **Borrar:** solo se pueden borrar propuestas y salidas en borrador y sin reservas. El resto se cancela.
- **Cancelada es final:** una salida cancelada no se reactiva. Para reprogramarla, se duplica.
- **Salidas pasadas:** no se pueden publicar ni reabrir; solo cancelar.
- **Publicar exige tarifas:** una salida sin tarifas no se puede publicar.
- **Tarifas mixtas (pago o no):** se decide por el total de la reserva. Total $0: sin pago ni comprobante; desde el 18/12 se confirma sola al reservar si hay lugar, salvo que la propuesta pida aprobarlas a mano (sección 6 quinquies). Total mayor a $0: pago con Mercado Pago (sección 6; antes era transferencia y comprobante).
- **Precio $0 en pantalla:** nunca se muestra "$0"; se muestra la leyenda "Gratuita".
- **Cambiar la fecha con reservas confirmadas:** se permite (por ejemplo, postergar por lluvia). Se avisa al admin que tiene que avisarles, y el cambio queda registrado con quién y cuándo.
- **Salidas canceladas o pasadas:** no se editan (fecha, cupo ni tarifas). Para reprogramar o repetir, se duplican.
- **Fechas pasadas:** no se puede guardar una salida ni crear copias con fecha u hora ya pasadas.
- **Formato de precio:** pesos enteros. El punto solo vale como separador de miles (`7.000`); "4.5" o "4500,50" se rechazan.
- **Duplicar:** las copias nacen en borrador, con el mismo cupo y tarifas, hasta 60 por vez. Si una fecha coincide con otra salida de la misma propuesta, se avisa sin bloquear.

## 9 ter. Decisiones tomadas (fase 3)

- **Cartelera:** una tarjeta por propuesta (no por salida), con su próxima fecha y "+N fechas más" si tiene otras. La fecha se elige en el detalle de la propuesta. Solo aparecen propuestas con alguna salida publicada o cerrada a futuro.
- **Precio en la tarjeta:** "desde $X", con el menor precio pago entre sus próximas salidas. Si todas las tarifas son $0, "Gratuita". Las tarifas completas se ven en el detalle.
- **Cupo completo:** una salida sin lugares libres (por confirmadas) muestra "Cupo completo" y no acepta reservas. Una salida cerrada por el admin con lugares libres muestra "Inscripción cerrada" y tampoco acepta reservas. Si ninguna fecha de una propuesta acepta reservas, la tarjeta lo indica.
- **Hasta cuándo se reserva:** hasta la hora de inicio de la salida.
- **Tamaño de una reserva:** de 1 a 20 participantes, y nunca más que los lugares libres de esa salida al momento de reservar. Como las pendientes no retienen lugar, eso no garantiza el cupo: lo garantiza la aprobación (sección 5).
- **Menores:** la edad se calcula **al día de la salida**. Es menor quien no cumplió 18 años ese día. Si hay al menos un menor, la reserva exige un adulto responsable: se elige uno de los participantes que sea mayor ese día, o se carga un DNI aparte. Se valida en el servidor y en la base.
- **DNI:** obligatorio para todos los participantes, también para los menores. Solo números, 7 u 8 dígitos (se aceptan puntos al escribirlo). Desde el 18/12, un DNI no puede estar en dos reservas activas de la misma salida (sección 6 quinquies).
- **Teléfono:** se acepta con espacios, guiones, paréntesis o `+54`; se guardan solo los números (8 a 15).
- **Total de la reserva:** lo calcula la base con los precios vigentes de las tarifas; nunca se toma del navegador.
- **Lanzamiento por etapas:** la fase 3 se publica sin esperar a la fase 4. Mientras no exista el pago, las reservas quedan **cerradas en la base** (interruptor en la configuración) y el botón "Reservar" no se muestra. Se abren cuando esté la fase 4.
- **Aviso de privacidad:** lo redacta el desarrollo según la Ley 25.326 y lo revisan el Chimi y el responsable del proyecto antes de abrir las reservas (revisado el 15/12, sección 7).
- **Política de cancelación:** no se mostraba hasta tener el texto. Decidida el 15/12: una por propuesta (sección 6 ter).

## 10. Decisiones pendientes (para el Chimi)

- [x] Política de cancelación: una por propuesta; la de siempre es 24 horas (100 % antes, nada después) (decidido el 15/12, sección 6 ter).
- [x] Conservación de los datos: se guarda todo, siempre; los pedidos de borrado, por WhatsApp (decidido el 15/12, sección 7).
- [ ] Cuenta de Mercado Pago del Chimi con una aplicación de Checkout Pro y sus credenciales (de prueba y de producción).
- [x] Medios de pago: sin efectivo, solo medios que se acreditan en el momento (decidido en la fase 4, sección 6).
- [x] Vencimiento del link de pago: 30 minutos (decidido en la fase 4, sección 6).