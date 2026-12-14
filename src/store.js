// Almacenamiento sencillo en un archivo JSON (data/db.json).
// Para un negocio pequeño es suficiente; para algo grande se cambiaría por una base de datos
// sin tocar el resto del bot, porque todo pasa por estas funciones.

import fs from 'node:fs';
import path from 'node:path';

export function crearStore(archivo) {
  let db = { sesiones: {}, citas: [] };

  if (archivo && fs.existsSync(archivo)) {
    db = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  }

  function guardar() {
    if (!archivo) return; // modo memoria (pruebas)
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    const temporal = `${archivo}.tmp`;
    fs.writeFileSync(temporal, JSON.stringify(db, null, 2));
    fs.renameSync(temporal, archivo); // escritura atómica: no se corrompe si se apaga a medias
  }

  return {
    obtenerSesion(telefono) {
      return db.sesiones[telefono] ?? null;
    },
    guardarSesion(telefono, sesion) {
      db.sesiones[telefono] = sesion;
      guardar();
    },
    horasOcupadas(fecha) {
      return db.citas.filter((c) => c.fecha === fecha && c.estado === 'confirmada').map((c) => c.hora);
    },
    crearCita(cita) {
      const nueva = { id: `C${Date.now().toString(36).toUpperCase()}`, estado: 'confirmada', creada: new Date().toISOString(), ...cita };
      db.citas.push(nueva);
      guardar();
      return nueva;
    },
    citasDe(telefono, desdeFecha) {
      return db.citas
        .filter((c) => c.telefono === telefono && c.estado === 'confirmada' && c.fecha >= desdeFecha)
        .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
    },
    cancelarCita(id, telefono) {
      const cita = db.citas.find((c) => c.id === id && c.telefono === telefono && c.estado === 'confirmada');
      if (!cita) return null;
      cita.estado = 'cancelada';
      guardar();
      return cita;
    },
    todasLasCitas() {
      return [...db.citas].sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
    },
  };
}
