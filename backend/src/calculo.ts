// Regla de asistencia. Funciones puras, sin base de datos, para poder probarlas.
/** t_ingreso y t_salida vacios = jornada corrida. dias: 0 domingo a 6 sabado */
export interface Regla { horario_id: number; nombre: string; desde: string; m_ingreso: string; m_salida: string; t_ingreso: string | null; t_salida: string | null; tolerancia_mes: number; dias: string }
export interface Justificacion { desde: string; hasta: string; jornada: 'DIA' | 'MANANA' | 'TARDE'; tipo: string; sustento?: string; tramite?: string; expediente?: string }
export interface Dia {
  fecha: string; laborable: boolean; corrido: boolean; feriado?: string; marcas: string[];
  ingresoM?: string; salidaM?: string; ingresoT?: string; salidaT?: string;
  tardeM: number; tardeT: number; faltaM: boolean; faltaT: boolean;
  justM?: string; justT?: string; nota?: string; justTarde: number; sinMarcar: string[]; acumulado: number; excede: boolean;
  esperadas: number; ingresos: number; puntuales: number; trabajado: number;
}
export interface Resumen {
  dias: Dia[]; minutos: number; tolerancia: number; restante: number; tardanzas: number;
  estado: 'OK' | 'AVISO' | 'TARDANZA'; faltas: number; medias: number; incompletos: number; asistidos: number;
  atipicos: number; // llegadas con mas de una hora de atraso: casi siempre son permisos, otro turno o una marca olvidada
}

const min = (h: string) => +h.slice(0, 2) * 60 + +h.slice(3, 5);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
export const reglaDe = (reglas: Regla[], fecha: string) =>
  [...reglas].sort((a, b) => b.desde.localeCompare(a.desde)).find(r => r.desde <= fecha) ?? [...reglas].sort((a, b) => a.desde.localeCompare(b.desde))[0];

export const toca = (r: Regla, fecha: string) => r.dias.includes(String(new Date(fecha + 'T12:00:00Z').getUTCDay()));

/** Quita repeticiones: marcas del mismo codigo a menos de 5 minutos de la anterior conservada. */
export function sinRepetidas(horas: string[]) {
  const out: string[] = [];
  for (const h of [...horas].sort()) if (!out.length || min(h) - min(out[out.length - 1]) >= 5) out.push(h);
  return out;
}

/** Una marca es 'HH:MM:SS', o 'HH:MM:SS|EM' si Informatica fijo su tipo. Lo fijado manda; lo demas se deduce por la hora. */
export function ubicar(horas: string[], r: Regla) {
  const fijas = horas.filter(h => h.includes('|')).sort(), corrido = !r.t_ingreso || !r.t_salida;
  const u = deducir(horas.filter(h => !h.includes('|') && !fijas.some(f => h >= f.slice(0, 8) && min(h) - min(f) < 5)), r);
  const de = (...t: string[]) => fijas.filter(f => t.includes(f.slice(9))).map(f => f.slice(0, 8));
  return { ingresoM: de(...(corrido ? ['EM', 'ET'] : ['EM']))[0] ?? u.ingresoM, salidaM: de(...(corrido ? ['SM', 'ST'] : ['SM'])).pop() ?? u.salidaM,
    ingresoT: corrido ? undefined : de('ET')[0] ?? u.ingresoT, salidaT: corrido ? undefined : de('ST').pop() ?? u.salidaT };
}
/** El huellero no distingue entrada de salida: se deduce por la hora. */
function deducir(horas: string[], r: Regla) {
  const hs = sinRepetidas(horas);
  if (!r.t_ingreso || !r.t_salida) { // jornada corrida: un ingreso y una salida, separados por la mitad del turno
    const mitad = (min(r.m_ingreso) + min(r.m_salida)) / 2;
    return { ingresoM: hs.find(h => min(h) < mitad), salidaM: hs.filter(h => min(h) >= mitad).pop(), ingresoT: undefined, salidaT: undefined };
  }
  const finManana = Math.max((min(r.m_ingreso) + min(r.m_salida)) / 2, min(r.m_salida) - 60);  // 12:00 en el horario general
  const medio = (min(r.m_salida) + min(r.t_ingreso)) / 2;                                       // 13:45
  const finTarde = (min(r.t_ingreso) + min(r.t_salida)) / 2;                                    // 16:00
  const ingresoM = hs.find(h => min(h) < finManana);
  const centro = hs.filter(h => min(h) >= finManana && min(h) < finTarde);
  let salidaM: string | undefined, ingresoT: string | undefined;
  if (centro.length) {
    if (min(centro[0]) < medio) { salidaM = centro[0]; ingresoT = centro[1]; }
    else ingresoT = centro[0];
  }
  const salidaT = hs.filter(h => min(h) >= finTarde).pop();
  return { ingresoM, salidaM, ingresoT, salidaT };
}

/** corte = 'YYYY-MM-DD HH:MM:SS' de la ultima lectura completa. Lo posterior todavia no se juzga. */
/** Lo que se escribio al registrar, sin repetir el tipo si el texto ya empieza con el */
function notaDe(j: Justificacion) {
  const p = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(), t = (j.sustento ?? '').trim().replace(/\.$/, '');
  const texto = !t ? j.tipo : j.tipo === 'Otro' || p(t).startsWith(p(j.tipo).slice(0, 8)) ? t : `${j.tipo}: ${t}`;
  const num = [['Trámite interno', j.tramite], ['Expediente', j.expediente]].filter(([, v]) => v && !p(t).includes(p(v))).map(([k, v]) => `. ${k} N.° ${v}`).join('');
  return texto + (j.jornada === 'DIA' || ['Justificación', 'Otro'].includes(j.tipo) ? '' : j.jornada === 'MANANA' ? ' (solo la mañana)' : ' (solo la tarde)') + num;
}
export function calcularMes(o: {
  fechas: string[]; marcas: Map<string, string[]>; regla: (fecha: string) => Regla; feriados: Map<string, string>;
  justificaciones: Justificacion[]; corte: string; inicio: string; cese?: string | null; controla: boolean;
}): Resumen {
  const dias: Dia[] = [];
  let acumulado = 0, tardanzas = 0, faltas = 0, medias = 0, incompletos = 0, asistidos = 0, atipicos = 0;
  const ultima = o.fechas[o.fechas.length - 1];
  const tolerancia = o.regla(ultima).tolerancia_mes;
  for (const fecha of o.fechas) {
    const r = o.regla(fecha), corrido = !r.t_ingreso || !r.t_salida, marcas = o.marcas.get(fecha) ?? [];
    const enPeriodo = fecha >= o.inicio && (!o.cese || fecha <= o.cese) && fecha <= o.corte.slice(0, 10);
    const feriado = o.feriados.get(fecha);
    const laborable = !feriado && toca(r, fecha);
    const u = ubicar(marcas, r);
    const js = o.justificaciones.filter(j => j.desde <= fecha && fecha <= j.hasta);
    const jm = js.find(j => j.jornada !== 'TARDE'), jt = js.find(j => j.jornada !== 'MANANA'), justM = jm?.tipo, justT = jt?.tipo, nota = [...new Set([jm, jt])].filter(Boolean).map(j => notaDe(j!)).join('. ') || undefined;
    const d: Dia = { fecha, laborable, corrido, feriado, marcas: marcas.map(m => m.slice(0, 8)).sort(), ...u, tardeM: 0, tardeT: 0, faltaM: false, faltaT: false, justM, justT, nota, justTarde: 0, sinMarcar: [], acumulado, excede: false, esperadas: 0, ingresos: 0, puntuales: 0, trabajado: 0 };
    for (const [i, s] of [[u.ingresoM, u.salidaM], [u.ingresoT, u.salidaT]]) if (i && s) d.trabajado += Math.max(0, min(s) - min(i));
    if (marcas.length) asistidos++;
    if (laborable && enPeriodo && o.controla) {
      const ya = (h: string) => o.corte >= `${fecha} ${h}`;
      const fin = corrido ? r.m_salida : r.t_salida!, cierre = hhmm(Math.min(1439, min(fin) + 150)); // 20:00 en el horario general
      if (u.ingresoM && justM) d.justTarde += Math.max(0, min(u.ingresoM) - min(r.m_ingreso));
      if (!corrido && u.ingresoT && justT) d.justTarde += Math.max(0, min(u.ingresoT) - min(r.t_ingreso!));
      if (u.ingresoM && !justM) d.tardeM = Math.max(0, min(u.ingresoM) - min(r.m_ingreso));
      if (corrido) {
        // un permiso de media jornada tambien cubre la falta del dia completo
        d.faltaM = d.faltaT = !justM && !justT && !u.ingresoM && !u.salidaM && ya(r.m_salida);
        if (!(justM && justT) && (d.faltaM || u.ingresoM || u.salidaM)) d.esperadas += 2;
        if (u.ingresoM && !justM) { d.ingresos++; if (!d.tardeM) d.puntuales++; }
        if (!d.faltaM && ya(cierre)) { if (!u.ingresoM && !justM) d.sinMarcar.push('entrada'); if (!u.salidaM && !justT) d.sinMarcar.push('salida'); }
      } else {
        if (u.ingresoT && !justT) d.tardeT = Math.max(0, min(u.ingresoT) - min(r.t_ingreso!));
        d.faltaM = !justM && !u.ingresoM && !u.salidaM && ya(r.m_salida);
        d.faltaT = !justT && !u.ingresoT && !u.salidaT && ya(fin);
        if (!justM && (d.faltaM || u.ingresoM || u.salidaM)) d.esperadas++;
        if (!justT && (d.faltaT || u.ingresoT || u.salidaT)) d.esperadas++;
        for (const [i, j, t] of [[u.ingresoM, justM, d.tardeM], [u.ingresoT, justT, d.tardeT]] as const) if (i && !j) { d.ingresos++; if (!t) d.puntuales++; }
        if (!justM && !d.faltaM && ya(r.t_ingreso!)) { if (!u.ingresoM) d.sinMarcar.push('entrada mañana'); if (!u.salidaM) d.sinMarcar.push('salida mañana'); }
        if (!justT && !d.faltaT && ya(cierre)) { if (!u.ingresoT) d.sinMarcar.push('entrada tarde'); if (!u.salidaT) d.sinMarcar.push('salida tarde'); }
      }
      for (const t of [d.tardeM, d.tardeT]) if (t > 0) { if (t > 60) atipicos++; acumulado += t; if (acumulado > tolerancia) { tardanzas++; d.excede = true; } }
      d.acumulado = acumulado;
      if (d.faltaM && d.faltaT) faltas++; else if (d.faltaM || d.faltaT) medias++;
      if (d.sinMarcar.length) incompletos++;
    }
    dias.push(d);
  }
  const restante = Math.max(0, tolerancia - acumulado);
  const estado = acumulado > tolerancia ? 'TARDANZA' : acumulado > 0 && restante <= Math.ceil(tolerancia * 0.3) ? 'AVISO' : 'OK';
  return { dias, minutos: acumulado, tolerancia, restante, tardanzas, estado, faltas, medias, incompletos, asistidos, atipicos };
}

/** Una letra por dia: A a tiempo, t tarde dentro de la tolerancia, T tarde fuera de ella, F falta, M falta media jornada,
 *  I marca incompleta, P con permiso, N no laborable, X todavia sin datos */
export const CUMPLE = 'Cumpleaños';
/** Dia del cumpleaños en ese año. Quien nacio un 29 de febrero lo tiene el 28 en los años no bisiestos */
export function cumpleEn(nacimiento: string, anio: number): string {
  const md = nacimiento.slice(5), bisiesto = new Date(Date.UTC(anio, 1, 29)).getUTCMonth() === 1;
  return `${anio}-${md === '02-29' && !bisiesto ? '02-28' : md}`;
}
export function letraDia(d: Dia, corte: string) {
  if (d.fecha > corte.slice(0, 10)) return 'X';
  if (!d.laborable) return 'N';
  if (d.justM && d.justT) return 'P';
  if (d.faltaM && d.faltaT) return 'F';
  if (d.excede) return 'T';
  if (d.faltaM || d.faltaT) return 'M';
  if (d.tardeM + d.tardeT) return 't';
  if (d.sinMarcar.length) return 'I';
  return d.marcas.length ? 'A' : 'X';
}
