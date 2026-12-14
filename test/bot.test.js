import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { responder } from '../src/bot.js';
import { crearStore } from '../src/store.js';
import { horariosLibres, diasDisponibles } from '../src/agenda.js';

const negocio = JSON.parse(fs.readFileSync(new URL('../config/negocio.json', import.meta.url)));
// Lunes 14 de diciembre de 2026, 08:00 en Guatemala (14:00 UTC)
const LUNES_8AM = new Date('2026-12-14T14:00:00Z');

function conversacion(ahora = LUNES_8AM) {
  const store = crearStore(null); // en memoria
  const tel = '50255551234';
  const decir = (texto, idOpcion) => responder({ telefono: tel, nombrePerfil: 'Ana', texto, idOpcion }, { negocio, store, ahora });
  return { store, tel, decir };
}

const filas = (r) => r.secciones[0].filas;

test('un saludo muestra el menú principal', () => {
  const { decir } = conversacion();
  const { respuestas } = decir('Hola');
  assert.equal(respuestas.length, 1);
  assert.equal(respuestas[0].tipo, 'lista');
  assert.match(respuestas[0].texto, /Ana/);
  assert.equal(filas(respuestas[0]).length, 5);
});

test('flujo completo: agendar una cita', () => {
  const { decir, store, tel } = conversacion();
  decir('hola');
  const servicios = decir('Agendar una cita', 'menu_agendar').respuestas[0];
  assert.equal(filas(servicios)[0].id, 'limpieza');

  const dias = decir('Limpieza dental', 'limpieza').respuestas[0];
  const primerDia = filas(dias)[0];
  assert.equal(primerDia.id, 'dia_2026-12-14');

  const horas = decir(primerDia.titulo, primerDia.id).respuestas[0];
  const primeraHora = filas(horas)[0];
  assert.equal(primeraHora.id, 'hora_09:00', 'a las 8:00 con 60 min de anticipación, lo primero es 9:00');

  assert.match(decir('09:00', primeraHora.id).respuestas[0].texto, /nombre/);
  const confirmar = decir('María López').respuestas[0];
  assert.equal(confirmar.tipo, 'botones');
  assert.match(confirmar.texto, /María López/);

  const { respuestas, avisos } = decir('Confirmar', 'confirmar');
  assert.match(respuestas[0].texto, /Cita confirmada/);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /Nueva cita/);

  const citas = store.citasDe(tel, '2026-12-14');
  assert.equal(citas.length, 1);
  assert.deepEqual({ fecha: citas[0].fecha, hora: citas[0].hora, nombre: citas[0].nombre }, { fecha: '2026-12-14', hora: '09:00', nombre: 'María López' });
  assert.ok(store.horasOcupadas('2026-12-14').includes('09:00'));
});

test('se puede elegir escribiendo el número o el nombre de la opción', () => {
  const { decir } = conversacion();
  decir('hola');
  assert.equal(decir('1').respuestas[0].texto, '¿Qué servicio necesitas?');
  assert.equal(decir('blanqueamiento').respuestas[0].texto, '¿Qué día te queda mejor?');
});

test('palabras clave desde el primer mensaje', () => {
  assert.equal(conversacion().decir('Hola, quiero agendar una cita').respuestas[0].texto, '¿Qué servicio necesitas?');
  assert.match(conversacion().decir('¿cuánto cuesta una limpieza?').respuestas[0].texto, /Servicios y precios/);
  assert.match(conversacion().decir('a qué hora abren?').respuestas[0].texto, /Horario/);
  assert.match(conversacion().decir('quiero ver mis citas').respuestas[0].texto, /No tienes citas/);
  // "ahora" no debe confundirse con "hora"
  assert.equal(conversacion().decir('hola, ahora tengo una duda').respuestas[0].tipo, 'lista');
});

test('horarios: sin almuerzo, sin horas pasadas y con paginación', () => {
  const libres = horariosLibres(negocio, '2026-12-14', [], LUNES_8AM);
  assert.ok(!libres.includes('12:00') && !libres.includes('12:30'), 'el almuerzo no se ofrece');
  assert.equal(libres[0], '09:00');
  assert.equal(libres.at(-1), '16:30');

  const { decir } = conversacion();
  decir('agendar');
  decir('limpieza');
  const lista1 = decir('1').respuestas[0];
  assert.equal(filas(lista1).length, 10);
  assert.equal(filas(lista1).at(-1).id, 'mas_horas');
  const lista2 = decir('Más horarios', 'mas_horas').respuestas[0];
  assert.ok(filas(lista2).every((f) => !filas(lista1).some((g) => g.id === f.id && f.id !== 'mas_horas')), 'la segunda página trae otros horarios');
});

test('fines de semana cerrados', () => {
  const dias = diasDisponibles(negocio, () => [], LUNES_8AM).map((d) => d.fecha);
  assert.ok(!dias.includes('2026-12-19') && !dias.includes('2026-12-20'));
  assert.equal(dias.length, negocio.diasParaAgendar);
});

test('no deja agendar un horario que otra persona acaba de tomar', () => {
  const { decir, store } = conversacion();
  decir('agendar');
  decir('limpieza');
  decir('1');
  decir('09:00', 'hora_09:00');
  decir('Pedro Pérez');
  store.crearCita({ telefono: '502otro', nombre: 'Otra', servicio: 'Consulta', fecha: '2026-12-14', hora: '09:00' });
  const { respuestas } = decir('Confirmar', 'confirmar');
  assert.match(respuestas[0].texto, /se acaba de ocupar/);
  assert.ok(!filas(respuestas[1]).some((f) => f.id === 'hora_09:00'));
});

test('nombre inválido se vuelve a pedir', () => {
  const { decir } = conversacion();
  decir('agendar');
  decir('limpieza');
  decir('1');
  decir('09:00', 'hora_09:00');
  assert.match(decir('12345').respuestas[0].texto, /nombre válido/);
});

test('hablar con una persona: el bot se calla hasta que escriban "menú"', () => {
  const { decir } = conversacion();
  decir('hola');
  const humano = decir('Hablar con una persona', 'menu_humano');
  assert.equal(humano.avisos.length, 1);
  assert.equal(decir('¿me ayudan?').respuestas.length, 0);
  assert.equal(decir('menú').respuestas[0].tipo, 'lista');
});

test('ver y cancelar mis citas', () => {
  const { decir, store, tel } = conversacion();
  const cita = store.crearCita({ telefono: tel, nombre: 'Ana', servicio: 'Consulta general', fecha: '2026-12-15', hora: '10:00' });
  decir('hola');
  const { respuestas } = decir('Mis citas', 'menu_mis_citas');
  assert.match(respuestas[0].texto, /Tus próximas citas/);
  const resultado = decir('Mar 15 dic 10:00', `cancelar_${cita.id}`);
  assert.match(resultado.respuestas[0].texto, /cancelada/);
  assert.equal(store.citasDe(tel, '2026-12-14').length, 0);
  assert.ok(!store.horasOcupadas('2026-12-15').includes('10:00'), 'el horario queda libre otra vez');
});

test('la conversación se reinicia después de 30 minutos sin escribir', () => {
  const store = crearStore(null);
  const decir = (texto, ahora) => responder({ telefono: '1', nombrePerfil: 'Ana', texto }, { negocio, store, ahora });
  decir('agendar', LUNES_8AM);
  const despues = new Date(LUNES_8AM.getTime() + 31 * 60_000);
  assert.equal(decir('hola', despues).respuestas[0].tipo, 'lista');
  assert.match(decir('hola', despues).respuestas[0].texto, /No entendí|Ana|ayudar/);
});
