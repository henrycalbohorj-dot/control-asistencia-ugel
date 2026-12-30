import ExcelJS from 'exceljs';
import { join } from 'node:path';
import type { Response } from 'express';
import { CUMPLE, type Dia } from './calculo';
import { FilaAsistencia } from './comun';

const VERDE = 'FF1F8F5C', GRAFITO = 'FF2B3035', CLARO = 'FFF1F4F3', LINEA = 'FFC9D0D4';
const f = (s: string) => new Date(s + 'T00:00:00Z'), dmy = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
export const hora = (h?: string) => h ? (+h.slice(0, 2) * 3600 + +h.slice(3, 5) * 60 + +(h.slice(6, 8) || 0)) / 86400 : null;
export const horarioTexto = (r: any) => `${r.nombre}: ${r.m_ingreso.slice(0, 5)}-${r.m_salida.slice(0, 5)}${r.t_ingreso ? ` y ${r.t_ingreso.slice(0, 5)}-${r.t_salida.slice(0, 5)}` : ''}, ${r.tolerancia_mes} min al mes`;
const borde = { style: 'thin' as const, color: { argb: LINEA } }, relleno = (c: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: c } });

/** Hoja con logo, titulo, periodo y filtros. Devuelve la fila donde empieza la tabla */
export function hoja(wb: ExcelJS.Workbook, nombre: string, titulo: string, sub: string[], titulos: string[], anchos: number[], girar = 0) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 7, xSplit: 2, showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '7:7', margins: { left: .4, right: .4, top: .5, bottom: .6, header: .2, footer: .3 } } });
  ws.headerFooter.oddFooter = '&L&8Desarrollado por el Equipo de Informática - UGEL Chincha&R&8Página &P de &N';
  anchos.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const w0 = wb as any; w0.logo ??= wb.addImage({ filename: join(__dirname, '..', 'recursos', 'logo.png'), extension: 'png' });
  ws.addImage(w0.logo, { tl: { col: .15, row: .25 } as any, ext: { width: 178, height: 84 } });
  const ultima = Math.max(8, titulos.length);
  [titulo, ...sub].slice(0, 4).forEach((t, i) => { const c = ws.getCell(i + 1, 3); c.value = t; c.font = i ? { size: 10, color: { argb: 'FF56616A' } } : { size: 16, bold: true, color: { argb: GRAFITO } }; c.alignment = { vertical: 'middle' }; });
  [26, 17, 17, 17, 9, 6].forEach((h, i) => { ws.getRow(i + 1).height = h; });
  for (let i = 1; i <= ultima; i++) ws.getCell(6, i).fill = relleno(VERDE);
  const r = ws.getRow(7); r.height = girar ? 34 : 32;
  titulos.forEach((t, i) => { const c = r.getCell(i + 1); c.value = t; c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }; c.fill = relleno(GRAFITO); c.alignment = { wrapText: true, vertical: 'middle', horizontal: i < 2 ? 'left' : 'center' }; });
  return ws;
}
export function pintar(ws: ExcelJS.Worksheet, n: number, i: number, izq = 2) {
  ws.getRow(n).eachCell({ includeEmpty: true }, (c, k) => { c.border = { bottom: borde }; c.font = { size: 10, ...c.font }; c.alignment = { vertical: 'middle', horizontal: k <= izq ? 'left' : 'center', ...c.alignment }; if (i % 2 && !c.fill) c.fill = relleno(CLARO); });
}
export async function mandar(res: Response, wb: ExcelJS.Workbook, nombre: string) {
  for (const ws of wb.worksheets) ws.eachRow(r => r.eachCell({ includeEmpty: true }, c => { c.font = { ...c.font, name: 'Calibri' }; }));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}.xlsx"`);
  res.end(Buffer.from(await wb.xlsx.writeBuffer()));
}

/* ---------- Reporte de asistencia ---------- */
const GRIS = 'FF56616A', ROJO = 'FFB5341A', DURACION = '[h]" h "mm" min"';
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'], serie = (s: string) => Date.parse(s) / 864e5 + 25569;
export const dur = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const titulo = (n: string) => n.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase());
/** Cada dia en palabras, igual que en pantalla */
function dia(e: Dia, l: string): [string, string] {
  const sin = e.sinMarcar.length ? `No marcó: ${e.sinMarcar.join(', ').replace(/entrada/g, 'ingreso')}` : '', t = e.tardeM + e.tardeT, nota = e.nota ?? '';
  const media = e.faltaM !== e.faltaT ? `Inasistencia en la ${e.faltaM ? 'mañana' : 'tarde'}` : '', obs = (...x: string[]) => [nota, e.corrido && e.marcas.length ? 'Jornada corrida' : '', ...x, sin, e.tardeM > 60 || e.tardeT > 60 ? 'Por revisar: más de una hora tarde' : ''].filter(Boolean).join('. ');
  if (e.feriado === CUMPLE) return [CUMPLE, `Día libre por cumpleaños${e.marcas.length ? '. Igual marcó asistencia' : ''}`];
  if (e.feriado) return ['Feriado', e.feriado];
  if (!e.laborable) return ['No laborable', [nota, e.marcas.length ? 'Marcó en un día que no le toca' : ''].filter(Boolean).join('. ')];
  if (t) return ['Llegó tarde', obs(media)];
  if (media) return [media, obs()];
  if (e.justTarde) return ['Tardanza justificada', obs()];
  if (l === 'P') return [['Justificación', 'Otro'].includes(e.justM!) ? 'Justificado' : 'Con permiso', nota];
  if (l === 'F') return ['Inasistencia', ''];
  if (sin) return ['Olvidó marcar', obs()];
  return e.marcas.length ? ['A tiempo', obs()] : ['Sin marcar', obs()];
}
const estado = (x: FilaAsistencia) => x.estado === 'TARDANZA' ? 'Con tardanza' : x.faltas || x.medias ? 'Con inasistencia' : x.estado === 'AVISO' ? 'Por agotar la tolerancia' : 'En regla';
/** Titulos de las cuatro marcas con las horas del horario: «Ingreso (08:00am)» */
const h12 = (h: string) => { const n = +h.slice(0, 2); return `${String(n % 12 || 12).padStart(2, '0')}:${h.slice(3, 5)}${n < 12 ? 'am' : 'pm'}`; };
const marcas4 = (r: any): string[] => r.t_ingreso ? [`Ingreso (${h12(r.m_ingreso)})`, `Salida (${h12(r.m_salida)})`, `Ingreso (${h12(r.t_ingreso)})`, `Salida (${h12(r.t_salida)})`] : [`Ingreso (${h12(r.m_ingreso)})`, '–', '–', `Salida (${h12(r.m_salida)})`];
const REGLA_COLOR: [string, string, string][] = [['A tiempo', 'FFD6EEE1', 'FF146B44'], ['En regla', 'FFD6EEE1', 'FF146B44'], ['Tardanza justificada', 'FFE1E6E9', GRAFITO], ['Justificado', 'FFE1E6E9', GRAFITO], ['Con permiso', 'FFE1E6E9', GRAFITO], ['Llegó tarde', 'FFF9D3C8', ROJO], ['Por agotar', 'FFFBE3AE', 'FF7A5200'], ['Con tardanza', 'FFF9D3C8', ROJO], ['Inasistencia', 'FFEBC9D7', 'FF7D1F45'], ['Con inasistencia', 'FFEBC9D7', 'FF7D1F45'], ['Olvidó', 'FFFFF3C4', 'FF7A5200'], ['Cumpleaños', 'FFDDEBE4', 'FF146B44'], ['Feriado', 'FFF1F4F3', GRIS], ['No laborable', 'FFF1F4F3', GRIS]];
/** Colores que siguen al texto: tambien cambian al elegir otra persona, filtrar u ordenar */
const colorear = (ws: ExcelJS.Worksheet, ref: string) => ws.addConditionalFormatting({ ref, rules: REGLA_COLOR.map(([t, fondo, tinta], i) => ({ type: 'expression', formulae: [`LEFT($${ref.split(':')[0]},${t.length})="${t}"`], priority: i + 1, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: fondo }, fgColor: { argb: fondo } }, font: { bold: true, color: { argb: tinta } } } } as any)) });

function base(wb: ExcelJS.Workbook, nombre: string, t: string, sub: string[], anchos: number[], congelar: number, fijas = 0) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: congelar, xSplit: fijas, showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${congelar}:${congelar}`, margins: { left: .4, right: .4, top: .5, bottom: .6, header: .2, footer: .3 } } });
  ws.headerFooter.oddFooter = '&L&8Desarrollado por el Equipo de Informática - UGEL Chincha&R&8Página &P de &N';
  anchos.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const w0 = wb as any; w0.logo ??= wb.addImage({ filename: join(__dirname, '..', 'recursos', 'logo.png'), extension: 'png' });
  ws.addImage(w0.logo, { tl: { col: .1, row: .2 } as any, ext: { width: 152, height: 72 } });
  [t, ...sub].slice(0, 3).forEach((v, i) => { const c = ws.getCell(i + 1, 3); c.value = v; c.font = i ? { size: 10, color: { argb: GRIS } } : { size: 17, bold: true, color: { argb: GRAFITO } }; c.alignment = { vertical: 'middle' }; });
  [28, 17, 17, 6].forEach((h, i) => { ws.getRow(i + 1).height = h; });
  for (let i = 1; i <= anchos.length; i++) ws.getCell(4, i).fill = relleno(VERDE);
  return ws;
}
/** Tarjetas: titulo arriba y numero grande debajo. Cada una ocupa de la columna a hasta la z */
function tarjetas(ws: ExcelJS.Worksheet, fila: number, ts: [number, number, string, ExcelJS.CellValue, string?, string?][]) {
  ws.getRow(fila).height = 18; ws.getRow(fila + 1).height = 30;
  for (const [a, z, t, v, fmt, tinta] of ts) {
    for (const n of [fila, fila + 1]) { if (z > a) ws.mergeCells(n, a, n, z); for (let k = a; k <= z; k++) { ws.getCell(n, k).fill = relleno(CLARO); ws.getCell(n, k).border = { [n === fila ? 'top' : 'bottom']: { style: n === fila ? 'medium' : 'thin', color: { argb: n === fila ? VERDE : LINEA } }, ...(k === z ? { right: { style: 'thick', color: { argb: 'FFFFFFFF' } } } : {}) } as any; } }
    const c = ws.getCell(fila, a), d = ws.getCell(fila + 1, a); c.value = t; c.font = { size: 9.5, color: { argb: GRIS } }; d.value = v; d.font = { size: 17, bold: true, color: { argb: tinta ?? GRAFITO } }; if (fmt) d.numFmt = fmt;
    c.alignment = d.alignment = { horizontal: 'left', indent: 1, vertical: 'middle' };
  }
}
function cabeza(ws: ExcelJS.Worksheet, fila: number, ts: any[], izq: number[] = []) {
  const r = ws.getRow(fila); r.height = 32;
  ts.forEach((t, i) => { const c = r.getCell(i + 1); c.value = t; c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }; c.fill = relleno(GRAFITO); c.alignment = { wrapText: true, vertical: 'middle', horizontal: izq.includes(i + 1) ? 'left' : 'center' }; });
}
const vestir = (ws: ExcelJS.Worksheet, n: number, cuantas: number, izq: number[]) => { const r = ws.getRow(n); r.height = 20; for (let k = 1; k <= cuantas; k++) { const c = r.getCell(k); c.border = { bottom: borde }; c.font = { size: 10.5, ...c.font }; c.alignment = { vertical: 'middle', horizontal: izq.includes(k) ? 'left' : 'center', ...c.alignment }; } };

export function reporte(d: { corte: string; regla: any; calendario: any[]; filas: FilaAsistencia[] }, a: string, z: string, filtros: string, autor: string) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'UGEL Chincha'; wb.created = new Date(); wb.calcProperties.fullCalcOnLoad = true;
  const regs = ['D.L. 276', 'LEY 29944', 'D.L. 1057', 'SIN ASIGNAR'], per = a === z ? dmy(a) : `${dmy(a)} al ${dmy(z)}`, leido = `Marcas leídas hasta ${dmy(d.corte)} ${d.corte.slice(11, 16)}`;
  const filas = d.filas.filter(x => x.persona.controla || d.filas.length === 1).sort((x, y) => regs.indexOf(x.persona.regimen) - regs.indexOf(y.persona.regimen) || x.persona.nombre.localeCompare(y.persona.nombre));
  const veces = new Map<string, number>(); for (const x of filas) veces.set(x.persona.nombre, (veces.get(x.persona.nombre) ?? 0) + 1);
  const id = (x: FilaAsistencia) => x.persona.dni ?? x.persona.codigos[0], rot = (x: FilaAsistencia) => titulo(x.persona.nombre) + (veces.get(x.persona.nombre)! > 1 ? ` (${id(x)})` : ''), reg = (r: string) => r === 'SIN ASIGNAR' ? 'Sin asignar' : r;
  // Dias que se muestran: hasta la ultima lectura, sin los que nadie trabaja
  const usa = d.calendario.map((c, i) => ({ ...c, i })).filter(c => c.f <= d.corte.slice(0, 10) && (c.laborable || c.feriado || filas.some(x => x.dias[c.i].marcas.length || x.dias[c.i].feriado)) && (filas.length > 1 || c.f >= filas[0]?.persona.fecha_inicio || filas[0]?.dias[c.i].marcas.length > 0));
  const registro = (x: FilaAsistencia, i: number) => { const e = x.dias[i], [s, o] = !e.marcas.length && !e.feriado && e.fecha < x.persona.fecha_inicio ? ['Aún no se registraba', ''] : dia(e, x.letras[i]); return [hora(e.ingresoM?.slice(0, 5)), e.corrido ? null : hora(e.salidaM?.slice(0, 5)), hora(e.ingresoT?.slice(0, 5)), hora((e.corrido ? e.salidaM : e.salidaT)?.slice(0, 5)), (e.tardeM + e.tardeT) / 1440 || null, e.trabajado / 1440 || null, s, o, e.tardeM, e.tardeT] as any[]; };
  const totales = (x: FilaAsistencia) => [x.asistidos, x.faltas + x.medias / 2, x.exceso / 1440, x.incompletos, x.trabajado / 1440, estado(x), x.atipicos ? 'Sí' : ''] as any[];
  const T = ['N.°', 'Trabajador', 'DNI', 'Régimen', 'Área', 'Días que vino', 'Días de inasistencia', 'Cálculo de tardanza', 'Días que olvidó marcar', 'Horas trabajadas', 'Situación', 'Por revisar'];
  const tol = [...new Set(filas.map(x => x.regla.tolerancia_mes))].sort((x, y) => x - y).join(' o ') || '10', aclara = `Cálculo de tardanza: suma de las tardanzas del mes, ya descontados los ${tol} minutos de tolerancia mensual.`;

  /* 1. Lista de personas. Las tarjetas usan SUBTOTALES: al filtrar, los totales cambian solos */
  const lista = (nombre: string, t: string, fs: FilaAsistencia[]) => {
    const ws = base(wb, nombre, t, [`Periodo: ${per}. ${leido}`, `${filtros === 'Todo el personal' ? '' : filtros + '. '}Filtra con las flechas de la fila oscura: los totales se actualizan solos.`], [5, 36, 11, 12, 26, 11, 14, 15, 14, 15, 25, 11, 3, 3, 3, 3, 3], 9, 2), n0 = 10, n1 = 9 + Math.max(1, fs.length);
    const sub = (c: string, v: number, fn = 109) => ({ formula: `SUBTOTAL(${fn},${c}${n0}:${c}${n1})`, result: v }), s = (g: (x: FilaAsistencia) => number) => fs.reduce((q, x) => q + g(x), 0);
    tarjetas(ws, 6, [[1, 2, 'Trabajadores', sub('B', fs.length, 103)], [3, 4, 'Días de inasistencia', sub('G', s(x => x.faltas + x.medias / 2)), 'General', 'FF7D1F45'], [5, 5, 'Cálculo de tardanza', sub('H', s(x => x.exceso) / 1440), DURACION, ROJO], [6, 7, 'Trabajadores con tardanza', sub('M', s(x => +(x.estado === 'TARDANZA'))), '0', ROJO], [8, 9, 'Días con marcas olvidadas', sub('I', s(x => x.incompletos)), '0', 'FF7A5200'], [10, 12, 'Horas trabajadas', sub('J', s(x => x.trabajado) / 1440), DURACION, 'FF146B44']]);
    ws.getRow(5).height = ws.getRow(8).height = 8; cabeza(ws, 9, T, [2, 5]); [13, 14, 15, 16, 17].forEach(k => { ws.getColumn(k).hidden = true; });
    fs.forEach((x, i) => { const n = n0 + i, r = ws.getRow(n); r.values = [i + 1, rot(x), id(x), reg(x.persona.regimen), x.persona.area, ...totales(x), +(x.estado === 'TARDANZA'), ...marcas4(x.regla)]; [8, 10].forEach(k => { r.getCell(k).numFmt = DURACION; }); r.getCell(2).font = { size: 10.5, bold: true }; vestir(ws, n, 12, [2, 5]); });
    ws.autoFilter = { from: { row: 9, column: 1 }, to: { row: n1, column: 12 } }; colorear(ws, `K${n0}:K${n1}`);
    ws.addConditionalFormatting({ ref: `G${n0}:G${n1}`, rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: ['0'], priority: 21, style: { font: { bold: true, color: { argb: 'FF7D1F45' } } } } as any] });
    ws.addConditionalFormatting({ ref: `H${n0}:H${n1}`, rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: ['0'], priority: 22, style: { font: { bold: true, color: { argb: ROJO } } } } as any] });
    let n = n1 + 2; for (const v of [aclara, 'Por revisar: llegó más de una hora tarde. Suele ser un permiso sin registrar, otro turno o una marca olvidada.', 'Antes de aplicar descuentos, Personal debe validar los permisos, los olvidos y los casos por revisar.']) { ws.getCell(n, 2).value = v; ws.getCell(n, 2).font = { size: 9.5, italic: true, color: { argb: GRIS } }; n++; }
    return ws;
  };

  /* 2. Ficha de una persona. Con varias, el nombre se elige de una lista y todo cambia con formulas */
  const ficha = (nombre: string, x: FilaAsistencia, elegir: boolean) => {
    const p = x.persona, n1 = 9 + filas.length, ws = base(wb, nombre, elegir ? 'Ficha por trabajador' : titulo(p.nombre), elegir ? [`Periodo: ${per}. ${leido}`] : [[p.dni ? `DNI ${p.dni}` : `Código ${p.codigos[0]}`, reg(p.regimen), p.cargo, p.area].filter(Boolean).join(', '), `Periodo: ${per}. ${leido}. Horario ${horarioTexto(x.regla)}`], [13, 13, 18, 18, 18, 18, 15, 15, 22, 72, 3, 3, 3], 10);
    const de = (c: string, v: any) => elegir ? { formula: `IFERROR(INDEX(Resumen!$${c}$10:$${c}$${n1},MATCH($C$5,Resumen!$B$10:$B$${n1},0)),"")`, result: v } : v, t = totales(x);
    ws.getRow(5).height = elegir ? 27 : 8; ws.getRow(9).height = 8;
    if (elegir) {
      ws.getCell('A5').value = 'Elige al trabajador:'; ws.getCell('A5').font = { bold: true, size: 11 }; ws.getCell('A5').alignment = { vertical: 'middle' }; ws.mergeCells('C5:F5');
      const c = ws.getCell('C5'); c.value = rot(x); c.font = { bold: true, size: 13, color: { argb: 'FF146B44' } }; c.alignment = { vertical: 'middle', indent: 1 };
      for (const k of ['C5', 'D5', 'E5', 'F5']) { ws.getCell(k).fill = relleno('FFFFF9E3'); ws.getCell(k).border = { top: { style: 'medium', color: { argb: VERDE } }, bottom: { style: 'medium', color: { argb: VERDE } }, left: { style: 'medium', color: { argb: VERDE } }, right: { style: 'medium', color: { argb: VERDE } } }; }
      c.dataValidation = { type: 'list', allowBlank: false, formulae: [`Resumen!$B$10:$B$${n1}`], showErrorMessage: true, errorTitle: 'Trabajador', error: 'Elige un nombre de la lista' };
      ws.getCell('G5').value = 'Haz clic en el recuadro amarillo y abre la flecha. Si no responde, presiona antes «Habilitar edición».'; ws.getCell('G5').font = { size: 9.5, italic: true, color: { argb: GRIS } }; ws.getCell('G5').alignment = { vertical: 'middle' };
    }
    ws.getRow(6).height = 6;
    tarjetas(ws, 7, [[1, 2, 'Días que vino', de('F', t[0]), '0'], [3, 4, 'Días de inasistencia', de('G', t[1]), 'General', 'FF7D1F45'], [5, 7, 'Cálculo de tardanza', de('H', t[2]), DURACION, ROJO], [8, 9, 'Días que olvidó marcar', de('I', t[3]), '0', 'FF7A5200'], [10, 10, 'Horas trabajadas', de('J', t[4]), DURACION, 'FF146B44']]);
    cabeza(ws, 10, ['Fecha', 'Día', ...marcas4(x.regla).map((v, k) => de('NOPQ'[k], v)), 'Tardanza', 'Horas trabajadas', 'Situación', 'Observación'], [10]);
    [11, 12, 13].forEach(k => { ws.getColumn(k).hidden = true; }); const m = 11, total = filas.length * usa.length + 5;
    usa.forEach((c, k) => {
      const n = m + k, r = ws.getRow(n), v = registro(x, c.i); r.getCell(1).value = f(c.f); r.getCell(1).numFmt = 'dd/mm/yyyy'; r.getCell(2).value = DIAS[f(c.f).getUTCDay()];
      if (elegir) r.getCell(13).value = { formula: `IFERROR(MATCH($C$5&"|"&A${n},'Detalle diario'!$O$6:$O$${total},0),0)`, result: 1 + k };
      v.forEach((y, q) => { const L = 'GHIJKLMNPQ'[q], cel = `INDEX('Detalle diario'!$${L}$6:$${L}$${total},$M${n})`; r.getCell(3 + q).value = elegir ? { formula: `IF($M${n}=0,"",IF(${cel}="","",${cel}))`, result: y ?? '' } : y; });
      r.getCell(10).alignment = { vertical: 'middle', wrapText: true };
      [3, 4, 5, 6].forEach(q => { r.getCell(q).numFmt = 'hh:mm'; r.getCell(q).font = { size: 11, bold: true }; }); [7, 8].forEach(q => { r.getCell(q).numFmt = DURACION; }); vestir(ws, n, 10, [10]);
    });
    const fin = m + usa.length - 1; if (usa.length) {
      const rojo = { font: { bold: true, color: { argb: ROJO } } }; colorear(ws, `I${m}:I${fin}`);
      ws.addConditionalFormatting({ ref: `C${m}:C${fin}`, rules: [{ type: 'expression', formulae: [`N($K${m})>0`], priority: 22, style: rojo } as any] }); ws.addConditionalFormatting({ ref: `E${m}:E${fin}`, rules: [{ type: 'expression', formulae: [`N($L${m})>0`], priority: 23, style: rojo } as any] }); ws.addConditionalFormatting({ ref: `G${m}:G${fin}`, rules: [{ type: 'expression', formulae: [`N($G${m})>0`], priority: 24, style: rojo } as any] });
    }
    [aclara, 'En rojo: el ingreso que se marcó tarde. Personal debe validar los permisos, los olvidos y los casos por revisar antes de aplicar descuentos.'].forEach((v, k) => { ws.getCell(fin + 2 + k, 1).value = v; ws.getCell(fin + 2 + k, 1).font = { size: 9.5, italic: true, color: { argb: GRIS } }; });
    ws.pageSetup.printTitlesRow = '10:10'; return ws;
  };

  if (filas.length === 1) { ficha('Asistencia', filas[0], false); return wb; }
  if (!filas.length) { lista('Resumen', 'Resumen de asistencia', []); return wb; }
  lista('Resumen', 'Resumen de asistencia', filas); ficha('Ficha por trabajador', filas.find(x => x.asistidos) ?? filas[0], true);
  const hay = regs.filter(g => filas.some(x => x.persona.regimen === g)); if (hay.length > 1) for (const g of hay) lista(g === 'SIN ASIGNAR' ? 'Sin régimen' : g.replace(/\D/g, ''), `Asistencia del personal ${g === 'SIN ASIGNAR' ? 'sin régimen asignado' : g}`, filas.filter(x => x.persona.regimen === g));
  /* 3. Todos los dias de todos, para filtrar y ordenar. Alimenta la ficha */
  const w = base(wb, 'Detalle diario', 'Detalle diario', [`Periodo: ${per}. ${leido}`, 'Filtra por persona, fecha o situación con las flechas.'], [36, 11, 12, 24, 12, 11, 18, 18, 18, 18, 13, 13, 22, 72, 3, 3, 3], 5, 1); let n = 6;
  cabeza(w, 5, ['Trabajador', 'DNI', 'Régimen', 'Área', 'Fecha', 'Día', ...(new Set(filas.map(x => marcas4(x.regla).join())).size === 1 ? marcas4(filas[0].regla) : ['Ingreso mañana', 'Salida mañana', 'Ingreso tarde', 'Salida tarde']), 'Tardanza', 'Horas trabajadas', 'Situación', 'Observación'], [1, 4, 14]); [15, 16, 17].forEach(k => { w.getColumn(k).hidden = true; });
  for (const x of filas) for (const c of usa) { const v = registro(x, c.i), r = w.getRow(n); r.values = [rot(x), id(x), reg(x.persona.regimen), x.persona.area, f(c.f), DIAS[f(c.f).getUTCDay()], ...v.slice(0, 8), `${rot(x)}|${serie(c.f)}`, v[8], v[9]]; r.getCell(5).numFmt = 'dd/mm/yyyy'; [7, 8, 9, 10].forEach(k => { r.getCell(k).numFmt = 'hh:mm'; }); [11, 12].forEach(k => { r.getCell(k).numFmt = DURACION; }); vestir(w, n, 14, [1, 4, 14]); n++; }
  w.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(6, n - 1), column: 14 } }; colorear(w, `M6:M${Math.max(6, n - 1)}`);
  return wb;
}
