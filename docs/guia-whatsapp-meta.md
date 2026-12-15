# Guía: cuenta de Meta para mandar WhatsApp desde CHIMITUR

Para que la app mande sola la confirmación de cada reserva por WhatsApp (como ya hace con el mail), Meta exige usar su **WhatsApp Business Platform**. Esta guía cuenta, paso a paso, qué tenés que crear y qué datos le tenés que pasar a la app.

Hecho esto, la app se programa en poco tiempo. Lo que más demora es el trámite con Meta.

> Las pantallas de Meta cambian seguido: si un botón no se llama exactamente así, buscá el equivalente. Ante la duda, la guía oficial está en <https://developers.facebook.com/docs/whatsapp/cloud-api/get-started>.

## Antes de empezar: qué necesitás

| Qué | Para qué |
|---|---|
| Una cuenta personal de Facebook | Meta la usa para identificarte como administrador. No se publica nada en ella. |
| Un **número de teléfono para la app** | Es el número desde el que van a salir los mensajes. Ver "El número" abajo. |
| Datos del emprendimiento | Nombre ("El Chimi Santafesino"), email, sitio (`https://chimitur.vercel.app`) y, si Meta pide verificar el negocio, CUIT o constancia de monotributo. |
| Una tarjeta de crédito o débito | Meta cobra cada mensaje de confirmación. |

### El número
- Un número que se da de alta en la plataforma de Meta, en general, **deja de funcionar en la app común de WhatsApp** (en el celular). No uses tu número personal.
- Lo más simple: **una línea nueva**, aunque sea un chip prepago, que pueda recibir un SMS o una llamada para el código de verificación. Si ese número ya tenía WhatsApp, hay que borrar esa cuenta de WhatsApp antes.
- Meta ofrece una opción para usar el mismo número en la app **WhatsApp Business** del celular y en la plataforma a la vez. Si te interesa usar tu número de WhatsApp Business actual, avisanos antes de empezar: hay que confirmar que esté disponible para tu cuenta, y el alta es distinta.

### Cuánto cuesta
- Crear la cuenta es gratis.
- Meta cobra **cada mensaje de plantilla** que manda la app (las confirmaciones lo son). El precio depende del país y del tipo de mensaje; para Argentina, una confirmación cuesta centavos de dólar. Mirá la tarifa vigente en <https://developers.facebook.com/docs/whatsapp/pricing> (tipo de mensaje: **utility**, "de utilidad").
- Los cobros van a la tarjeta que cargues en Meta, no a la app.

## Paso 1. Crear la cuenta de negocio (Meta Business)
1. Entrá a <https://business.facebook.com> con tu Facebook.
2. Creá una **cartera comercial** (business portfolio) con el nombre "El Chimi Santafesino", tu nombre y tu email.
3. Confirmá el email que te manda Meta.

## Paso 2. Crear la app de desarrollador
1. Entrá a <https://developers.facebook.com> con el mismo Facebook. Si es la primera vez, registrate como desarrollador (pide confirmar el teléfono o el email).
2. **Mis apps** → **Crear app**.
3. Nombre: `CHIMITUR`. Email de contacto: el tuyo.
4. Caso de uso: el que diga **conectar con clientes por WhatsApp** (o tipo de app **Negocios**).
5. Elegí la cartera comercial del paso 1.
6. En el panel de la app, agregá el producto **WhatsApp** si no aparece ya.

Meta crea una **cuenta de WhatsApp Business** y un **número de prueba**. Con el número de prueba solo se puede mandar a hasta 5 teléfonos que registres; sirve para probar la app antes de tener el número real.

## Paso 3. Agregar el número real
1. En la app: **WhatsApp** → **Configuración de la API** (API Setup) → **Agregar número de teléfono**.
2. **Nombre visible**: "El Chimi Santafesino". Es lo que ve la persona al recibir el mensaje. Meta lo revisa: tiene que coincidir con el nombre del emprendimiento.
3. Categoría: viajes o turismo, la que mejor encaje.
4. Ingresá el número del apartado "El número" y verificalo con el código que llega por SMS o llamada.
5. Si pide un **PIN de verificación en dos pasos** (6 dígitos), creálo y guardalo en un lugar seguro. Hace falta si algún día se cambia el número de lugar.

## Paso 4. Cargar el medio de pago
1. En <https://business.facebook.com> → **WhatsApp Manager** → **Facturación** (o "Configuración de pago").
2. Agregá la tarjeta y la moneda.

Sin medio de pago, Meta solo deja mandar mensajes de prueba.

## Paso 5. Verificar el negocio (si Meta lo pide)
1. **Configuración del negocio** → **Centro de seguridad** → **Iniciar verificación**.
2. Cargá los datos del emprendimiento y la documentación que pida (por ejemplo, constancia de CUIT o de monotributo, o una factura de un servicio a tu nombre).
3. Suele tardar de unos días a un par de semanas.

Sin verificación, Meta limita cuántas personas distintas pueden recibir mensajes por día. Para empezar alcanza, pero conviene hacerla.

## Paso 6. Crear la plantilla del mensaje
Los mensajes que manda el negocio sin que la persona haya escrito antes tienen que usar una **plantilla aprobada por Meta**.

1. **WhatsApp Manager** → **Plantillas de mensajes** → **Crear plantilla**.
2. Categoría: **Utilidad** (utility). Nombre: `reserva_confirmada`. Idioma: **Español (ARG)**, o **Español** si no aparece.
3. Texto propuesto (cada `{{n}}` lo completa la app):

   > ¡Hola {{1}}! Tu reserva para *{{2}}* el {{3}} está confirmada. Personas: {{4}}. Código de reserva: {{5}}. Para ver tu reserva, entrá al link que te mandamos por mail o escribinos por acá.

4. Meta pide un ejemplo de cada variable: `Ana`, `Una noche en el cementerio`, `sáb 20/3 · 21:00`, `2`, `1A2B3C4D`.
5. Enviala a revisión. Suele aprobarse en minutos o en un día. Si la rechazan, pasanos el motivo y la ajustamos.

El texto final lo podemos cambiar juntos antes de crearla: avisanos si querés otra cosa.

## Paso 7. Crear la clave para la app (token permanente)
La app necesita una clave para mandar mensajes en tu nombre. La de la pantalla "Configuración de la API" **vence en 24 horas**: hace falta una permanente.

1. **Configuración del negocio** → **Usuarios** → **Usuarios del sistema** → **Agregar**.
2. Nombre: `chimitur-app`. Rol: **Administrador**.
3. **Asignar activos**: la app `CHIMITUR` (control total) y la cuenta de WhatsApp (control total).
4. **Generar token**: elegí la app `CHIMITUR`, sin vencimiento, con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
5. Copiá el token **una sola vez** y cargalo directo en Vercel (paso 8). Meta no lo vuelve a mostrar.

**El token es como una contraseña:** quien lo tenga puede mandar mensajes con tu número y a tu costo. No lo mandes por WhatsApp, mail ni chat (tampoco a nosotros): cargalo vos en Vercel. Si se filtra, borralo en "Usuarios del sistema" y generá otro.

## Paso 8. Datos para la app
En **WhatsApp** → **Configuración de la API** vas a ver dos números: el **identificador del número de teléfono** (Phone number ID) y el **identificador de la cuenta de WhatsApp Business** (WhatsApp Business Account ID).

Cargá en Vercel (proyecto `reservas` → Settings → Environment Variables → Production):

| Variable | Valor |
|---|---|
| `WHATSAPP_TOKEN` | El token del paso 7 |
| `WHATSAPP_PHONE_NUMBER_ID` | El identificador del número de teléfono |
| `WHATSAPP_TEMPLATE` | `reserva_confirmada` (el nombre de la plantilla) |
| `WHATSAPP_TEMPLATE_LANG` | El código del idioma de la plantilla (`es_AR` o `es`) |

Los dos identificadores no son secretos: esos sí los podés compartir con nosotros.

## Checklist para avisarnos que está listo
- [ ] Cartera comercial creada
- [ ] App `CHIMITUR` con el producto WhatsApp
- [ ] Número real agregado y verificado, con el nombre visible aprobado
- [ ] Medio de pago cargado
- [ ] Verificación del negocio iniciada (o aprobada)
- [ ] Plantilla `reserva_confirmada` aprobada
- [ ] Token permanente cargado en Vercel como `WHATSAPP_TOKEN`
- [ ] `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` y `WHATSAPP_TEMPLATE_LANG` cargados en Vercel

Con eso, programamos el envío. Antes de salir a producción hay que sumar al formulario de reserva una casilla para que la persona acepte recibir la confirmación por WhatsApp (Meta lo exige), y probamos con el número de prueba.
