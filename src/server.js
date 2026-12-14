// Servidor web: recibe los mensajes de WhatsApp (webhook) y sirve el simulador.

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { responder, texto } from './bot.js';
import { crearStore } from './store.js';
import { leerWebhook, firmaValida, crearCliente } from './whatsapp.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
cargarEnv(path.join(raiz, '.env'));

const config = {
  puerto: Number(process.env.PORT ?? 3000),
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
  token: process.env.WHATSAPP_TOKEN,
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
  appSecret: process.env.WHATSAPP_APP_SECRET,
  version: process.env.GRAPH_API_VERSION ?? 'v25.0',
  telefonoEncargado: process.env.TELEFONO_ENCARGADO, // recibe avisos de citas nuevas (ej. 50212345678)
  simulador: process.env.SIMULADOR !== 'false',
};

const negocio = JSON.parse(fs.readFileSync(path.join(raiz, 'config', 'negocio.json'), 'utf8'));
const store = crearStore(path.join(raiz, 'data', 'db.json'));
const whatsappActivo = Boolean(config.token && config.phoneNumberId);
const enviar = whatsappActivo ? crearClienteSeguro() : null;

const app = express();
// Se guarda el cuerpo "crudo" para poder verificar la firma de Meta.
app.use(express.json({ verify: (req, _res, buf) => (req.cuerpoCrudo = buf) }));

// 1) Verificación del webhook: Meta llama aquí una vez al configurarlo.
app.get('/webhook', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === config.verifyToken;
  if (ok) return res.status(200).send(req.query['hub.challenge']);
  res.sendStatus(403);
});

// 2) Mensajes entrantes de WhatsApp.
const procesados = new Set(); // Meta puede reenviar el mismo mensaje; así no se contesta dos veces
app.post('/webhook', (req, res) => {
  if (!firmaValida(req.cuerpoCrudo, req.get('x-hub-signature-256'), config.appSecret)) return res.sendStatus(401);
  res.sendStatus(200); // se responde rápido a Meta y se procesa después

  for (const mensaje of leerWebhook(req.body)) {
    if (procesados.has(mensaje.idMensaje)) continue;
    procesados.add(mensaje.idMensaje);
    if (procesados.size > 1000) procesados.delete(procesados.values().next().value);
    atenderMensaje(mensaje).catch((e) => console.error('Error atendiendo mensaje:', e.message));
  }
});

async function atenderMensaje(mensaje) {
  const { respuestas, avisos } = responder(mensaje, { negocio, store });
  if (mensaje.tipoNoSoportado) respuestas.unshift(texto('Por ahora solo entiendo mensajes de texto 🙏'));
  for (const r of respuestas) await enviar(mensaje.telefono, r);
  for (const aviso of avisos) await avisarEncargado(aviso);
}

async function avisarEncargado(aviso) {
  console.log('[AVISO]', aviso);
  if (whatsappActivo && config.telefonoEncargado) {
    // Nota: WhatsApp solo deja mandar mensajes libres si el encargado escribió al número en las últimas 24 h.
    await enviar(config.telefonoEncargado, texto(aviso)).catch((e) => console.error('No se pudo avisar al encargado:', e.message));
  }
}

// 3) Simulador: misma lógica del bot, pero desde el navegador y sin cuenta de Meta.
if (config.simulador) {
  app.use(express.static(path.join(raiz, 'public')));
  const avisosSimulador = [];

  app.post('/api/simular', (req, res) => {
    const { telefono = '50200000000', nombre = '', texto: t = '', idOpcion } = req.body ?? {};
    const salida = responder({ telefono, nombrePerfil: nombre, texto: t, idOpcion }, { negocio, store });
    salida.avisos.forEach((a) => avisosSimulador.unshift({ hora: new Date().toISOString(), texto: a }));
    res.json(salida);
  });

  app.get('/api/panel', (_req, res) => {
    res.json({ negocio: negocio.nombre, citas: store.todasLasCitas(), avisos: avisosSimulador.slice(0, 20) });
  });
}

app.listen(config.puerto, () => {
  console.log(`Bot de ${negocio.nombre} escuchando en el puerto ${config.puerto}`);
  console.log(whatsappActivo ? '✔ WhatsApp Cloud API configurada' : '• WhatsApp sin configurar (solo simulador). Revisa el archivo .env');
  if (config.simulador) console.log(`• Simulador: http://localhost:${config.puerto}`);
  if (whatsappActivo && !config.appSecret) console.warn('⚠ Falta WHATSAPP_APP_SECRET: no se está verificando la firma de Meta');
});

function crearClienteSeguro() {
  return crearCliente({ token: config.token, phoneNumberId: config.phoneNumberId, version: config.version });
}

// Lector mínimo de archivos .env (así no hace falta instalar otra librería).
function cargarEnv(archivo) {
  if (!fs.existsSync(archivo)) return;
  for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
