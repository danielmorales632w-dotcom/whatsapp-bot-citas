// Lógica de la conversación.
// No sabe nada de WhatsApp ni de internet: recibe un mensaje y devuelve las respuestas.
// Por eso se puede probar con el simulador y con tests sin cuenta de Meta.
//
// Cada usuario tiene una "sesión" con el paso en el que va (paso) y lo que ha elegido (datos).

import { diasDisponibles, horariosLibres, etiquetaCorta, etiquetaLarga, fechaTexto, ahoraLocal } from './agenda.js';

const MINUTOS_SESION = 30; // si el usuario no escribe en 30 min, la conversación vuelve al inicio
const HORAS_HUMANO = 12; // tiempo que el bot se queda callado cuando pidieron hablar con una persona
const POR_PAGINA = 9; // WhatsApp permite máximo 10 filas por lista: 9 horarios + "Más horarios"

// ---------- Constructores de respuestas (formato interno, independiente de WhatsApp) ----------

const corta = (texto, max) => (texto.length > max ? texto.slice(0, max - 1) + '…' : texto);

export const texto = (cuerpo) => ({ tipo: 'texto', texto: cuerpo });

export const botones = (cuerpo, opciones) => ({
  tipo: 'botones',
  texto: cuerpo,
  botones: opciones.slice(0, 3).map((o) => ({ id: o.id, titulo: corta(o.titulo, 20) })),
});

export const lista = (cuerpo, boton, filas, tituloSeccion = 'Opciones') => ({
  tipo: 'lista',
  texto: cuerpo,
  boton: corta(boton, 20),
  secciones: [
    {
      titulo: corta(tituloSeccion, 24),
      filas: filas.slice(0, 10).map((f) => ({
        id: f.id,
        titulo: corta(f.titulo, 24),
        ...(f.descripcion ? { descripcion: corta(f.descripcion, 72) } : {}),
      })),
    },
  ],
});

export const ubicacion = (lat, lng, nombre, direccion) => ({ tipo: 'ubicacion', lat, lng, nombre, direccion });

// ---------- Utilidades para entender lo que escribe el usuario ----------

export function normalizar(t = '') {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita tildes
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Encuentra qué opción eligió: por el id del botón/lista, por número ("2") o escribiendo el nombre.
function elegir(opciones, entrada) {
  if (entrada.idOpcion) {
    const porId = opciones.find((o) => o.id === entrada.idOpcion);
    if (porId) return porId;
  }
  const t = normalizar(entrada.texto);
  if (!t) return null;
  if (/^\d+$/.test(t)) return opciones[Number(t) - 1] ?? null;
  return (
    opciones.find((o) => normalizar(o.titulo) === t) ??
    opciones.find((o) => t.length >= 3 && normalizar(o.titulo).includes(t)) ??
    null
  );
}

const VOLVER = ['menu', 'inicio', 'volver', 'salir', 'empezar', 'reiniciar'];

// ---------- Menú principal ----------

const OPCIONES_MENU = [
  { id: 'menu_agendar', titulo: 'Agendar una cita', descripcion: 'Elige servicio, día y hora' },
  { id: 'menu_servicios', titulo: 'Servicios y precios' },
  { id: 'menu_horario', titulo: 'Horario y ubicación' },
  { id: 'menu_mis_citas', titulo: 'Mis citas', descripcion: 'Ver o cancelar tus citas' },
  { id: 'menu_humano', titulo: 'Hablar con una persona' },
];

function menu(negocio, nombre, saludo = true) {
  const cuerpo = saludo
    ? negocio.mensajeBienvenida.replace('{nombre}', nombre ? `, ${nombre}` : '').replace('{negocio}', negocio.nombre)
    : '¿Te ayudo con algo más?';
  return lista(cuerpo, 'Ver opciones', OPCIONES_MENU, 'Menú');
}

// ---------- Función principal ----------

/**
 * @param {object} entrada  { telefono, nombrePerfil, texto, idOpcion }
 * @param {object} ctx      { negocio, store, ahora }
 * @returns {{ respuestas: object[], avisos: string[] }}  avisos = mensajes para el encargado del negocio
 */
export function responder(entrada, { negocio, store, ahora = new Date() }) {
  const ahoraMs = ahora.getTime();
  let sesion = store.obtenerSesion(entrada.telefono);

  const expirada = !sesion || ahoraMs - sesion.actualizado > MINUTOS_SESION * 60_000;
  const enHumano = sesion?.paso === 'humano' && ahoraMs - sesion.actualizado < HORAS_HUMANO * 3600_000;
  if (expirada && !enHumano) {
    sesion = { paso: 'inicio', datos: {}, nombre: sesion?.nombre ?? entrada.nombrePerfil ?? '' };
  }

  const salida = { respuestas: [], avisos: [] };
  const t = normalizar(entrada.texto);

  // Comandos que funcionan en cualquier momento
  if (VOLVER.includes(t)) {
    sesion = { paso: 'menu', datos: {}, nombre: sesion.nombre };
    salida.respuestas.push(menu(negocio, sesion.nombre));
  } else if (t === 'humano' || entrada.idOpcion === 'menu_humano') {
    pasarAHumano(sesion, negocio, entrada, salida);
  } else {
    manejarPaso(sesion, entrada, { negocio, store, ahora, telefono: entrada.telefono }, salida);
  }

  sesion.actualizado = ahoraMs;
  store.guardarSesion(entrada.telefono, sesion);
  return salida;
}

function pasarAHumano(sesion, negocio, entrada, salida) {
  sesion.paso = 'humano';
  sesion.datos = {};
  salida.respuestas.push(
    texto(`Listo, le avisé al equipo de *${negocio.nombre}*. Una persona te responderá por aquí en cuanto pueda. 🙌\n\nSi quieres volver al asistente, escribe *menú*.`)
  );
  salida.avisos.push(`🙋 ${sesion.nombre || 'Un cliente'} (+${entrada.telefono}) pidió hablar con una persona.`);
}

function manejarPaso(sesion, entrada, ctx, salida) {
  const { negocio, store, ahora } = ctx;
  const d = sesion.datos;

  switch (sesion.paso) {
    case 'humano':
      // El bot no contesta: la conversación la lleva una persona.
      return;

    case 'inicio':
      sesion.paso = 'menu';
      // Si el primer mensaje ya pide algo (ej. "hola, quiero agendar una cita"), se atiende directo.
      if (elegir(OPCIONES_MENU, entrada) || palabraClaveMenu(entrada.texto)) {
        return manejarPaso(sesion, entrada, ctx, salida);
      }
      salida.respuestas.push(menu(negocio, sesion.nombre));
      return;

    case 'menu': {
      const opcion = elegir(OPCIONES_MENU, entrada) ?? palabraClaveMenu(entrada.texto);
      if (!opcion) {
        salida.respuestas.push(texto('No entendí tu mensaje 🤔. Elige una opción del menú:'), menu(negocio, sesion.nombre, false));
        return;
      }
      return abrirOpcionMenu(opcion.id, sesion, ctx, salida);
    }

    case 'servicio': {
      const servicio = elegir(filasServicios(negocio), entrada);
      if (!servicio) return salida.respuestas.push(texto('Elige un servicio de la lista 👇'), listaServicios(negocio));
      d.servicio = servicio.id;
      sesion.paso = 'dia';
      return salida.respuestas.push(listaDias(negocio, store, ahora));
    }

    case 'dia': {
      const dias = filasDias(negocio, store, ahora);
      const dia = elegir(dias, entrada);
      if (!dia) return salida.respuestas.push(texto('Elige uno de los días disponibles 👇'), listaDias(negocio, store, ahora));
      d.fecha = dia.id.replace('dia_', '');
      d.pagina = 0;
      sesion.paso = 'hora';
      return salida.respuestas.push(listaHoras(negocio, store, d, ahora));
    }

    case 'hora': {
      if (entrada.idOpcion === 'mas_horas' || normalizar(entrada.texto) === 'mas horarios') {
        d.pagina += 1;
        return salida.respuestas.push(listaHoras(negocio, store, d, ahora));
      }
      const hora = elegir(filasHoras(negocio, store, d, ahora).filas, entrada);
      if (!hora) return salida.respuestas.push(texto('Elige un horario de la lista 👇'), listaHoras(negocio, store, d, ahora));
      d.hora = hora.id.replace('hora_', '');
      sesion.paso = 'nombre';
      const sugerido = sesion.nombre ? ` (o escribe *${sesion.nombre}* si es para ti)` : '';
      return salida.respuestas.push(texto(`¿A nombre de quién agendo la cita?${sugerido}`));
    }

    case 'nombre': {
      const nombre = (entrada.texto ?? '').trim().replace(/\s+/g, ' ');
      if (nombre.length < 2 || nombre.length > 60 || /\d/.test(nombre)) {
        return salida.respuestas.push(texto('Escribe un nombre válido, por ejemplo: *María López*'));
      }
      d.nombre = nombre;
      sesion.paso = 'confirmar';
      return salida.respuestas.push(resumenConfirmacion(negocio, d));
    }

    case 'confirmar': {
      const opcion = elegir(OPCIONES_CONFIRMAR, entrada) ?? (/^(si|sí|ok|dale|confirmo)/.test(normalizar(entrada.texto)) ? OPCIONES_CONFIRMAR[0] : null);
      if (!opcion) return salida.respuestas.push(resumenConfirmacion(negocio, d));

      if (opcion.id === 'cambiar') {
        sesion.datos = {};
        sesion.paso = 'servicio';
        return salida.respuestas.push(texto('Va, empecemos de nuevo.'), listaServicios(negocio));
      }
      if (opcion.id === 'cancelar') {
        sesion.paso = 'menu';
        sesion.datos = {};
        return salida.respuestas.push(texto('Listo, no se agendó nada.'), menu(negocio, sesion.nombre, false));
      }

      // Confirmar: revisar otra vez que el horario siga libre (otra persona pudo tomarlo).
      if (store.horasOcupadas(d.fecha).includes(d.hora)) {
        sesion.paso = 'hora';
        d.pagina = 0;
        return salida.respuestas.push(texto('😕 Ese horario se acaba de ocupar. Elige otro:'), listaHoras(negocio, store, d, ahora));
      }
      const servicio = negocio.servicios.find((s) => s.id === d.servicio);
      const cita = store.crearCita({ telefono: entrada.telefono, nombre: d.nombre, servicio: servicio.nombre, fecha: d.fecha, hora: d.hora });
      sesion.paso = 'menu';
      sesion.datos = {};
      salida.respuestas.push(
        texto(
          `✅ *¡Cita confirmada!*\n\n` +
            `🦷 ${cita.servicio}\n📅 ${etiquetaLarga(cita.fecha)}\n🕒 ${cita.hora}\n👤 ${cita.nombre}\n📍 ${negocio.direccion}\n\n` +
            `Código: *${cita.id}*. Si necesitas cancelar, entra a *Mis citas*.`
        ),
        menu(negocio, sesion.nombre, false)
      );
      salida.avisos.push(`📅 Nueva cita ${cita.id}: ${cita.nombre} (+${entrada.telefono}) — ${cita.servicio}, ${etiquetaLarga(cita.fecha)} a las ${cita.hora}.`);
      return;
    }

    case 'cancelar_cita': {
      const citas = store.citasDe(entrada.telefono, fechaTexto(ahoraLocal(negocio, ahora)));
      const filas = filasMisCitas(citas);
      const elegida = elegir(filas, entrada);
      sesion.paso = 'menu';
      if (!elegida || elegida.id === 'nada') return salida.respuestas.push(menu(negocio, sesion.nombre, false));
      const cita = store.cancelarCita(elegida.id.replace('cancelar_', ''), entrada.telefono);
      if (!cita) return salida.respuestas.push(texto('No encontré esa cita.'), menu(negocio, sesion.nombre, false));
      salida.respuestas.push(texto(`Tu cita del ${etiquetaLarga(cita.fecha)} a las ${cita.hora} quedó *cancelada*.`), menu(negocio, sesion.nombre, false));
      salida.avisos.push(`❌ Cita ${cita.id} cancelada por ${cita.nombre} (+${entrada.telefono}): ${etiquetaLarga(cita.fecha)} ${cita.hora}.`);
      return;
    }
  }
}

function palabraClaveMenu(textoUsuario) {
  const t = normalizar(textoUsuario);
  // El orden importa: "mis citas" se revisa antes que "cita".
  const claves = [
    ['menu_mis_citas', ['mis citas', 'mi cita', 'cancelar']],
    ['menu_agendar', ['cita', 'agendar', 'agenda', 'reservar', 'turno']],
    ['menu_servicios', ['servicio', 'precio', 'costo', 'cuanto', 'tratamiento']],
    ['menu_horario', ['horario', 'ubicacion', 'direccion', 'donde', 'abren', 'hora']],
  ];
  // \b = inicio de palabra, para que "hora" no coincida dentro de "ahora"
  const encontrada = claves.find(([, palabras]) => palabras.some((p) => new RegExp(`\\b${p}`).test(t)));
  return encontrada ? { id: encontrada[0] } : null;
}

function abrirOpcionMenu(id, sesion, ctx, salida) {
  const { negocio } = ctx;
  switch (id) {
    case 'menu_agendar':
      sesion.paso = 'servicio';
      sesion.datos = {};
      return salida.respuestas.push(listaServicios(negocio));

    case 'menu_servicios': {
      const lineas = negocio.servicios.map((s) => `• *${s.nombre}* — ${s.precio}\n  ${s.descripcion}`).join('\n');
      return salida.respuestas.push(
        botones(`💰 *Servicios y precios*\n\n${lineas}`, [
          { id: 'menu_agendar', titulo: 'Agendar cita' },
          { id: 'menu', titulo: 'Menú' },
        ])
      );
    }

    case 'menu_horario':
      return salida.respuestas.push(
        texto(`🕒 *Horario*\n${textoHorario(negocio)}\n\n📍 *Dirección*\n${negocio.direccion}`),
        ubicacion(negocio.ubicacion.lat, negocio.ubicacion.lng, negocio.nombre, negocio.direccion),
        botones('¿Quieres agendar una cita?', [
          { id: 'menu_agendar', titulo: 'Agendar cita' },
          { id: 'menu', titulo: 'Menú' },
        ])
      );

    case 'menu_mis_citas':
      return mostrarMisCitas(sesion, ctx, salida);

    case 'menu':
      return salida.respuestas.push(menu(negocio, sesion.nombre, false));
  }
}

function mostrarMisCitas(sesion, { negocio, store, ahora, telefono }, salida) {
  const citas = store.citasDe(telefono, fechaTexto(ahoraLocal(negocio, ahora)));
  if (citas.length === 0) {
    return salida.respuestas.push(
      botones('No tienes citas próximas.', [
        { id: 'menu_agendar', titulo: 'Agendar cita' },
        { id: 'menu', titulo: 'Menú' },
      ])
    );
  }
  const detalle = citas.map((c) => `• ${etiquetaLarga(c.fecha)}, ${c.hora} — ${c.servicio} (${c.id})`).join('\n');
  sesion.paso = 'cancelar_cita';
  salida.respuestas.push(
    texto(`📋 *Tus próximas citas*\n\n${detalle}`),
    lista('¿Quieres cancelar alguna?', 'Elegir', filasMisCitas(citas), 'Cancelar cita')
  );
}

// ---------- Listas ----------

function filasServicios(negocio) {
  return negocio.servicios.slice(0, 10).map((s) => ({ id: s.id, titulo: s.nombre, descripcion: `${s.precio} · ${s.descripcion}` }));
}

function listaServicios(negocio) {
  return lista('¿Qué servicio necesitas?', 'Ver servicios', filasServicios(negocio), 'Servicios');
}

function filasDias(negocio, store, ahora) {
  return diasDisponibles(negocio, (f) => store.horasOcupadas(f), ahora).map((dia) => ({
    id: `dia_${dia.fecha}`,
    titulo: etiquetaCorta(dia.fecha),
    descripcion: `${dia.libres} horario${dia.libres === 1 ? '' : 's'} libre${dia.libres === 1 ? '' : 's'}`,
  }));
}

function listaDias(negocio, store, ahora) {
  const filas = filasDias(negocio, store, ahora);
  if (filas.length === 0) return texto('No hay horarios libres en los próximos días. Escribe *humano* y te ayudamos.');
  return lista('¿Qué día te queda mejor?', 'Ver días', filas, 'Días disponibles');
}

function filasHoras(negocio, store, d, ahora) {
  const libres = horariosLibres(negocio, d.fecha, store.horasOcupadas(d.fecha), ahora);
  const inicio = (d.pagina ?? 0) * POR_PAGINA;
  const pagina = libres.slice(inicio, inicio + POR_PAGINA);
  return { filas: pagina.map((h) => ({ id: `hora_${h}`, titulo: h })), hayMas: inicio + POR_PAGINA < libres.length };
}

function listaHoras(negocio, store, d, ahora) {
  let { filas, hayMas } = filasHoras(negocio, store, d, ahora);
  if (filas.length === 0 && d.pagina > 0) {
    d.pagina = 0;
    ({ filas, hayMas } = filasHoras(negocio, store, d, ahora));
  }
  if (hayMas) filas = [...filas, { id: 'mas_horas', titulo: 'Más horarios ➡️' }];
  return lista(`Horarios libres para el *${etiquetaLarga(d.fecha)}*:`, 'Ver horarios', filas, 'Horarios');
}

function filasMisCitas(citas) {
  return [
    ...citas.slice(0, 9).map((c) => ({ id: `cancelar_${c.id}`, titulo: `${etiquetaCorta(c.fecha)} ${c.hora}`, descripcion: c.servicio })),
    { id: 'nada', titulo: 'No cancelar nada' },
  ];
}

const OPCIONES_CONFIRMAR = [
  { id: 'confirmar', titulo: 'Confirmar' },
  { id: 'cambiar', titulo: 'Cambiar' },
  { id: 'cancelar', titulo: 'Cancelar' },
];

function resumenConfirmacion(negocio, d) {
  const servicio = negocio.servicios.find((s) => s.id === d.servicio);
  return botones(
    `Revisa tu cita:\n\n🦷 ${servicio.nombre} (${servicio.precio})\n📅 ${etiquetaLarga(d.fecha)}\n🕒 ${d.hora}\n👤 ${d.nombre}\n\n¿Confirmo?`,
    OPCIONES_CONFIRMAR
  );
}

function textoHorario(negocio) {
  const nombres = { lun: 'Lunes', mar: 'Martes', mie: 'Miércoles', jue: 'Jueves', vie: 'Viernes', sab: 'Sábado', dom: 'Domingo' };
  return Object.entries(negocio.horario)
    .map(([dia, rango]) => `${nombres[dia]}: ${rango ? `${rango[0]} a ${rango[1]}` : 'cerrado'}`)
    .join('\n');
}
