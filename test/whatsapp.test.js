import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { leerWebhook, firmaValida, aPayload } from '../src/whatsapp.js';
import { lista, botones } from '../src/bot.js';

// Ejemplo real del formato que manda Meta al webhook
const webhook = (mensaje) => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { contacts: [{ wa_id: '50255551234', profile: { name: 'Ana López' } }], messages: [{ from: '50255551234', id: 'wamid.1', ...mensaje }] } }] }],
});

test('lee mensajes de texto', () => {
  const [m] = leerWebhook(webhook({ type: 'text', text: { body: 'hola' } }));
  assert.deepEqual(m, { idMensaje: 'wamid.1', telefono: '50255551234', nombrePerfil: 'Ana', texto: 'hola' });
});

test('lee respuestas de botones y listas', () => {
  const [b] = leerWebhook(webhook({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'confirmar', title: 'Confirmar' } } }));
  assert.equal(b.idOpcion, 'confirmar');
  const [l] = leerWebhook(webhook({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'limpieza', title: 'Limpieza dental' } } }));
  assert.equal(l.idOpcion, 'limpieza');
});

test('ignora avisos de estado (entregado, leído) y marca audios como no soportados', () => {
  const estados = { entry: [{ changes: [{ value: { statuses: [{ id: 'x', status: 'read' }] } }] }] };
  assert.equal(leerWebhook(estados).length, 0);
  const [audio] = leerWebhook(webhook({ type: 'audio', audio: { id: '1' } }));
  assert.equal(audio.tipoNoSoportado, 'audio');
});

test('verifica la firma de Meta', () => {
  const cuerpo = Buffer.from('{"a":1}');
  const firma = 'sha256=' + crypto.createHmac('sha256', 'secreto').update(cuerpo).digest('hex');
  assert.ok(firmaValida(cuerpo, firma, 'secreto'));
  assert.ok(!firmaValida(cuerpo, firma, 'otro'));
  assert.ok(!firmaValida(cuerpo, undefined, 'secreto'));
});

test('arma el JSON de listas y botones como lo pide WhatsApp, respetando sus límites', () => {
  const pl = aPayload('502', lista('Elige', 'Un botón con texto muy largo', [{ id: 'a', titulo: 'Un título demasiado largo para WhatsApp', descripcion: 'x' }]));
  assert.equal(pl.interactive.type, 'list');
  assert.ok(pl.interactive.action.button.length <= 20);
  assert.ok(pl.interactive.action.sections[0].rows[0].title.length <= 24);

  const pb = aPayload('502', botones('¿Confirmo?', [{ id: '1', titulo: 'Uno' }, { id: '2', titulo: 'Dos' }, { id: '3', titulo: 'Tres' }, { id: '4', titulo: 'Cuatro' }]));
  assert.equal(pb.interactive.action.buttons.length, 3, 'WhatsApp permite máximo 3 botones');
  assert.deepEqual(pb.interactive.action.buttons[0], { type: 'reply', reply: { id: '1', title: 'Uno' } });
});
