// Cálculo de días y horarios disponibles.
// Las fechas se manejan como texto "AAAA-MM-DD" y las horas como "HH:MM",
// siempre en la hora local del negocio (zonaHorariaUtcMin en negocio.json).

const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// Devuelve un Date "corrido" a la hora local del negocio.
// Se leen sus valores con getUTC*() para no depender de la zona del servidor.
export function ahoraLocal(negocio, ahora = new Date()) {
  return new Date(ahora.getTime() + negocio.zonaHorariaUtcMin * 60_000);
}

const dos = (n) => String(n).padStart(2, '0');

export function fechaTexto(d) {
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
}

export function aMinutos(hora) {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
}

export function aHora(minutos) {
  return `${dos(Math.floor(minutos / 60))}:${dos(minutos % 60)}`;
}

function fechaDesdeTexto(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

// "Lun 14 dic"
export function etiquetaCorta(fecha) {
  const d = fechaDesdeTexto(fecha);
  return `${DIAS_CORTOS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
}

// "lunes 14 de dic"
export function etiquetaLarga(fecha) {
  const d = fechaDesdeTexto(fecha);
  return `${DIAS_LARGOS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}

// Todos los horarios de un día según el horario del negocio (sin ver ocupados).
function horariosDelDia(negocio, fecha) {
  const rango = negocio.horario[DIAS[fechaDesdeTexto(fecha).getUTCDay()]];
  if (!rango) return [];
  const [inicio, fin] = rango.map(aMinutos);
  const almuerzo = negocio.almuerzo ? negocio.almuerzo.map(aMinutos) : null;
  const paso = negocio.duracionCitaMin;
  const lista = [];
  for (let t = inicio; t + paso <= fin; t += paso) {
    const chocaConAlmuerzo = almuerzo && t < almuerzo[1] && t + paso > almuerzo[0];
    if (!chocaConAlmuerzo) lista.push(aHora(t));
  }
  return lista;
}

// Horarios libres de un día: quita los ya ocupados y, si es hoy, los que ya pasaron.
export function horariosLibres(negocio, fecha, ocupadas, ahora = new Date()) {
  const local = ahoraLocal(negocio, ahora);
  const hoy = fechaTexto(local);
  const minimo = local.getUTCHours() * 60 + local.getUTCMinutes() + negocio.minutosAnticipacion;
  return horariosDelDia(negocio, fecha).filter((hora) => {
    if (ocupadas.includes(hora)) return false;
    if (fecha === hoy && aMinutos(hora) < minimo) return false;
    return true;
  });
}

// Próximos días que todavía tienen al menos un horario libre.
export function diasDisponibles(negocio, ocupadasPorFecha, ahora = new Date()) {
  const local = ahoraLocal(negocio, ahora);
  const dias = [];
  for (let i = 0; i < negocio.diasParaAgendar + 7 && dias.length < negocio.diasParaAgendar; i++) {
    const d = new Date(local.getTime() + i * 86_400_000);
    const fecha = fechaTexto(d);
    const libres = horariosLibres(negocio, fecha, ocupadasPorFecha(fecha), ahora);
    if (libres.length > 0) dias.push({ fecha, libres: libres.length });
  }
  return dias;
}
