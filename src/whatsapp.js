// Todo lo que tiene que ver con la API oficial de WhatsApp Cloud (Meta).

import crypto from 'node:crypto';

// Convierte el webhook que manda Meta en una lista de mensajes simples:
// { idMensaje, telefono, nombrePerfil, texto, idOpcion }
export function leerWebhook(body) {
  const mensajes = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const contactos = value.contacts ?? [];
      for (const m of value.messages ?? []) {
        const contacto = contactos.find((c) => c.wa_id === m.from) ?? contactos[0];
        const base = { idMensaje: m.id, telefono: m.from, nombrePerfil: contacto?.profile?.name?.split(' ')[0] ?? '' };

        if (m.type === 'text') {
          mensajes.push({ ...base, texto: m.text?.body ?? '' });
        } else if (m.type === 'interactive') {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          if (r) mensajes.push({ ...base, texto: r.title, idOpcion: r.id });
        } else if (m.type === 'button') {
          mensajes.push({ ...base, texto: m.button?.text ?? '', idOpcion: m.button?.payload });
        } else {
          // audio, imagen, sticker, etc.: el bot no los entiende, se responde con el menú
          mensajes.push({ ...base, texto: '', tipoNoSoportado: m.type });
        }
      }
    }
  }
  return mensajes;
}

// Verifica que el webhook realmente venga de Meta (firma HMAC con el App Secret).
export function firmaValida(cuerpoCrudo, firma, appSecret) {
  if (!appSecret) return true; // en desarrollo se puede omitir; en producción configúralo siempre
  if (!firma?.startsWith('sha256=')) return false;
  const esperada = 'sha256=' + crypto.createHmac('sha256', appSecret).update(cuerpoCrudo).digest('hex');
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Convierte una respuesta interna del bot (ver bot.js) al formato JSON que pide WhatsApp.
export function aPayload(telefono, r) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: telefono };
  switch (r.tipo) {
    case 'texto':
      return { ...base, type: 'text', text: { body: r.texto, preview_url: false } };
    case 'botones':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: r.texto },
          action: { buttons: r.botones.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.titulo } })) },
        },
      };
    case 'lista':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: r.texto },
          action: {
            button: r.boton,
            sections: r.secciones.map((s) => ({
              title: s.titulo,
              rows: s.filas.map((f) => ({ id: f.id, title: f.titulo, ...(f.descripcion ? { description: f.descripcion } : {}) })),
            })),
          },
        },
      };
    case 'ubicacion':
      return { ...base, type: 'location', location: { latitude: r.lat, longitude: r.lng, name: r.nombre, address: r.direccion } };
    default:
      throw new Error(`Tipo de respuesta desconocido: ${r.tipo}`);
  }
}

// Envía un mensaje con la Cloud API. Se envían en orden y uno por uno para que lleguen en orden.
export function crearCliente({ token, phoneNumberId, version = 'v25.0' }) {
  const url = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
  return async function enviar(telefono, respuesta) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(aPayload(telefono, respuesta)),
    });
    if (!res.ok) {
      const detalle = await res.text();
      throw new Error(`WhatsApp respondió ${res.status}: ${detalle}`);
    }
    return res.json();
  };
}
