# 🤖 Bot de WhatsApp para agendar citas

Bot para negocios que atienden con cita (clínicas, barberías, talleres, consultorios). Los clientes escriben por WhatsApp y el bot les muestra los servicios, los días y horarios libres, agenda la cita y avisa al encargado. Usa la **API oficial de WhatsApp Cloud (Meta)**, no librerías no oficiales que pueden hacer que bloqueen el número.

Incluye un **simulador web** para probar toda la conversación sin cuenta de Meta.

| Menú | Elegir horario | Cita confirmada |
|---|---|---|
| ![Menú](docs/1-menu.png) | ![Horarios](docs/3-horarios.png) | ![Confirmada](docs/4-confirmada.png) |

## ✨ Qué hace

- **Agenda citas** paso a paso con listas y botones de WhatsApp: servicio → día → hora → nombre → confirmación.
- **Solo ofrece horarios libres**: respeta el horario del negocio, la hora de almuerzo, los días cerrados y no ofrece horas que ya pasaron.
- **Evita citas dobles**: revisa otra vez que el horario siga libre justo antes de confirmar.
- **Servicios y precios, horario y ubicación** (envía el pin del mapa).
- **Mis citas**: el cliente ve sus próximas citas y puede cancelarlas.
- **Pasar a una persona**: si el cliente escribe *humano*, el bot avisa al encargado y deja de responder.
- **Entiende texto libre**: "quiero agendar", "¿cuánto cuesta?", "¿a qué hora abren?", o el número de la opción.
- **Avisos al encargado** por WhatsApp cuando hay una cita nueva o una cancelación.
- **Seguro**: verifica la firma de Meta en cada mensaje y no responde dos veces si Meta reenvía un mensaje.

## 🛠️ Tecnologías

Node.js · Express · WhatsApp Cloud API (Meta Graph API) · pruebas con `node:test` · Docker

## 🚀 Probarlo en 1 minuto (simulador)

```bash
git clone https://github.com/danielmorales632w-dotcom/whatsapp-bot-citas.git
cd whatsapp-bot-citas
npm install
npm start
```

Abre **http://localhost:3000** y escribe `hola`. A la derecha verás el panel con las citas que se van agendando.

## 🔧 Adaptarlo a otro negocio

Todo lo del negocio está en [`config/negocio.json`](config/negocio.json). No hay que tocar código:

| Campo | Para qué sirve |
|---|---|
| `nombre`, `direccion`, `ubicacion` | Datos del negocio y el pin del mapa |
| `servicios` | Lista de servicios con precio y descripción (máximo 10) |
| `horario` | Horario por día; `null` = cerrado |
| `almuerzo` | Rango de horas que no se ofrece |
| `duracionCitaMin` | Duración de cada cita (30, 45, 60…) |
| `diasParaAgendar` | Cuántos días hacia adelante se puede reservar |
| `minutosAnticipacion` | Tiempo mínimo antes de una cita para el mismo día |
| `mensajeBienvenida` | Saludo inicial (`{nombre}` y `{negocio}` se reemplazan solos) |

## 📲 Conectarlo a WhatsApp

1. En [Meta for Developers](https://developers.facebook.com/) crea una app con el caso de uso de **WhatsApp**.
2. En **WhatsApp → Configuración de la API** copia el **token de acceso** y el **identificador del número de teléfono**. Meta da un número de prueba gratis; agrega ahí tu celular como destinatario.
3. Copia `.env.example` como `.env` y llena `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` (una clave que tú inventas) y `WHATSAPP_APP_SECRET`.
4. Publica el servidor con una dirección HTTPS:
   - Para probar en tu computadora: `npx cloudflared tunnel --url http://localhost:3000` o `ngrok http 3000`.
   - Para dejarlo funcionando: súbelo a un servicio como Render o Railway con `npm start`.
5. En **WhatsApp → Configuración → Webhook** pon la URL `https://TU-DOMINIO/webhook` y la misma clave de `WHATSAPP_VERIFY_TOKEN`. Luego suscríbete al campo **messages**.
6. Escríbele `hola` al número de WhatsApp. 🎉

> El token temporal de Meta dura 24 horas. Para producción se crea un token permanente con un *usuario del sistema* en el Business Manager.

### Con Docker

```bash
docker build -t whatsapp-bot-citas .
docker run -p 3000:3000 --env-file .env -v "$(pwd)/data:/app/data" whatsapp-bot-citas
```

## 🗂️ Estructura

```
src/
  bot.js        Lógica de la conversación (no depende de WhatsApp)
  agenda.js     Cálculo de días y horarios libres
  whatsapp.js   Lectura del webhook, firma de Meta y envío de mensajes
  store.js      Guarda sesiones y citas en data/db.json
  server.js     Servidor Express: webhook + simulador
config/negocio.json   Datos del negocio
public/index.html     Simulador web con panel de citas
test/                 Pruebas automáticas
```

La lógica del bot está separada de WhatsApp: `bot.js` recibe un mensaje y devuelve respuestas. Por eso el simulador y las pruebas usan exactamente el mismo código que el bot real.

## ✅ Pruebas

```bash
npm test
```

16 pruebas cubren el flujo completo de agendar, horarios libres, almuerzo y fines de semana, citas dobles, cancelaciones, paso a una persona, lectura del webhook de Meta, verificación de firma y los límites de WhatsApp (3 botones, 10 filas por lista, largo de los textos).

## 📌 Notas

- Las citas se guardan en un archivo JSON, suficiente para un negocio pequeño. Si el servidor se aloja en un servicio con disco temporal, conviene montar un volumen o cambiar `store.js` por una base de datos (PostgreSQL, por ejemplo); el resto del bot no cambia.
- WhatsApp solo permite mensajes libres dentro de las 24 horas desde el último mensaje del cliente. Para recordatorios automáticos de citas se necesitarían plantillas aprobadas por Meta.

---

Hecho por [Daniel Morales](https://github.com/danielmorales632w-dotcom).
