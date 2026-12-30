// Excel del trabajador: una sola hoja, letra grande y frases. Sin formulas, filtros ni columnas ocultas
import ExcelJS from 'exceljs';
import { join } from 'node:path';
import { sumar } from './comun';
import { enPalabras, type MiAsistencia, type Tono } from './consulta';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'], MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const COLOR: Record<Tono, [string, string]> = { bien: ['FFD3EEDD', 'FF0F5A36'], tarde: ['FFF8CFC5', 'FF9A2412'], falta: ['FFEBC9D7', 'FF7D1F45'], olvido: ['FFFFF3C9', 'FF6B4600'], libre: ['FFE9ECEE', 'FF434C53'] };
const relleno = (c: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } }), NEGRO = 'FF1D2327', linea = { style: 'thin' as const, color: { argb: 'FF9AA4AB' } };
const dia = (f: string) => { const d = new Date(f + 'T12:00:00Z'); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
const larga = (f: string) => `${+f.slice(8)} de ${MESES[+f.slice(5, 7) - 1]} de ${f.slice(0, 4)}`;
const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function miExcel(d: MiAsistencia, a: string, z: string) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'UGEL Chincha';
  const ws = wb.addWorksheet('Mi asistencia', { views: [{ showGridLines: false, zoomScale: 100 }], pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: .4, right: .4, top: .5, bottom: .6, header: .2, footer: .3 } } });
  ws.headerFooter.oddFooter = '&L&9Desarrollado por el Equipo de Informática - UGEL Chincha&R&9Página &P de &N';
  const cols = d.corrido ? [37, 18, 18, 50] : [37, 14, 14, 14, 14, 50], N = cols.length, U = String.fromCharCode(64 + N); cols.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  let n = 1;
  const fila = (t: ExcelJS.CellValue, alto: number, letra: Partial<ExcelJS.Font>, fondo?: string, sangria = 0) => { ws.mergeCells(`A${n}:${U}${n}`); const c = ws.getCell(`A${n}`); c.value = t; c.font = { size: 15, color: { argb: NEGRO }, ...letra }; c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: sangria }; if (fondo) c.fill = relleno(fondo); ws.getRow(n).height = alto; n++; return c; };
  const logo = wb.addImage({ filename: join(__dirname, '..', 'recursos', 'logo.png'), extension: 'png' }); ws.addImage(logo, { tl: { col: .1, row: .1 } as any, ext: { width: 170, height: 81 } });
  fila('MI ASISTENCIA', 66, { size: 26, bold: true, color: { argb: 'FF17794C' } }).alignment = { vertical: 'middle', horizontal: 'right' };
  fila(d.nombre, 34, { size: 20, bold: true });
  fila(`DNI ${d.dni}${d.cargo ? `.  Cargo: ${d.cargo}` : ''}${d.area ? `.  Área: ${d.area}` : ''}`, 24, { size: 14 });
  fila(`Fechas: del ${larga(a)} al ${larga(z)}`, 24, { size: 14 });
  d.horarios.forEach((h, i) => fila(d.horarios.length === 1 ? `Su horario de trabajo: ${h.texto}` : i ? `Desde el ${dia(h.desde).toLowerCase()}: ${h.texto}` : `Su horario de trabajo hasta el ${dia(sumar(d.horarios[1].desde, -1)).toLowerCase()}: ${h.texto}`, 24 + 18 * +(h.texto.length > 75), { size: 14 }));
  ws.getRow(n++).height = 10;

  // Resumen en frases, cada una con su color
  fila('RESUMEN', 30, { size: 18, bold: true, color: { argb: 'FFFFFFFF' } }, 'FF2B3035', 1);
  const punto = (t: string, tono: Tono) => { const c = fila(t, 32, { size: 16, bold: true, color: { argb: COLOR[tono][1] } }, COLOR[tono][0], 1); c.border = { bottom: { style: 'medium', color: { argb: 'FFFFFFFF' } } }; };
  punto(`Usted vino ${cuantos(d.vino, 'día', 'días')}.`, 'bien');
  if (!d.minutos) punto('Usted no tiene tardanzas.', 'bien');
  else {
    punto(`Llegó tarde ${cuantos(d.veces, 'vez', 'veces')}. Sumando todo: ${enPalabras(d.minutos)}.`, 'tarde');
    punto(d.tardanza ? `Tardanza que cuenta: ${enPalabras(d.tardanza)}.${d.tolerancia ? ` Ya se le perdonaron los ${d.tolerancia} minutos de tolerancia de cada mes.` : ''}` : `No le cuenta como tardanza: está dentro de los ${d.tolerancia} minutos que se perdonan cada mes.`, d.tardanza ? 'tarde' : 'bien');
    if (d.tardanza) ws.getRow(n - 1).height = 48;
  }
  const f = [d.faltas && cuantos(d.faltas, 'día completo', 'días completos'), d.medias && cuantos(d.medias, 'medio día', 'medios días')].filter(Boolean).join(' y ');
  punto(f ? `No vino: ${f}.` : 'Usted no tiene inasistencias.', f ? 'falta' : 'bien');
  if (d.olvidos) punto(`Se olvidó de marcar en ${cuantos(d.olvidos, 'día', 'días')}.`, 'olvido');
  ws.getRow(n++).height = 12;

  // Dia por dia
  fila('DÍA POR DÍA', 30, { size: 18, bold: true, color: { argb: 'FFFFFFFF' } }, 'FF2B3035', 1);
  const cab = n; const poner = (k: number, r: number, t: string) => { const c = ws.getCell(r, k); c.value = t; c.font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = relleno('FF17794C'); c.alignment = { horizontal: 'center', vertical: 'middle' }; c.border = { top: linea, bottom: linea, left: linea, right: linea }; };
  if (d.corrido) ['DÍA', 'INGRESO', 'SALIDA', '¿CÓMO LE FUE?'].forEach((t, i) => poner(i + 1, n, t));
  else {
    ['DÍA', 'MAÑANA', 'MAÑANA', 'TARDE', 'TARDE', '¿CÓMO LE FUE?'].forEach((t, i) => { poner(i + 1, n, t); poner(i + 1, n + 1, i === 0 || i === 5 ? t : i % 2 ? 'Ingreso' : 'Salida'); });
    ws.mergeCells(n, 1, n + 1, 1); ws.mergeCells(n, 2, n, 3); ws.mergeCells(n, 4, n, 5); ws.mergeCells(n, 6, n + 1, 6); ws.getRow(n).height = 24; n++;
  }
  ws.getRow(n).height = 24; n++; ws.pageSetup.printTitlesRow = `${cab}:${n - 1}`;
  for (const x of d.dias) {
    const [fondo, tinta] = COLOR[x.tono], h = d.corrido ? [x.horas[0], x.horas[3]] : x.horas, r = ws.getRow(n), rojas = d.corrido ? [x.tarde[0], false] : [x.tarde[0], false, x.tarde[1], false];
    r.values = [dia(x.fecha), ...h.map(v => v || '–'), x.resultado]; r.height = 28 + 19 * Math.floor(x.resultado.length / 38);
    for (let k = 1; k <= N; k++) { const c = r.getCell(k); c.font = { size: k === N ? 14 : 15, bold: k === 1 || k === N || !!rojas[k - 2], color: { argb: k === N ? tinta : rojas[k - 2] ? 'FFC0280F' : NEGRO } }; c.border = { top: linea, bottom: linea, left: linea, right: linea }; c.alignment = { vertical: 'middle', horizontal: k === 1 || k === N ? 'left' : 'center', indent: k === 1 || k === N ? 1 : 0, wrapText: k === N }; if (k === N || x.tono === 'libre') c.fill = relleno(fondo); }
    n++;
  }
  if (!d.dias.length) fila('No hay días para mostrar en estas fechas.', 30, { size: 15 });
  ws.getRow(n++).height = 10;
  fila('Verde: todo bien.   Rojo: llegó tarde.   Morado: no vino.   Amarillo: olvidó marcar.   Gris: feriado, permiso o día libre.', 44, { size: 13 });
  fila(`Las marcas están actualizadas hasta el ${larga(d.corte.slice(0, 10))}, ${d.actualizado}. Si algo no está bien, avise a la Oficina de Personal.`, 44, { size: 13 });
  return wb;
}
