# Ideas para CHIMITUR

Funcionalidades posibles para después del MVP, ordenadas por cuánto le sirven al Chimi frente a lo que cuestan. Nada de esto está decidido: cada idea se charla y se especifica en `ESPECIFICACION.md` antes de programarla.

Actualizado al 18/12/2026.

## Ya hecho después del MVP

| Qué | Cuándo |
|---|---|
| Cambiar la contraseña del admin desde Ajustes (A12) | 15/12 |
| Mail de confirmación de la reserva, con link para verla desde cualquier dispositivo (P7) | 15/12 |
| Política de cancelación por propuesta, con copia en cada reserva (de siempre: 24 horas, 100 % antes y nada después) | 15/12 |
| Aviso de privacidad revisado: se guarda todo para el registro de las salidas; los pedidos de borrado, por WhatsApp | 15/12 |
| Aviso por mail a quienes reservaron cuando se cancela una salida, con motivo opcional (P8); el email pasa a ser obligatorio al reservar | 18/12 |
| Las reservas sin cargo se confirman solas al enviarlas, si hay lugar (con opción de aprobarlas a mano por propuesta); un DNI no puede estar en dos reservas activas de la misma salida (P5) | 18/12 |

## Pendiente de decisión del Chimi

Nada por ahora. Decidido el 15/12: la conservación de los datos (se guarda todo, siempre; no habrá botón "Borrar datos"), la política de cancelación (una por propuesta) y el aviso de privacidad (`ESPECIFICACION.md`, secciones 6 ter y 7). Conviene que alguien que conozca Defensa del Consumidor lea la política de cancelación de siempre.

## Mediano plazo

### Avisar por WhatsApp desde el panel
Botón en la ficha de la reserva (y en la lista de asistentes) que abre el WhatsApp del Chimi con el número de la persona y un mensaje ya escrito: confirmación, recordatorio, suspensión por lluvia, cambio de fecha. El Chimi solo toca Enviar.
- **A favor:** gratis, sin trámites, sale de su número de siempre.
- **En contra:** un toque por persona; no es automático.
- **Planificado y suspendido el 15/12**, para retomar más adelante. Lo que surgió al planificarlo:
  - El teléfono se guarda como lo escribió la persona, solo con los números (`3425123456`, `03425123456`, `5493425123456`…). Para WhatsApp hace falta 549 + área + número: hay que normalizarlo (sacar el 0, agregar 549, sacar el "15" cuando se pueda detectar sin ambigüedad) y no mostrar el botón si no se puede.
  - Por decidir: qué avisos (confirmación, recordatorio, suspensión o cambio con un espacio para completar, mensaje libre) y si van solo en la ficha o también en la lista de asistentes (para avisar a todos los de una salida).
  - La app no puede saber si el Chimi tocó Enviar: no se registraría el envío.

### Lista de espera
Cuando una salida se llena, la gente se anota; si se libera un lugar, se avisa a los primeros (por mail, o por WhatsApp desde el panel). Encaja con la regla de cupo: las pendientes no retienen lugar.

### Devoluciones desde la app
Botón "Devolver" en la ficha que use la API de Mercado Pago, en lugar de ir a la cuenta de Mercado Pago. El aviso de devolución ya funciona (la ficha muestra "Devuelto" sola). Habilitaría devoluciones parciales (por ejemplo, 50 % si se cancela con poca anticipación) si la política de cancelación las prevé.

### Pasar una reserva a otra fecha
Para las suspensiones por lluvia: mover la reserva (con su pago) a otra salida de la misma propuesta, con el control de cupo. Hoy hay que cancelar y volver a reservar y pagar.

### Reportes simples
Por mes: salidas hechas, personas, recaudación y ocupación promedio por propuesta. Ayuda a decidir qué salidas repetir.

### Recordatorio por mail el día anterior
Un mail automático 24 horas antes de la salida, con el punto de encuentro y qué llevar. Usa lo mismo que el mail de confirmación; hace falta una tarea programada (Vercel Cron o Supabase).

### "Me olvidé la contraseña" para el admin
Un link en el login del panel que le manda al Chimi un mail para elegir una contraseña nueva. Hoy, si se la olvida, hay que ponerle una nueva desde el panel de Supabase.
- Los mails de Auth (recuperar contraseña, confirmar email) los manda Supabase, no la app. El servidor de mail que trae Supabase de fábrica manda muy pocos y puede no llegar a direcciones externas: hay que configurar en Supabase (Authentication → SMTP) la misma cuenta de Gmail del mail de confirmación.
- Falta una pantalla para escribir la contraseña nueva al volver del link, con las mismas reglas que "Tu cuenta" (A12).

### Cambiar el email del admin desde el panel
En Ajustes → "Tu cuenta", junto al cambio de contraseña. Hoy se cambia desde el panel de Supabase.
- Supabase manda un mail de confirmación a la dirección nueva (y, según la configuración, también a la vieja): necesita el mismo SMTP de Supabase que "Me olvidé la contraseña". Conviene hacer las dos juntas.
- Pedir la contraseña actual antes de cambiarlo, como en el cambio de contraseña.

## Largo plazo

### Confirmación automática por WhatsApp
Como el mail de confirmación, pero por WhatsApp, a todos (el teléfono es obligatorio). Requiere la WhatsApp Business Platform de Meta: cuenta de negocio, un número dedicado, plantillas aprobadas y un costo por mensaje. El paso a paso está en [`guia-whatsapp-meta.md`](guia-whatsapp-meta.md). Tiene sentido cuando haya volumen o si los avisos manuales se vuelven pesados.

### Avisos automáticos por WhatsApp
Con la misma cuenta de Meta: recordatorio del día anterior, suspensión a todos los de una salida, cambio de fecha. Cada tipo de aviso necesita su plantilla.

### Un ayudante con acceso limitado
Un segundo usuario que solo vea la lista de asistentes el día de la salida (por ejemplo, alguien que recibe a la gente). Solo si el Chimi trabaja con más personas: suma un rol y más gente con acceso a datos sensibles.

### Cupones y precios especiales
Descuentos para grupos, escuelas o quienes vuelven; códigos promocionales para difundir en Instagram.

### Reseñas después de la salida
Un mail (o WhatsApp) después de la salida con un link para dejar comentario y fotos, que se muestren en la propuesta. Sirve como prueba social para quien llega desde Instagram.

### Dominio propio
Por ejemplo `chimitur.com.ar`: el sitio se ve más serio y los mails pueden salir de `reservas@chimitur.com.ar` en lugar del Gmail del Chimi, con mejor llegada a la bandeja de entrada.

## Lo que no haríamos

- **Cuentas de usuario para el público.** Reservar sin registrarse es una ventaja cuando la gente llega desde Instagram en el celular.
- **Mandar WhatsApp con librerías no oficiales** (que manejan un WhatsApp común como si fuera una persona). Violan los términos de WhatsApp y pueden hacer que bloqueen el número del Chimi.
- **Cobrar por fuera de Mercado Pago** (transferencia con comprobante). Se reemplazó en la fase 4 porque obligaba a revisar cada pago a mano.
